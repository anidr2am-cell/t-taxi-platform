const path = require('path');
const { picketRemittance, snapshotPicketRemittance } = require('../utils/picketRemittance');
const fs = require('fs');
const AppError = require('../utils/AppError');
const HTTP_STATUS = require('../constants/httpStatus');
const ERROR_CODES = require('../constants/errorCodes');
const COMMISSION_STATUS = require('../constants/commissionStatus');
const ROLES = require('../constants/roles');
const { uploadDir } = require('../config/multer');
const logger = require('../utils/logger');
const { randomUUID } = require('node:crypto');
const { EVENTS } = require('../events');
const { settingsAssetUrl } = require('../utils/settingsAssetUrl');
const {
  hashFileContent,
  computeSettlementReceiptFingerprint,
  computeIdempotencyExpiresAt,
} = require('../utils/settlementReceiptIdempotency.util');
const { assertReceiptUploadSignature } = require('../utils/fileSignatureValidation.util');
const {
  formatInstantAsServiceDateTime,
  formatServiceDateTimeIso,
  parseServiceDateTimeToMs,
} = require('../utils/serviceDateTime.util');

const ADMIN_RECONCILE_BATCH_LIMIT = 100;
const APPROVAL_MODES = {
  RECEIPT_VERIFIED: 'RECEIPT_VERIFIED',
  MANUAL_WITHOUT_RECEIPT: 'MANUAL_WITHOUT_RECEIPT',
};

const ACTIVATED_COMMISSION_STATUSES = new Set([
  COMMISSION_STATUS.DUE,
  COMMISSION_STATUS.OVERDUE,
  COMMISSION_STATUS.PAID,
  COMMISSION_STATUS.WAIVED,
]);

function settlementApiBase(segment) {
  const config = require('../config');
  return `/api/${config.server.apiVersion}/${segment}`;
}

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'application/pdf',
]);

const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.pdf']);

const EXT_TO_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
};

class CommissionSettlementService {
  constructor(
    pool,
    bookingRepository,
    driverRepository,
    fileRepository,
    settingsRepository,
    outboxRepository,
    outboxProcessor,
    bookingStatusService = null,
    settlementReceiptIdempotencyService = null,
  ) {
    this.pool = pool;
    this.bookingRepository = bookingRepository;
    this.driverRepository = driverRepository;
    this.fileRepository = fileRepository;
    this.settingsRepository = settingsRepository;
    this.outboxRepository = outboxRepository;
    this.outboxProcessor = outboxProcessor;
    this.bookingStatusService = bookingStatusService;
    this.settlementReceiptIdempotencyService = settlementReceiptIdempotencyService;
  }

  parseMetadata(raw) {
    if (!raw) return {};
    if (typeof raw === 'object') return { ...raw };
    try {
      return JSON.parse(raw) ?? {};
    } catch {
      return {};
    }
  }

  isCommissionObligationAlreadyActivated(commissionStatus) {
    return ACTIVATED_COMMISSION_STATUSES.has(commissionStatus);
  }

  shouldSkipObligationActivation(booking) {
    if (this.isCommissionObligationAlreadyActivated(booking.commission_status)) {
      return true;
    }
    return booking.commission_status !== COMMISSION_STATUS.NOT_DUE_YET
      && booking.commission_status !== COMMISSION_STATUS.PENDING_AFTER_COMPLETION;
  }

  isManualApprovalReplayState(row) {
    if (row.status !== 'COMPLETED') return false;
    if (row.commission_status !== COMMISSION_STATUS.PAID) return false;
    const metadata = this.parseMetadata(row.metadata);
    return metadata.commissionApprovalMode === APPROVAL_MODES.MANUAL_WITHOUT_RECEIPT;
  }

  normalizeLocationText(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }

  locationNamesFromMetadata(metadata) {
    const parsed = metadata ?? {};
    const originLocation = parsed.originLocation ?? {};
    const destinationLocation = parsed.destinationLocation ?? {};
    return {
      origin: {
        name: this.normalizeLocationText(originLocation.name),
        nameTh: this.normalizeLocationText(originLocation.nameTh),
      },
      destination: {
        name: this.normalizeLocationText(destinationLocation.name),
        nameTh: this.normalizeLocationText(destinationLocation.nameTh),
      },
    };
  }

  mapRouteEndpoint(locationNames, side, address) {
    const names = locationNames[side];
    return {
      name: names.nameTh ?? names.name ?? null,
      address: address ?? null,
    };
  }

  formatDateTime(date) {
    return formatInstantAsServiceDateTime(date);
  }

  addDaysToServiceDateTime(value, days) {
    const baseMs = parseServiceDateTimeToMs(value);
    if (baseMs == null) return null;
    return formatInstantAsServiceDateTime(new Date(baseMs + Number(days) * 86400000));
  }

  async getCommissionConfig(conn) {
    const fixedRow = await this.settingsRepository.findByGroupAndKey(
      'settlement',
      'commission_fixed_amount',
      conn,
    );
    const dueDaysRow = await this.settingsRepository.findByGroupAndKey(
      'settlement',
      'commission_due_days',
      conn,
    );

    const fixedAmount = fixedRow?.value != null ? Number(fixedRow.value) : null;
    if (Number.isFinite(fixedAmount) && fixedAmount > 0) {
      const dueDays = dueDaysRow?.value ? Number(dueDaysRow.value) : null;
      if (dueDays != null && (!Number.isFinite(dueDays) || dueDays < 0)) {
        throw new AppError('Commission due days is not configured', {
          statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
          errorCode: ERROR_CODES.COMMISSION_NOT_CONFIGURED,
        });
      }
      return { fixedAmount, dueDays };
    }

    const rateRow = await this.settingsRepository.findByGroupAndKey(
      'settlement',
      'commission_rate_percent',
      conn,
    );

    if (!rateRow?.value) {
      throw new AppError('Commission rate is not configured', {
        statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
        errorCode: ERROR_CODES.COMMISSION_NOT_CONFIGURED,
      });
    }

    const ratePercent = Number(rateRow.value);
    if (!Number.isFinite(ratePercent) || ratePercent <= 0 || ratePercent > 100) {
      throw new AppError('Commission rate is not configured', {
        statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
        errorCode: ERROR_CODES.COMMISSION_NOT_CONFIGURED,
      });
    }

    const dueDays = dueDaysRow?.value ? Number(dueDaysRow.value) : null;
    if (dueDays != null && (!Number.isFinite(dueDays) || dueDays < 0)) {
      throw new AppError('Commission due days is not configured', {
        statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
        errorCode: ERROR_CODES.COMMISSION_NOT_CONFIGURED,
      });
    }
    return { ratePercent, dueDays };
  }

  isOverdue(row, now = new Date()) {
    if (
      row.commission_status === COMMISSION_STATUS.PAID
      || row.commission_status === COMMISSION_STATUS.WAIVED
      || row.commission_status === COMMISSION_STATUS.NOT_DUE_YET
    ) {
      return false;
    }
    if (!row.commission_due_at) return false;
    const dueAtMs = parseServiceDateTimeToMs(row.commission_due_at);
    return dueAtMs != null && dueAtMs < now.getTime();
  }

  isSettlementBlocking(row, metadata, now = new Date()) {
    if (
      row.commission_status === COMMISSION_STATUS.PAID
      || row.commission_status === COMMISSION_STATUS.WAIVED
      || row.commission_status === COMMISSION_STATUS.NOT_DUE_YET
    ) {
      return false;
    }
    return true;
  }

  hasCommissionReceipt(row) {
    if (row.commission_receipt_file_id == null) return false;
    // Require joined files row; orphaned file id must not count as submitted.
    return row.receipt_mime_type != null
      || row.receipt_original_filename != null
      || row.receipt_file_size != null;
  }

  isReceiptRejected(row, metadata) {
    return Boolean(
      metadata.commissionRejectionReason
      && !this.hasCommissionReceipt(row),
    );
  }

  mapPublicCommissionStatus(row, metadata, now = new Date()) {
    if (row.commission_status === COMMISSION_STATUS.PAID) return 'APPROVED';
    if (row.commission_status === COMMISSION_STATUS.WAIVED) return 'WAIVED';
    if (row.commission_status === COMMISSION_STATUS.NOT_DUE_YET) return 'NOT_DUE_YET';
    if (this.isReceiptRejected(row, metadata)) return 'REJECTED';
    if (this.hasCommissionReceipt(row)) return 'RECEIPT_SUBMITTED';
    if (row.commission_status === COMMISSION_STATUS.OVERDUE || this.isOverdue(row, now)) {
      return 'OVERDUE';
    }
    return 'DUE';
  }

  mapReceiptStatus(row, metadata) {
    if (row.commission_status === COMMISSION_STATUS.PAID) return 'APPROVED';
    if (this.isReceiptRejected(row, metadata)) return 'REJECTED';
    if (this.hasCommissionReceipt(row)) return 'RECEIPT_SUBMITTED';
    return 'NONE';
  }

  computeCanApprove(row, metadata) {
    if (row.status !== 'SETTLEMENT_PENDING') return false;
    if (row.commission_status === COMMISSION_STATUS.PAID) return false;
    if (this.isReceiptRejected(row, metadata)) return false;
    return this.hasCommissionReceipt(row);
  }

  computeCanManualApprove(row, metadata) {
    if (row.status !== 'SETTLEMENT_PENDING') return false;
    if (row.commission_status === COMMISSION_STATUS.PAID) return false;
    if (this.isReceiptRejected(row, metadata)) return false;
    if (this.hasCommissionReceipt(row)) return false;
    return Number(row.commission_amount) > 0;
  }

  moneyAmount(value) {
    if (value == null) return null;
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : null;
  }

  normalizedNameSignAmount(value) {
    const amount = this.moneyAmount(value);
    if (amount == null || amount < 0) return 0;
    return amount;
  }

  assertPicketRemittanceConfirmed(row, input = {}) {
    const value = picketRemittance(row);
    if (value.currentPolicy && value.staffAmount > 0 &&
        (value.amount == null || this.moneyAmount(row.total_amount) == null || value.amount > Number(row.total_amount))) {
      throw new AppError('Settlement amounts are inconsistent. Review the fare and picket staff fee.', {
        statusCode: HTTP_STATUS.CONFLICT, errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }
    if (value.currentPolicy && value.staffAmount > 0 &&
        (typeof input?.expectedRemittanceAmount !== 'number' || input.expectedRemittanceAmount !== value.amount)) {
      throw new AppError('Refresh the settlement and confirm the total including the picket staff fee.', {
        statusCode: HTTP_STATUS.CONFLICT, errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }
  }

  driverExpectedIncome(row) {
    const remittance = picketRemittance(row);
    if (remittance.currentPolicy && remittance.staffAmount > 0 && remittance.amount != null) {
      const total = this.moneyAmount(row.total_amount);
      return total != null && total >= remittance.amount ? total - remittance.amount : null;
    }
    const metadata = this.parseMetadata(row.metadata);
    const adminManualPayout = this.moneyAmount(metadata.adminManualPricing?.payoutAmount);
    if ((row.booking_source === 'ADMIN_MANUAL' || Number(row.commission_exempt) === 1)
      && adminManualPayout != null) {
      return adminManualPayout;
    }
    const customerPaymentAmount = this.moneyAmount(row.total_amount);
    const companyCommissionAmount = this.moneyAmount(row.commission_amount);
    if (customerPaymentAmount == null || companyCommissionAmount == null) {
      return null;
    }
    if (customerPaymentAmount < 0 || companyCommissionAmount < 0) {
      return null;
    }
    const nameSignAmount = this.normalizedNameSignAmount(row.name_sign_amount);
    if (companyCommissionAmount + nameSignAmount > customerPaymentAmount) {
      return null;
    }
    return customerPaymentAmount - companyCommissionAmount - nameSignAmount;
  }

  mapSettlementListItem(row, apiBasePath, role) {
    const remittance = picketRemittance(row);
    const metadata = this.parseMetadata(row.metadata);
    const locationNames = this.locationNamesFromMetadata(metadata);
    const now = new Date();
    const commissionStatus = this.mapPublicCommissionStatus(row, metadata, now);
    const receiptStatus = this.mapReceiptStatus(row, metadata);
    const blocksNewCalls = this.isSettlementBlocking(row, metadata, now);
    const customerPaymentAmount = this.moneyAmount(row.total_amount);
    const companyCommissionAmount = remittance.companyCommissionAmount;
    const nameSignAmount = this.normalizedNameSignAmount(row.name_sign_amount);
    const driverExpectedIncomeAmount = this.driverExpectedIncome(row);
    const item = {
      bookingNumber: row.booking_number,
      status: row.status,
      pickupDate: row.pickup_date ?? null,
      pickupTime: row.pickup_time ?? null,
      origin: this.mapRouteEndpoint(
        locationNames,
        'origin',
        row.origin_address,
      ),
      destination: this.mapRouteEndpoint(
        locationNames,
        'destination',
        row.destination_address,
      ),
      completedAt: formatServiceDateTimeIso(row.completed_at),
      commissionAmount: remittance.amount,
      companyRemittanceAmount: remittance.amount,
      picketStaffDueAmount: remittance.staffAmount,
      customerPaymentAmount,
      customerPaymentCurrency: customerPaymentAmount == null ? null : row.currency,
      customerTotalAmount: customerPaymentAmount,
      customerTotalCurrency: customerPaymentAmount == null ? null : row.currency,
      companyCommissionAmount,
      companyCommissionCurrency: companyCommissionAmount == null ? null : row.currency,
      nameSignAmount,
      driverExpectedIncomeAmount,
      driverExpectedIncomeCurrency: driverExpectedIncomeAmount == null ? null : row.currency,
      currency: row.currency,
      commissionStatus,
      blocksNewCalls,
      dueAt: formatServiceDateTimeIso(row.commission_due_at),
      receiptStatus,
      receiptSubmittedAt: formatServiceDateTimeIso(
        row.receipt_uploaded_at ?? metadata.commissionReceiptSubmittedAt ?? null,
      ),
      receiptUploadedAt: formatServiceDateTimeIso(
        row.receipt_uploaded_at ?? metadata.commissionReceiptSubmittedAt ?? null,
      ),
      rejectionReason: metadata.commissionRejectionReason ?? null,
      approvalMode: metadata.commissionApprovalMode ?? null,
      approvalNote: metadata.commissionApprovalNote ?? null,
      approvedByUserId: metadata.commissionApprovedByUserId ?? null,
      approvalRecordedAt: formatServiceDateTimeIso(
        metadata.commissionApprovedAt ?? row.commission_paid_at ?? null,
      ),
      receiptMissingAtApproval: metadata.commissionReceiptMissingAtApproval ?? false,
    };
    if (this.hasCommissionReceipt(row)) {
      item.receiptFileId = Number(row.commission_receipt_file_id);
    }
    if (role === ROLES.ADMIN || role === ROLES.SUPER_ADMIN) {
      item.driverId = row.driver_id;
      if (row.admin_alias) item.adminAlias = row.admin_alias;
      item.driverName = row.driver_name;
      item.driverPhone = row.driver_phone;
      item.canApprove = this.computeCanApprove(row, metadata);
      item.canManualApprove = this.computeCanManualApprove(row, metadata);
    }
    if (this.hasCommissionReceipt(row) && apiBasePath) {
      item.receiptUrl = `${apiBasePath}/${row.booking_number}/receipt`;
    }
    return item;
  }

  mapAdminDetail(row, apiBasePath) {
    const metadata = this.parseMetadata(row.metadata);
    const listItem = this.mapSettlementListItem(row, apiBasePath, ROLES.ADMIN);
    return {
      ...listItem,
      canApprove: this.computeCanApprove(row, metadata),
      bookingSummary: {
        bookingNumber: row.booking_number,
        completedAt: formatServiceDateTimeIso(row.completed_at),
        totalAmount: Number(row.total_amount),
        currency: row.currency,
      },
      driverSummary: {
        driverId: row.driver_id,
        displayName: row.driver_name,
        phone: row.driver_phone,
      },
      commissionPaidAt: formatServiceDateTimeIso(row.commission_paid_at),
      approval: {
        mode: metadata.commissionApprovalMode ?? null,
        note: metadata.commissionApprovalNote ?? null,
        approvedByUserId: metadata.commissionApprovedByUserId ?? null,
        approvedAt: formatServiceDateTimeIso(
          metadata.commissionApprovedAt ?? row.commission_paid_at ?? null,
        ),
        receiptMissingAtApproval: metadata.commissionReceiptMissingAtApproval ?? false,
      },
      receiptMetadata: this.hasCommissionReceipt(row)
        ? {
            mimeType: row.receipt_mime_type,
            fileSize: row.receipt_file_size,
            originalFilename: row.receipt_original_filename,
            uploadedAt: formatServiceDateTimeIso(
              row.receipt_uploaded_at ?? metadata.commissionReceiptSubmittedAt,
            ),
          }
        : null,
      reviewHistory: (metadata.commissionReviewHistory ?? []).map((entry) => ({
        ...entry,
        reviewedAt: formatServiceDateTimeIso(entry.reviewedAt),
      })),
    };
  }

  async reconcileMissingObligationsForAdminList(filters) {
    const bookingIds = await this.bookingRepository.findCompletedBookingIdsMissingObligationForAdmin(
      filters,
      ADMIN_RECONCILE_BATCH_LIMIT,
    );
    for (const bookingId of bookingIds) {
      try {
        await this.activateObligationForCompletedBooking(bookingId);
      } catch (err) {
        logger.warn('Commission obligation reconciliation failed', {
          bookingId,
          error: err.message,
        });
      }
    }
  }

  async reconcileMissingObligationsForDriver(driverId) {
    const bookingIds = await this.bookingRepository.findCompletedBookingIdsMissingObligation(
      driverId,
    );
    for (const bookingId of bookingIds) {
      await this.activateObligationForCompletedBooking(bookingId);
    }
  }

  async reconcileMissingObligationForBooking(bookingNumber) {
    const row = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);
    if (!row || row.status !== 'COMPLETED') return;
    if (this.shouldSkipObligationActivation(row)) {
      return;
    }
    await this.activateObligationForCompletedBooking(row.id);
  }

  async activateObligationForCompletedBooking(bookingId) {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query(
        `
        SELECT id, booking_number, status, total_amount, currency,
               commission_status, commission_amount, completed_at, driver_id
          FROM bookings
          WHERE id = ? AND deleted_at IS NULL
          FOR UPDATE
        `,
        [bookingId],
      );
      const booking = rows[0];
      if (!booking || booking.status !== 'COMPLETED') {
        await conn.commit();
        return;
      }

      if (this.shouldSkipObligationActivation(booking)) {
        await conn.commit();
        return;
      }

      const { ratePercent, fixedAmount, dueDays } = await this.getCommissionConfig(conn);
      const amount = fixedAmount != null
        ? Math.round(Number(fixedAmount) * 100) / 100
        : Math.round(Number(booking.total_amount) * ratePercent / 100 * 100) / 100;
      const completedAt = booking.completed_at ?? this.formatDateTime(new Date());
      const dueAt = dueDays != null && Number.isFinite(dueDays)
        ? this.addDaysToServiceDateTime(completedAt, dueDays)
        : null;

      await this.bookingRepository.updateCommissionFields(conn, booking.id, {
        commissionStatus: COMMISSION_STATUS.DUE,
        commissionAmount: amount,
        commissionDueAt: dueAt,
      });

      await this.bookingRepository.insertActivityLog(conn, booking.id, {
        activityType: 'COMMISSION_OBLIGATION_CREATED',
        actorUserId: null,
        actorRole: 'SYSTEM',
        description: `Commission obligation created for ${booking.booking_number}`,
        payload: {
          bookingNumber: booking.booking_number,
          commissionAmount: amount,
          commissionDueAt: dueAt,
        },
      });

      let outboxId = null;
      if (booking.driver_id && this.outboxRepository) {
        const driver = await this.driverRepository.findByIdForUpdate(conn, booking.driver_id);
        if (driver?.user_id) {
          outboxId = await this.outboxRepository.insertNotificationEvent(conn, {
            aggregateId: booking.id,
            eventType: EVENTS.COMMISSION_REQUIRED,
            payload: {
              eventId: randomUUID(),
              eventName: EVENTS.COMMISSION_REQUIRED,
              bookingId: booking.id,
              bookingNumber: booking.booking_number,
              driverUserId: driver.user_id,
              driverId: driver.id,
            },
          });
        }
      }

      await conn.commit();

      if (outboxId && this.outboxProcessor) {
        await this.outboxProcessor.dispatchOutboxIds([outboxId]);
      }
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async resolveDriver(driverUserId) {
    const driver = await this.driverRepository.findByUserId(driverUserId);
    if (!driver) {
      throw new AppError('Driver not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.DRIVER_NOT_FOUND,
      });
    }
    return driver;
  }

  async listDriverSettlements(driverUserId, apiBasePath) {
    const driver = await this.resolveDriver(driverUserId);
    await this.reconcileMissingObligationsForDriver(driver.id);
    const rows = await this.bookingRepository.findDriverSettlements(driver.id);
    return rows.map((row) => this.mapSettlementListItem(row, apiBasePath, ROLES.DRIVER));
  }

  async getDriverSettlement(driverUserId, bookingNumber, apiBasePath) {
    const driver = await this.resolveDriver(driverUserId);
    const owns = await this.bookingRepository.driverOwnsSettlementBooking(
      driver.id,
      bookingNumber,
    );
    if (!owns) {
      throw new AppError('Settlement not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.SETTLEMENT_NOT_FOUND,
      });
    }
    await this.reconcileMissingObligationForBooking(bookingNumber);
    const row = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);
    if (!row || !['SETTLEMENT_PENDING', 'COMPLETED'].includes(row.status)
      || row.commission_status === COMMISSION_STATUS.NOT_DUE_YET
      || row.commission_status === COMMISSION_STATUS.WAIVED) {
      throw new AppError('Settlement not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.SETTLEMENT_NOT_FOUND,
      });
    }
    const item = this.mapSettlementListItem(row, apiBasePath, ROLES.DRIVER);
    const settings = this.settingsRepository?.findByGroup
      ? await this.settingsRepository.findByGroup('operations')
      : [];
    const values = Object.fromEntries(settings.map((entry) => [entry.key_name, entry.value]));
    return {
      ...item,
      paymentInstructions: {
        bankName: values.bankName || '',
        accountName: values.accountName || '',
        accountNumber: values.accountNumber || '',
        promptPayNumber: values.promptPayNumber || '',
        promptPayQrImageUrl: settingsAssetUrl('promptPayQr', values.promptPayQrImagePath),
      },
    };
  }

  async validateUploadedFile(file) {
    if (!file) {
      throw new AppError('Receipt file is required', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ext || !ALLOWED_EXT.has(ext)) {
      throw new AppError('Invalid file type', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.INVALID_FILE_TYPE,
      });
    }
    if (!ALLOWED_MIME.has(file.mimetype)) {
      throw new AppError('Invalid file type', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.INVALID_FILE_TYPE,
      });
    }
    const expectedMime = EXT_TO_MIME[ext];
    if (expectedMime && file.mimetype !== expectedMime) {
      throw new AppError('File extension does not match content type', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.INVALID_FILE_TYPE,
      });
    }
    await assertReceiptUploadSignature(file);
  }

  safeStoredFilename(file) {
    const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
    const allowedExt = ALLOWED_EXT.has(ext) ? ext : '.bin';
    return `${Date.now()}-${Math.round(Math.random() * 1e9)}${allowedExt}`;
  }

  assertReceiptIdempotencyKey(rawValue) {
    const config = require('../config');
    const {
      normalizeIdempotencyKey,
      isReceiptIdempotencyKeyRequired,
    } = require('../utils/settlementReceiptIdempotency.util');
    const normalized = normalizeIdempotencyKey(rawValue);
    if (isReceiptIdempotencyKeyRequired(config.server.nodeEnv)) {
      if (!normalized || normalized.invalid || !normalized.value) {
        throw new AppError(
          'Idempotency-Key header is required. Send a unique client-generated key per receipt upload attempt and reuse it on retries.',
          {
            statusCode: HTTP_STATUS.BAD_REQUEST,
            errorCode: ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED,
          },
        );
      }
    }
    if (normalized?.invalid) {
      throw new AppError('Invalid Idempotency-Key header', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }
    return normalized?.value ?? null;
  }

  cleanupReceiptTempFile(file) {
    if (file?.path && fs.existsSync(file.path)) {
      try {
        fs.unlinkSync(file.path);
      } catch (cleanupError) {
        logger.warn('Receipt temporary file cleanup failed', {
          error: cleanupError.message,
        });
      }
    }
  }

  async buildReceiptUploadReplayResponse(bookingNumber) {
    const updated = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);
    if (!updated) {
      throw new AppError('Settlement not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.SETTLEMENT_NOT_FOUND,
      });
    }
    const mapped = this.mapSettlementListItem(
      updated,
      settlementApiBase('driver/settlements'),
      ROLES.DRIVER,
    );
    return { ...mapped, idempotent: true };
  }

  async uploadReceipt(driverUserId, bookingNumber, file, options = {}) {
    await this.validateUploadedFile(file);
    const driver = await this.resolveDriver(driverUserId);
    const idempotencyKey = this.assertReceiptIdempotencyKey(options.idempotencyKey);
    const contentHash = hashFileContent(file.path);
    const conn = await this.pool.getConnection();
    let stagedFinalPath = null;
    let transactionCommitted = false;
    let idempotencyScope = null;

    try {
      await conn.beginTransaction();
      const row = await this.bookingRepository.findSettlementByBookingNumberForUpdate(
        conn,
        bookingNumber,
      );
      if (!row || !['SETTLEMENT_PENDING', 'COMPLETED'].includes(row.status)) {
        throw new AppError('Settlement not found', {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.SETTLEMENT_NOT_FOUND,
        });
      }

      const owns = await this.bookingRepository.driverOwnsSettlementBooking(
        driver.id,
        bookingNumber,
      );
      if (!owns) {
        throw new AppError('Settlement not found', {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.SETTLEMENT_NOT_FOUND,
        });
      }

      let idempotencyDecision = { action: 'proceed' };
      if (idempotencyKey && this.settlementReceiptIdempotencyService) {
        const requestFingerprint = computeSettlementReceiptFingerprint({
          bookingId: row.id,
          driverUserId,
          contentHash,
        });
        idempotencyDecision = await this.settlementReceiptIdempotencyService.begin(conn, {
          bookingId: row.id,
          driverUserId,
          idempotencyKey,
          requestFingerprint,
          expiresAt: computeIdempotencyExpiresAt(),
        });
        idempotencyScope = {
          bookingId: row.id,
          driverUserId,
          idempotencyKey,
        };
      }

      if (idempotencyDecision.action === 'replay') {
        await conn.commit();
        transactionCommitted = true;
        this.cleanupReceiptTempFile(file);
        return this.buildReceiptUploadReplayResponse(bookingNumber);
      }

      if (row.commission_status === COMMISSION_STATUS.PAID) {
        throw new AppError('Receipt cannot be changed after approval', {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.RECEIPT_ALREADY_APPROVED,
        });
      }

      const metadata = this.parseMetadata(row.metadata);
      const previousFileId = row.commission_receipt_file_id;
      const storedName = this.safeStoredFilename(file);
      const destDir = path.join(uploadDir, 'settlements', bookingNumber);
      fs.mkdirSync(destDir, { recursive: true });
      stagedFinalPath = path.join(destDir, storedName);
      fs.copyFileSync(file.path, stagedFinalPath);
      const relativePath = path.join('settlements', bookingNumber, storedName);

      const fileId = await this.fileRepository.insert(conn, {
        entityType: 'COMMISSION_RECEIPT',
        entityId: row.id,
        filePath: relativePath,
        mimeType: file.mimetype,
        fileSize: file.size,
        originalFilename: path.basename(file.originalname || 'receipt').replace(/[^\w.\-]/g, '_'),
        uploadedByUserId: driverUserId,
        createdBy: driverUserId,
        updatedBy: driverUserId,
      });

      metadata.commissionReceiptSubmittedAt = this.formatDateTime(new Date());
      delete metadata.commissionRejectionReason;

      await this.bookingRepository.updateCommissionFields(conn, row.id, {
        commissionReceiptFileId: fileId,
        metadata,
        updatedBy: driverUserId,
      });

      if (previousFileId) {
        await this.fileRepository.softDelete(conn, previousFileId);
      }

      await this.bookingRepository.insertActivityLog(conn, row.id, {
        activityType: 'COMMISSION_RECEIPT_UPLOADED',
        actorUserId: driverUserId,
        actorRole: ROLES.DRIVER,
        description: `Commission receipt uploaded for ${bookingNumber}`,
        payload: { bookingNumber, fileId },
      });

      let outboxId = null;
      if (this.outboxRepository) {
        outboxId = await this.outboxRepository.insertNotificationEvent(conn, {
          aggregateId: row.id,
          eventType: EVENTS.RECEIPT_SUBMITTED,
          payload: {
            eventId: randomUUID(),
            eventName: EVENTS.RECEIPT_SUBMITTED,
            bookingId: row.id,
            bookingNumber,
          },
        });
      }

      if (idempotencyScope && this.settlementReceiptIdempotencyService) {
        await this.settlementReceiptIdempotencyService.complete(conn, {
          bookingId: idempotencyScope.bookingId,
          driverUserId: idempotencyScope.driverUserId,
          idempotencyKey: idempotencyScope.idempotencyKey,
          receiptFileId: fileId,
          responseStatus: HTTP_STATUS.OK,
          responsePayload: {
            receiptFileId: fileId,
            idempotent: false,
          },
        });
      }

      await conn.commit();
      transactionCommitted = true;

      if (outboxId && this.outboxProcessor) {
        await this.outboxProcessor.dispatchOutboxIds([outboxId]);
      }

      this.cleanupReceiptTempFile(file);

      const updated = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);
      const mapped = this.mapSettlementListItem(
        updated,
        settlementApiBase('driver/settlements'),
        ROLES.DRIVER,
      );
      if (!this.hasCommissionReceipt(updated)) {
        throw new AppError('Receipt was not saved', {
          statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
          errorCode: ERROR_CODES.INTERNAL_SERVER_ERROR,
        });
      }
      if (mapped.receiptStatus !== 'RECEIPT_SUBMITTED') {
        throw new AppError('Receipt was not saved', {
          statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
          errorCode: ERROR_CODES.INTERNAL_SERVER_ERROR,
        });
      }
      return { ...mapped, idempotent: false };
    } catch (err) {
      if (!transactionCommitted) {
        try {
          await conn.rollback();
        } catch (rollbackError) {
          logger.warn('Receipt transaction rollback failed', {
            error: rollbackError.message,
          });
        }

        if (idempotencyScope && this.settlementReceiptIdempotencyService) {
          try {
            await this.settlementReceiptIdempotencyService.releasePending(conn, idempotencyScope);
          } catch (releaseError) {
            logger.warn('Receipt idempotency pending release failed', {
              error: releaseError.message,
            });
          }
        }

        if (stagedFinalPath && fs.existsSync(stagedFinalPath)) {
          try {
            fs.unlinkSync(stagedFinalPath);
          } catch (cleanupError) {
            logger.warn('Uncommitted receipt file cleanup failed', {
              error: cleanupError.message,
            });
          }
        }
      }
      this.cleanupReceiptTempFile(file);
      throw err;
    } finally {
      conn.release();
    }
  }

  parseAdminFilters(query) {
    const filters = {
      status: query.status || null,
      driverId: query.driverId ? Number(query.driverId) : null,
      bookingNumber: query.bookingNumber?.trim() || null,
      overdueOnly: query.overdueOnly === 'true' || query.overdueOnly === true,
      completedDateFrom: null,
      completedDateTo: null,
    };
    if (query.completedDateFrom) {
      filters.completedDateFrom = `${query.completedDateFrom} 00:00:00`;
    }
    if (query.completedDateTo) {
      const end = new Date(`${query.completedDateTo}T00:00:00`);
      end.setDate(end.getDate() + 1);
      filters.completedDateTo = end.toISOString().slice(0, 19).replace('T', ' ');
    }
    return filters;
  }

  parsePagination(query) {
    const page = Number(query.page) || 1;
    const limit = Number(query.limit ?? query.page_size) || 20;
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const offset = (Math.max(page, 1) - 1) * safeLimit;
    return { page: Math.max(page, 1), limit: safeLimit, offset };
  }

  async listAdminSettlements(query, apiBasePath) {
    const filters = this.parseAdminFilters(query);
    const pagination = this.parsePagination(query);
    await this.reconcileMissingObligationsForAdminList(filters);
    const total = await this.bookingRepository.countAdminSettlements(filters);
    const rows = await this.bookingRepository.findAdminSettlements(filters, pagination);
    return {
      page: pagination.page,
      pageSize: pagination.limit,
      total,
      items: rows.map((row) => this.mapSettlementListItem(row, apiBasePath, ROLES.ADMIN)),
    };
  }

  async getAdminSettlement(bookingNumber, apiBasePath) {
    await this.reconcileMissingObligationForBooking(bookingNumber);
    const row = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);
    if (!row || !['SETTLEMENT_PENDING', 'COMPLETED'].includes(row.status)
      || row.commission_status === COMMISSION_STATUS.NOT_DUE_YET
      || row.commission_status === COMMISSION_STATUS.WAIVED) {
      throw new AppError('Settlement not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.SETTLEMENT_NOT_FOUND,
      });
    }
    return this.mapAdminDetail(row, apiBasePath);
  }

  async approve(bookingNumber, user, input = {}) {
    const conn = await this.pool.getConnection();
    let bookingTransition = null;
    let transactionCommitted = false;
    try {
      await conn.beginTransaction();
      const row = await this.bookingRepository.findSettlementByBookingNumberForUpdate(
        conn,
        bookingNumber,
      );
      if (!row) {
        throw new AppError('Settlement not found', {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.SETTLEMENT_NOT_FOUND,
        });
      }

      if (row.status === 'COMPLETED' && row.commission_status === COMMISSION_STATUS.PAID) {
        await conn.commit();
        const current = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);
        return this.mapAdminDetail(current, null);
      }

      if (row.status !== 'SETTLEMENT_PENDING') {
        throw new AppError('Settlement is not awaiting confirmation', {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.INVALID_STATUS_TRANSITION,
        });
      }

      if (!row.commission_receipt_file_id) {
        throw new AppError('Receipt must be submitted before approval', {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.RECEIPT_REQUIRED,
        });
      }

      const metadata = this.parseMetadata(row.metadata);
      this.assertPicketRemittanceConfirmed(row, input);
      const approvedAt = this.formatDateTime(new Date());
      const reviewEntry = {
        action: 'APPROVED',
        approvalMode: APPROVAL_MODES.RECEIPT_VERIFIED,
        reviewedByUserId: user.id,
        reviewedAt: approvedAt,
      };
      metadata.commissionReviewHistory = [...(metadata.commissionReviewHistory ?? []), reviewEntry];
      metadata.commissionApprovalMode = APPROVAL_MODES.RECEIPT_VERIFIED;
      metadata.commissionApprovedByUserId = user.id;
      metadata.commissionApprovedAt = approvedAt;
      metadata.commissionReceiptMissingAtApproval = false;
      snapshotPicketRemittance(row, metadata);
      delete metadata.commissionApprovalNote;
      delete metadata.commissionRejectionReason;

      await this.bookingRepository.updateCommissionFields(conn, row.id, {
        commissionStatus: COMMISSION_STATUS.PAID,
        commissionPaidAt: this.formatDateTime(new Date()),
        metadata,
        updatedBy: user.id,
      });

      if (this.bookingStatusService) {
        bookingTransition = await this.bookingStatusService.transitionInTransaction(
          conn,
          bookingNumber,
          { status: 'COMPLETED', reason: 'SETTLEMENT_CONFIRMED' },
          user,
          { skipAccessCheck: true },
        );
      }

      await this.bookingRepository.insertActivityLog(conn, row.id, {
        activityType: 'COMMISSION_APPROVED',
        actorUserId: user.id,
        actorRole: user.role,
        description: `Commission approved for ${bookingNumber}`,
        payload: {
          bookingNumber,
          approvalMode: APPROVAL_MODES.RECEIPT_VERIFIED,
          receiptPresent: true,
          companyRemittanceAmount: picketRemittance(row).amount,
          beforeStatus: row.commission_status,
          afterStatus: COMMISSION_STATUS.PAID,
        },
      });

      let outboxId = null;
      if (this.outboxRepository) {
        const driverRow = await this.bookingRepository.findSettlementNotificationDriver(conn, row.id);
        if (driverRow?.driver_user_id) {
          outboxId = await this.outboxRepository.insertNotificationEvent(conn, {
            aggregateId: row.id,
            eventType: EVENTS.SETTLEMENT_APPROVED,
            payload: {
              eventId: randomUUID(),
              eventName: EVENTS.SETTLEMENT_APPROVED,
              bookingId: row.id,
              bookingNumber,
              driverUserId: driverRow.driver_user_id,
              driverId: driverRow.driver_id,
            },
          });
        }
      }

      await conn.commit();
      transactionCommitted = true;

      if (outboxId && this.outboxProcessor) {
        await this.outboxProcessor.dispatchOutboxIds([outboxId]);
      }
      if (bookingTransition) {
        await this.bookingStatusService.dispatchOutboxAfterCommit(
          bookingTransition.outboxId,
        );
        this.bookingStatusService.emitDomainEvent(
          bookingTransition.domainEvent,
          bookingTransition.eventPayload,
        );
      }

      const updatedSettlement = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);

      return this.mapAdminDetail(updatedSettlement, null);
    } catch (err) {
      if (!transactionCommitted) {
        await conn.rollback();
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  async manualApproveWithoutReceipt(bookingNumber, note, user, input = {}) {
    const cleanNote = String(note ?? '').trim();
    if (!cleanNote) {
      throw new AppError('Manual approval note is required', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.ADMIN_APPROVAL_NOTE_REQUIRED,
      });
    }

    const conn = await this.pool.getConnection();
    let bookingTransition = null;
    let outboxId = null;
    let transactionCommitted = false;
    try {
      await conn.beginTransaction();
      const row = await this.bookingRepository.findSettlementByBookingNumberForUpdate(
        conn,
        bookingNumber,
      );
      if (!row) {
        throw new AppError('Settlement not found', {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.SETTLEMENT_NOT_FOUND,
        });
      }

      if (this.isManualApprovalReplayState(row)) {
        await conn.commit();
        transactionCommitted = true;
        const current = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);
        return this.mapAdminDetail(current, null);
      }

      if (row.commission_status === COMMISSION_STATUS.PAID) {
        throw new AppError('Settlement already approved', {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.SETTLEMENT_ALREADY_APPROVED,
        });
      }

      if (row.status !== 'SETTLEMENT_PENDING') {
        throw new AppError('Settlement is not awaiting confirmation', {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.SETTLEMENT_STALE_STATUS,
        });
      }

      const metadata = this.parseMetadata(row.metadata);
      if (this.isReceiptRejected(row, metadata)) {
        throw new AppError('Manual approval is not allowed for rejected settlements', {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.SETTLEMENT_MANUAL_APPROVAL_NOT_ALLOWED,
        });
      }

      if (this.hasCommissionReceipt(row)) {
        throw new AppError('Use receipt approval when a transfer slip exists', {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.SETTLEMENT_MANUAL_APPROVAL_NOT_ALLOWED,
        });
      }

      if (!(Number(row.commission_amount) > 0)) {
        throw new AppError('Settlement amount is not valid for manual approval', {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.SETTLEMENT_MANUAL_APPROVAL_NOT_ALLOWED,
        });
      }

      this.assertPicketRemittanceConfirmed(row, input);
      const approvedAt = this.formatDateTime(new Date());
      const reviewEntry = {
        action: 'APPROVED',
        approvalMode: APPROVAL_MODES.MANUAL_WITHOUT_RECEIPT,
        reviewedByUserId: user.id,
        reviewedAt: approvedAt,
        note: cleanNote,
        receiptPresent: false,
      };
      metadata.commissionReviewHistory = [...(metadata.commissionReviewHistory ?? []), reviewEntry];
      metadata.commissionApprovalMode = APPROVAL_MODES.MANUAL_WITHOUT_RECEIPT;
      metadata.commissionApprovalNote = cleanNote;
      metadata.commissionApprovedByUserId = user.id;
      metadata.commissionApprovedAt = approvedAt;
      metadata.commissionReceiptMissingAtApproval = true;
      snapshotPicketRemittance(row, metadata);
      delete metadata.commissionRejectionReason;

      await this.bookingRepository.updateCommissionFields(conn, row.id, {
        commissionStatus: COMMISSION_STATUS.PAID,
        commissionPaidAt: this.formatDateTime(new Date()),
        metadata,
        updatedBy: user.id,
      });

      if (this.bookingStatusService) {
        bookingTransition = await this.bookingStatusService.transitionInTransaction(
          conn,
          bookingNumber,
          { status: 'COMPLETED', reason: 'SETTLEMENT_MANUAL_CONFIRMED' },
          user,
          { skipAccessCheck: true },
        );
      }

      await this.bookingRepository.insertActivityLog(conn, row.id, {
        activityType: 'MANUAL_SETTLEMENT_APPROVED_WITHOUT_RECEIPT',
        actorUserId: user.id,
        actorRole: user.role,
        description: `Commission manually approved without receipt for ${bookingNumber}`,
        payload: {
          bookingNumber,
          driverId: row.driver_id,
          approvalMode: APPROVAL_MODES.MANUAL_WITHOUT_RECEIPT,
          approvalNote: cleanNote,
          approvedByUserId: user.id,
          approvedAt,
          receiptPresent: false,
          commissionAmount: Number(row.commission_amount),
          companyRemittanceAmount: picketRemittance(row).amount,
          beforeStatus: row.commission_status,
          afterStatus: COMMISSION_STATUS.PAID,
        },
      });

      if (this.outboxRepository) {
        const driverRow = await this.bookingRepository.findSettlementNotificationDriver(conn, row.id);
        if (driverRow?.driver_user_id) {
          outboxId = await this.outboxRepository.insertNotificationEvent(conn, {
            aggregateId: row.id,
            eventType: EVENTS.SETTLEMENT_APPROVED,
            payload: {
              eventId: randomUUID(),
              eventName: EVENTS.SETTLEMENT_APPROVED,
              bookingId: row.id,
              bookingNumber,
              driverUserId: driverRow.driver_user_id,
              driverId: driverRow.driver_id,
              approvalMode: APPROVAL_MODES.MANUAL_WITHOUT_RECEIPT,
            },
          });
        }
      }

      await conn.commit();
      transactionCommitted = true;

      if (outboxId && this.outboxProcessor) {
        await this.outboxProcessor.dispatchOutboxIds([outboxId]);
      }
      if (bookingTransition) {
        await this.bookingStatusService.dispatchOutboxAfterCommit(
          bookingTransition.outboxId,
        );
        this.bookingStatusService.emitDomainEvent(
          bookingTransition.domainEvent,
          bookingTransition.eventPayload,
        );
      }

      const updatedSettlement = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);

      return this.mapAdminDetail(updatedSettlement, null);
    } catch (err) {
      if (!transactionCommitted) {
        await conn.rollback();
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  async reject(bookingNumber, reason, user) {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const row = await this.bookingRepository.findSettlementByBookingNumberForUpdate(
        conn,
        bookingNumber,
      );
      if (!row || row.status !== 'SETTLEMENT_PENDING') {
        throw new AppError('Settlement not found', {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.SETTLEMENT_NOT_FOUND,
        });
      }

      if (row.commission_status === COMMISSION_STATUS.PAID) {
        throw new AppError('Approved settlement cannot be rejected', {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.RECEIPT_ALREADY_APPROVED,
        });
      }

      const metadata = this.parseMetadata(row.metadata);
      if (
        metadata.commissionRejectionReason === reason
        && !row.commission_receipt_file_id
        && row.commission_status !== COMMISSION_STATUS.PAID
      ) {
        await conn.commit();
        const current = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);
        return this.mapAdminDetail(current, null);
      }

      if (!row.commission_receipt_file_id) {
        throw new AppError('Receipt must be submitted before rejection', {
          statusCode: HTTP_STATUS.CONFLICT,
          errorCode: ERROR_CODES.RECEIPT_REQUIRED,
        });
      }

      if (row.commission_receipt_file_id) {
        await this.fileRepository.softDelete(conn, row.commission_receipt_file_id);
      }

      metadata.commissionRejectionReason = reason;
      metadata.commissionReviewHistory = [
        ...(metadata.commissionReviewHistory ?? []),
        {
          action: 'REJECTED',
          reason,
          reviewedByUserId: user.id,
          reviewedAt: this.formatDateTime(new Date()),
        },
      ];

      await this.bookingRepository.updateCommissionFields(conn, row.id, {
        commissionReceiptFileId: null,
        metadata,
        updatedBy: user.id,
      });

      await this.bookingRepository.insertActivityLog(conn, row.id, {
        activityType: 'COMMISSION_REJECTED',
        actorUserId: user.id,
        actorRole: user.role,
        description: `Commission receipt rejected for ${bookingNumber}`,
        payload: { bookingNumber, reason },
      });

      let outboxId = null;
      if (this.outboxRepository) {
        const [driverRows] = await conn.query(
          `
            SELECT b.driver_id, d.user_id AS driver_user_id
            FROM bookings b
            INNER JOIN drivers d ON d.id = b.driver_id
            WHERE b.id = ? AND b.deleted_at IS NULL
            LIMIT 1
          `,
          [row.id],
        );
        const driverRow = driverRows[0];
        if (driverRow?.driver_user_id) {
          outboxId = await this.outboxRepository.insertNotificationEvent(conn, {
            aggregateId: row.id,
            eventType: EVENTS.RECEIPT_REJECTED,
            payload: {
              eventId: randomUUID(),
              eventName: EVENTS.RECEIPT_REJECTED,
              bookingId: row.id,
              bookingNumber,
              driverUserId: driverRow.driver_user_id,
              driverId: driverRow.driver_id,
            },
          });
        }
      }

      await conn.commit();

      if (outboxId && this.outboxProcessor) {
        await this.outboxProcessor.dispatchOutboxIds([outboxId]);
      }

      const updatedSettlement = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);

      return this.mapAdminDetail(updatedSettlement, null);
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  resolveReceiptAbsolutePath(relativePath) {
    const normalized = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
    const absolute = path.join(uploadDir, normalized);
    if (!absolute.startsWith(uploadDir)) {
      throw new AppError('Invalid file path', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.FILE_NOT_FOUND,
      });
    }
    return absolute;
  }

  sanitizeDownloadFilename(name) {
    const base = String(name || 'receipt').replace(/[^\w.\-]/g, '_');
    return base.slice(0, 200) || 'receipt';
  }

  async getReceiptFileForActor(actor, bookingNumber, role) {
    const row = await this.bookingRepository.findSettlementByBookingNumber(bookingNumber);
    if (!row || !row.commission_receipt_file_id) {
      throw new AppError('File not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.FILE_NOT_FOUND,
      });
    }

    if (role === ROLES.DRIVER) {
      const driver = await this.resolveDriver(actor.id);
      const owns = await this.bookingRepository.driverOwnsSettlementBooking(
        driver.id,
        bookingNumber,
      );
      if (!owns) {
        throw new AppError('File not found', {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.FILE_NOT_FOUND,
        });
      }
    } else if (![ROLES.ADMIN, ROLES.SUPER_ADMIN].includes(role)) {
      throw new AppError('Forbidden', {
        statusCode: HTTP_STATUS.FORBIDDEN,
        errorCode: ERROR_CODES.FORBIDDEN,
      });
    }

    const file = await this.fileRepository.findById(row.commission_receipt_file_id);
    if (!file) {
      throw new AppError('File not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.FILE_NOT_FOUND,
      });
    }

    const absolutePath = this.resolveReceiptAbsolutePath(file.file_path);
    if (!fs.existsSync(absolutePath)) {
      throw new AppError('File not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.FILE_NOT_FOUND,
      });
    }

    return {
      absolutePath,
      mimeType: file.mime_type || 'application/octet-stream',
      fileName: this.sanitizeDownloadFilename(file.original_filename || 'receipt'),
    };
  }

  async driverHasBlockingSettlement(driverId) {
    const rows = await this.bookingRepository.findUnpaidSettlementsForDriver(driverId);
    const now = new Date();
    for (const row of rows) {
      const metadata = this.parseMetadata(row.metadata);
      if (this.isSettlementBlocking(row, metadata, now)) {
        return true;
      }
    }
    return false;
  }

  getSettlementBlockReason(driverId) {
    return this.driverHasBlockingSettlement(driverId).then((blocked) => {
      if (!blocked) return null;
      return 'Outstanding overdue or unresolved commission settlement';
    });
  }
}

module.exports = CommissionSettlementService;
