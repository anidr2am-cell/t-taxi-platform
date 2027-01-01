const { driverPush } = require('./driverPush');
const { createHash, randomUUID } = require('node:crypto');
const logger = require('../utils/logger');
const AppError = require('../utils/AppError');
const HTTP_STATUS = require('../constants/httpStatus');
const ERROR_CODES = require('../constants/errorCodes');
const ROLES = require('../constants/roles');
const NOTIFICATION_TYPES = require('../constants/notificationTypes');
const NOTIFICATION_CHANNELS = require('../constants/notificationChannels');
const DELIVERY_STATUS = require('../constants/notificationDeliveryStatus');
const RECIPIENT_TYPES = require('../constants/notificationRecipientTypes');
const { EVENTS } = require('../events');
const { createDeliveryAdapters } = require('./notificationDelivery.adapters');
const { emailAudience, emailPolicyError } = require('../policies/notificationEmail.policy');

const TOKEN_HASH_LOG_LENGTH = 8;

const FORBIDDEN_PAYLOAD_KEYS = new Set([
  'guestAccessToken',
  'guest_access_token',
  'token',
  'token_hash',
  'qrToken',
  'qr_token',
  'password',
  'accessToken',
  'refreshToken',
  'commission_receipt_file_id',
  'filePath',
  'file_path',
]);

const CONTENT = {
  [NOTIFICATION_TYPES.BOOKING_CREATED]: {
    title: 'Booking created',
    body: 'Your booking has been created.',
  },
  [NOTIFICATION_TYPES.BOOKING_CONFIRMED]: {
    title: 'Booking confirmed',
    body: 'Your booking has been confirmed.',
  },
  [NOTIFICATION_TYPES.BOOKING_CANCELLED]: {
    title: 'Booking cancelled',
    body: 'Your booking has been cancelled.',
  },
  [NOTIFICATION_TYPES.BOOKING_NO_SHOW]: {
    title: 'Booking marked no-show',
    body: 'Your booking has been marked as no-show.',
  },
  [NOTIFICATION_TYPES.DRIVER_ASSIGNED]: {
    title: 'Driver assigned',
    body: 'A driver has been assigned to your trip.',
  },
  [NOTIFICATION_TYPES.DRIVER_CALL_AVAILABLE]: {
    title: '새 예약이 도착했습니다',
    body: '새로운 예약 콜이 도착했습니다.',
  },
  [NOTIFICATION_TYPES.DRIVER_URGENT_CALL_NEW]: {
    title: '긴급 예약 요청',
    body: '긴급 예약 콜이 도착했습니다. 가능한 빠른 도착 시간을 제출해 주세요.',
  },
  [NOTIFICATION_TYPES.ADMIN_RELEASED]: {
    title: '배정이 취소되었습니다',
    body: '관리자에 의해 배정이 취소되었습니다. 자세한 사항은 고객센터로 문의해주세요',
  },
  [NOTIFICATION_TYPES.DRIVER_ARRIVED]: {
    title: 'Driver arrived',
    body: 'Your driver has arrived at the pickup location.',
  },
  [NOTIFICATION_TYPES.TRIP_ON_ROUTE]: {
    title: 'Driver on the way',
    body: 'Your driver is on the way to the pickup location.',
  },
  [NOTIFICATION_TYPES.TRIP_PICKED_UP]: {
    title: 'Trip started',
    body: 'Your trip has started.',
  },
  [NOTIFICATION_TYPES.TRIP_ENDED]: {
    title: 'Arrived at destination',
    body: 'You have arrived at your destination. Please rate your driver. Thank you for riding with us.',
  },
  [NOTIFICATION_TYPES.TRIP_COMPLETED]: {
    title: 'Trip completed',
    body: 'Your trip has been completed.',
  },
  [NOTIFICATION_TYPES.REVIEW_REQUESTED]: {
    title: 'Rate your trip',
    body: 'Please share feedback about your completed trip.',
  },
  [NOTIFICATION_TYPES.COMMISSION_REQUIRED]: {
    title: 'Commission payment required',
    body: 'Please submit your commission receipt for the completed trip.',
  },
  [NOTIFICATION_TYPES.RECEIPT_SUBMITTED]: {
    title: 'Receipt submitted',
    body: 'A driver submitted a commission receipt for review.',
  },
  [NOTIFICATION_TYPES.RECEIPT_REJECTED]: {
    title: 'Receipt rejected',
    body: 'Your commission receipt was rejected. Please resubmit.',
  },
  [NOTIFICATION_TYPES.SETTLEMENT_REJECTED]: {
    title: 'Settlement rejected',
    body: 'Your commission settlement was rejected. Please resubmit your receipt.',
  },
  [NOTIFICATION_TYPES.SETTLEMENT_APPROVED]: {
    title: 'Settlement approved',
    body: 'Your commission settlement has been approved.',
  },
  [NOTIFICATION_TYPES.DRIVER_REASSIGNED]: {
    title: 'Booking reassigned',
    body: 'You have been assigned to a new booking.',
  },
  [NOTIFICATION_TYPES.REVIEW_SUBMITTED]: {
    title: 'Review submitted',
    body: 'A customer submitted a review for a completed trip.',
  },
  [NOTIFICATION_TYPES.FLIGHT_DELAYED]: {
    title: 'Flight delayed',
    body: 'Your arrival flight has been delayed.',
  },
  [NOTIFICATION_TYPES.FLIGHT_CANCELLED]: {
    title: 'Flight cancelled',
    body: 'Your arrival flight has been cancelled.',
  },
  [NOTIFICATION_TYPES.FLIGHT_LANDED]: {
    title: 'Flight landed',
    body: 'Your arrival flight has landed.',
  },
};

class NotificationService {
  constructor(
    pool,
    notificationRepository,
    userRepository,
    bookingRepository,
    driverRepository,
    bookingService,
    adapters = null,
  ) {
    this.pool = pool;
    this.notificationRepository = notificationRepository;
    this.userRepository = userRepository;
    this.bookingRepository = bookingRepository;
    this.driverRepository = driverRepository;
    this.bookingService = bookingService;
    this.adapters = adapters ?? createDeliveryAdapters();
  }

  parsePagination(query) {
    const page = Number(query.page) || 1;
    const limit = Number(query.limit ?? query.page_size) || 20;
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const offset = (Math.max(page, 1) - 1) * safeLimit;
    return { page: Math.max(page, 1), limit: safeLimit, offset };
  }

  parseListFilters(query) {
    const filters = {
      notificationType: query.notificationType || null,
      unreadOnly: query.unreadOnly === 'true' || query.unreadOnly === true,
      createdFrom: null,
      createdTo: null,
    };
    if (query.createdFrom) filters.createdFrom = `${query.createdFrom} 00:00:00`;
    if (query.createdTo) {
      const end = new Date(`${query.createdTo}T00:00:00`);
      end.setDate(end.getDate() + 1);
      filters.createdTo = end.toISOString().slice(0, 19).replace('T', ' ');
    }
    return filters;
  }

  parseDeliveryFilters(query) {
    return {
      ...this.parseListFilters(query),
      channel: query.channel || null,
      deliveryStatus: query.deliveryStatus || null,
    };
  }

  sanitizePayload(payload) {
    const safe = {};
    for (const [key, value] of Object.entries(payload ?? {})) {
      if (FORBIDDEN_PAYLOAD_KEYS.has(key)) continue;
      if (typeof value === 'string' && value.length > 200) continue;
      safe[key] = value;
    }
    return safe;
  }

  hashDeviceToken(token) {
    return createHash('sha256').update(String(token)).digest('hex');
  }

  maskTokenHash(tokenHash) {
    return `${String(tokenHash).slice(0, 8)}...`;
  }

  mapDevice(row) {
    return {
      deviceId: row.id,
      platform: row.platform,
      token: this.maskTokenHash(row.fcm_token_hash),
      deviceName: row.device_name,
      appVersion: row.app_version,
      lastSeenAt: row.last_seen_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  buildDeviceId(tokenHash, platform) {
    return `${platform}:${tokenHash.slice(0, 32)}`;
  }

  async upsertDeviceInTransaction(data) {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const deviceId = await this.notificationRepository.upsertDevice(conn, data);
      await conn.commit();
      return deviceId;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async registerDeviceForUser(user, input) {
    const tokenHash = this.hashDeviceToken(input.token);
    const deviceId = await this.upsertDeviceInTransaction({
      userId: user.id,
      bookingId: null,
      platform: input.platform,
      token: input.token,
      tokenHash,
      deviceId: this.buildDeviceId(tokenHash, input.platform),
      deviceName: input.deviceName || null,
      appVersion: input.appVersion || null,
    });
    logger.info('Notification device registered', {
      ownerType: 'USER',
      userId: user.id,
      role: user.role,
      deviceId,
      tokenHashPrefix: tokenHash.slice(0, TOKEN_HASH_LOG_LENGTH),
    });
    const devices = await this.notificationRepository.listDevices({ userId: user.id });
    return this.mapDevice(devices.find((device) => device.id === deviceId) ?? devices[0]);
  }

  async listDevicesForUser(user) {
    const rows = await this.notificationRepository.listDevices({ userId: user.id });
    return { items: rows.map((row) => this.mapDevice(row)) };
  }

  async deactivateDeviceForUser(user, deviceId) {
    const updated = await this.notificationRepository.deactivateDevice(null, {
      userId: user.id,
      deviceId,
    });
    if (!updated) {
      throw new AppError('Notification device not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.NOT_FOUND,
      });
    }
    logger.info('Notification device deactivated', {
      ownerType: 'USER',
      userId: user.id,
      role: user.role,
      deviceId,
    });
    return { deviceId, active: false };
  }

  async resolveGuestBooking(bookingId, guestAccessToken) {
    const booking = await this.bookingRepository.findById(Number(bookingId));
    if (!booking) {
      throw new AppError('Booking not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.BOOKING_NOT_FOUND,
      });
    }
    const conn = await this.pool.getConnection();
    try {
      await this.bookingService.assertCustomerOrGuestAccess(
        conn,
        booking,
        null,
        guestAccessToken,
      );
    } finally {
      conn.release();
    }
    return booking;
  }

  async registerDeviceForGuestBooking(bookingId, guestAccessToken, input) {
    const booking = await this.resolveGuestBooking(bookingId, guestAccessToken);
    const tokenHash = this.hashDeviceToken(input.token);
    const deviceId = await this.upsertDeviceInTransaction({
      userId: null,
      bookingId: booking.id,
      platform: input.platform,
      token: input.token,
      tokenHash,
      deviceId: this.buildDeviceId(tokenHash, input.platform),
      deviceName: input.deviceName || null,
      appVersion: input.appVersion || null,
    });
    logger.info('Notification device registered', {
      ownerType: 'GUEST_BOOKING',
      bookingId: booking.id,
      deviceId,
      tokenHashPrefix: tokenHash.slice(0, TOKEN_HASH_LOG_LENGTH),
    });
    const devices = await this.notificationRepository.listDevices({ bookingId: booking.id });
    return this.mapDevice(devices.find((device) => device.id === deviceId) ?? devices[0]);
  }

  async deactivateDeviceForGuestBooking(bookingId, guestAccessToken, deviceId) {
    const booking = await this.resolveGuestBooking(bookingId, guestAccessToken);
    const updated = await this.notificationRepository.deactivateDevice(null, {
      bookingId: booking.id,
      deviceId,
    });
    if (!updated) {
      throw new AppError('Notification device not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.NOT_FOUND,
      });
    }
    logger.info('Notification device deactivated', {
      ownerType: 'GUEST_BOOKING',
      bookingId: booking.id,
      deviceId,
    });
    return { deviceId, active: false };
  }

  buildIdempotencyKey(eventId, notificationType, recipientKey) {
    const base = `${eventId}:${notificationType}:${recipientKey}`;
    if (base.length <= 128) return base;
    return createHash('sha256').update(base).digest('hex');
  }

  buildRecipientKey(spec) {
    if (spec.recipientType === RECIPIENT_TYPES.GUEST_BOOKING) {
      return `guest_booking:${spec.bookingId}`;
    }
    return `user:${spec.userId}`;
  }

  resolveContent(notificationType, bookingNumber) {
    const template = CONTENT[notificationType] ?? { title: 'Notification', body: 'You have a new notification.' };
    const suffix = bookingNumber ? ` (${bookingNumber})` : '';
    return {
      title: template.title,
      body: `${template.body}${suffix}`,
    };
  }

  async handleDomainEvent(eventName, payload) {
    const specs = await this.buildSpecsForEvent(eventName, payload);
    for (const spec of specs) {
      if (eventName === EVENTS.BOOKING_CANCELLED && payload.asyncCancellation === true) {
        spec.payload = { ...spec.payload, asyncCancellation: true };
      }
      await this.createNotificationIdempotent(spec);
    }
  }

  async buildSpecsForEvent(eventName, payload) {
    const booking = payload.bookingId
      ? await this.bookingRepository.findById(payload.bookingId)
      : null;
    const bookingNumber = payload.bookingNumber ?? booking?.booking_number ?? null;
    const eventId = payload.eventId ?? this.fallbackEventId(eventName, payload);
    const specs = [];

    const customerUserId = payload.customerUserId ?? booking?.customer_user_id ?? null;
    const driverUserId = payload.driverUserId ?? booking?.driver_user_id ?? null;
    const driverId = payload.driverId ?? booking?.driver_id ?? null;

    const customerPayload = this.sanitizePayload({ bookingNumber });
    const customerEmailPayload = this.sanitizePayload({ bookingNumber, locale: payload.locale ?? payload.language ?? null,
      ...(eventName===EVENTS.TRIP_COMPLETED && ['DRIVER_ASSIGNED','ON_ROUTE','DRIVER_ARRIVED','PICKED_UP'].includes(payload.previousStatus) ? {tripEndedDirectly:true} : {}),
    });

    const addCustomer = (notificationType) => {
      if (customerUserId) {
        specs.push({
          eventId,
          eventName,
          notificationType,
          recipientType: RECIPIENT_TYPES.USER,
          userId: customerUserId,
          bookingId: payload.bookingId ?? booking?.id ?? null,
          audienceRole: ROLES.CUSTOMER,
          payload: customerEmailPayload,
        });
      } else if (payload.bookingId || booking?.id) {
        specs.push({
          eventId,
          eventName,
          notificationType,
          recipientType: RECIPIENT_TYPES.GUEST_BOOKING,
          bookingId: payload.bookingId ?? booking.id,
          audienceRole: ROLES.CUSTOMER,
          payload: customerEmailPayload,
        });
      }
    };

    const addDriver = (notificationType) => {
      if (!driverUserId) return;
      specs.push({
        eventId,
        eventName,
        notificationType,
        recipientType: RECIPIENT_TYPES.USER,
        userId: driverUserId,
        recipientDriverId: driverId,
        bookingId: payload.bookingId ?? booking?.id ?? null,
        audienceRole: ROLES.DRIVER,
        payload: customerPayload,
      });
    };

    const addAdmins = async (notificationType) => {
      const admins = await this.userRepository.findActiveByRoles([ROLES.ADMIN, ROLES.SUPER_ADMIN]);
      for (const admin of admins) {
        specs.push({
          eventId,
          eventName,
          notificationType,
          recipientType: RECIPIENT_TYPES.USER,
          userId: admin.id,
          bookingId: payload.bookingId ?? booking?.id ?? null,
          audienceRole: admin.role,
          payload: customerPayload,
        });
      }
    };

    switch (eventName) {
      case EVENTS.BOOKING_CREATED:
        addCustomer(NOTIFICATION_TYPES.BOOKING_CREATED);
        await addAdmins(NOTIFICATION_TYPES.BOOKING_CREATED);
        break;
      case EVENTS.BOOKING_CONFIRMED:
        addCustomer(NOTIFICATION_TYPES.BOOKING_CONFIRMED);
        break;
      case EVENTS.DRIVER_ASSIGNED:
        addCustomer(NOTIFICATION_TYPES.DRIVER_ASSIGNED);
        addDriver(NOTIFICATION_TYPES.DRIVER_ASSIGNED);
        break;
      case EVENTS.DRIVER_REASSIGNED:
        addDriver(NOTIFICATION_TYPES.DRIVER_REASSIGNED);
        break;
      case EVENTS.DRIVER_ARRIVED:
        addCustomer(NOTIFICATION_TYPES.DRIVER_ARRIVED);
        break;
      case EVENTS.TRIP_ON_ROUTE:
        addCustomer(NOTIFICATION_TYPES.TRIP_ON_ROUTE);
        break;
      case EVENTS.TRIP_PICKED_UP:
        addCustomer(NOTIFICATION_TYPES.TRIP_PICKED_UP);
        break;
      case EVENTS.TRIP_ENDED:
        addCustomer(NOTIFICATION_TYPES.TRIP_ENDED);
        break;
      case EVENTS.TRIP_COMPLETED:
        addCustomer(NOTIFICATION_TYPES.TRIP_COMPLETED);
        break;
      case EVENTS.BOOKING_CANCELLED:
        addCustomer(NOTIFICATION_TYPES.BOOKING_CANCELLED);
        addDriver(NOTIFICATION_TYPES.BOOKING_CANCELLED);
        await addAdmins(NOTIFICATION_TYPES.BOOKING_CANCELLED);
        break;
      case EVENTS.BOOKING_NO_SHOW:
        addCustomer(NOTIFICATION_TYPES.BOOKING_NO_SHOW);
        addDriver(NOTIFICATION_TYPES.BOOKING_NO_SHOW);
        await addAdmins(NOTIFICATION_TYPES.BOOKING_NO_SHOW);
        break;
      case EVENTS.COMMISSION_REQUIRED:
        addDriver(NOTIFICATION_TYPES.COMMISSION_REQUIRED);
        break;
      case EVENTS.RECEIPT_SUBMITTED:
        await addAdmins(NOTIFICATION_TYPES.RECEIPT_SUBMITTED);
        break;
      case EVENTS.RECEIPT_REJECTED:
        addDriver(NOTIFICATION_TYPES.SETTLEMENT_REJECTED);
        break;
      case EVENTS.SETTLEMENT_APPROVED:
        addDriver(NOTIFICATION_TYPES.SETTLEMENT_APPROVED);
        break;
      case EVENTS.REVIEW_SUBMITTED:
        await addAdmins(NOTIFICATION_TYPES.REVIEW_SUBMITTED);
        break;
      case EVENTS.FLIGHT_DELAYED:
        addCustomer(NOTIFICATION_TYPES.FLIGHT_DELAYED);
        addDriver(NOTIFICATION_TYPES.FLIGHT_DELAYED);
        await addAdmins(NOTIFICATION_TYPES.FLIGHT_DELAYED);
        break;
      case EVENTS.FLIGHT_CANCELLED:
        addCustomer(NOTIFICATION_TYPES.FLIGHT_CANCELLED);
        addDriver(NOTIFICATION_TYPES.FLIGHT_CANCELLED);
        await addAdmins(NOTIFICATION_TYPES.FLIGHT_CANCELLED);
        break;
      case EVENTS.FLIGHT_LANDED:
        addCustomer(NOTIFICATION_TYPES.FLIGHT_LANDED);
        addDriver(NOTIFICATION_TYPES.FLIGHT_LANDED);
        await addAdmins(NOTIFICATION_TYPES.FLIGHT_LANDED);
        break;
      default:
        break;
    }

    return specs;
  }

  fallbackEventId(eventName, payload) {
    const material = [
      eventName,
      payload.bookingId ?? '',
      payload.bookingNumber ?? '',
      payload.occurredAt ?? '',
      payload.actorUserId ?? '',
    ].join(':');
    return createHash('sha256').update(material).digest('hex').slice(0, 36);
  }

  async createNotificationIdempotent(spec) {
    const result = await this._persistNotificationIdempotent(spec);
    if (result.notificationId && result.created) {
      await this.processDeliveries(result.notificationId);
    }
    return result;
  }

  async sendDirectNotification({
    recipientUserId,
    recipientDriverId = null,
    bookingId = null,
    notificationType,
    payload = {},
    idempotencyKey = null,
    eventId = null,
    eventName = null,
    audienceRole = ROLES.DRIVER,
    title = null,
    body = null,
  }) {
    const spec = {
      eventId: eventId ?? randomUUID(),
      eventName: eventName ?? `direct.${String(notificationType).toLowerCase()}`,
      notificationType,
      recipientType: RECIPIENT_TYPES.USER,
      userId: recipientUserId,
      recipientDriverId,
      bookingId,
      audienceRole,
      payload: this.sanitizePayload(payload),
      idempotencyKey,
    };

    const contentOverride = title && body ? { title, body } : null;
    const result = await this._persistNotificationIdempotent(spec, { contentOverride });
    if (result.notificationId && result.created) {
      await this.processDeliveries(result.notificationId);
    }
    return result;
  }

  async _persistNotificationIdempotent(spec, options = {}) {
    const conn = await this.pool.getConnection();

    try {
      await conn.beginTransaction();
      const result = await this.persistDirectNotificationTx(conn, spec, options);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      if (err.code === 'ER_DUP_ENTRY') {
        const idempotencyKey = spec.idempotencyKey
          ?? this.buildIdempotencyKey(
            spec.eventId,
            spec.notificationType,
            this.buildRecipientKey(spec),
          );
        const row = await this.notificationRepository.findByIdempotencyKey(null, idempotencyKey);
        return { notificationId: row?.id, created: false, idempotencyKey };
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  async persistDirectNotificationTx(conn, spec, options = {}) {
    const recipientKey = this.buildRecipientKey(spec);
    const idempotencyKey = spec.idempotencyKey
      ?? this.buildIdempotencyKey(spec.eventId, spec.notificationType, recipientKey);
    const content = options.contentOverride
      ?? this.resolveContent(spec.notificationType, spec.payload?.bookingNumber);

    const existing = await this.notificationRepository.findByIdempotencyKey(conn, idempotencyKey);
    if (existing) {
      return { notificationId: existing.id, created: false, idempotencyKey };
    }

    let notificationId;
    try {
      notificationId = await this.notificationRepository.insert(conn, {
        recipientType: spec.recipientType,
        userId: spec.userId ?? null,
        recipientDriverId: spec.recipientDriverId ?? null,
        bookingId: spec.bookingId ?? null,
        audienceRole: spec.audienceRole ?? null,
        eventId: spec.eventId,
        eventName: spec.eventName,
        idempotencyKey,
        notificationType: spec.notificationType,
        title: content.title,
        body: content.body,
        payload: spec.payload,
      });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        const row = await this.notificationRepository.findByIdempotencyKey(conn, idempotencyKey);
        return { notificationId: row?.id, created: false, idempotencyKey };
      }
      throw err;
    }

    for (const channel of Object.values(NOTIFICATION_CHANNELS)) {
      const existingDelivery = await this.notificationRepository.findDeliveryByNotificationAndChannel(
        notificationId,
        channel,
        conn,
      );
      if (!existingDelivery) {
        await this.notificationRepository.insertDelivery(conn, {
          notificationId,
          channel,
          deliveryStatus: channel === NOTIFICATION_CHANNELS.EMAIL && emailPolicyError(spec)
            ? DELIVERY_STATUS.SKIPPED : DELIVERY_STATUS.PENDING,
          lastError: channel === NOTIFICATION_CHANNELS.EMAIL ? emailPolicyError(spec) : null,
        });
      }
    }

    return { notificationId, created: true, idempotencyKey };
  }

  buildDirectNotificationSpec({
    recipientUserId,
    recipientDriverId = null,
    bookingId = null,
    notificationType,
    payload = {},
    idempotencyKey = null,
    eventId = null,
    eventName = null,
    audienceRole = ROLES.DRIVER,
  }) {
    return {
      eventId: eventId ?? randomUUID(),
      eventName: eventName ?? `direct.${String(notificationType).toLowerCase()}`,
      notificationType,
      recipientType: RECIPIENT_TYPES.USER,
      userId: recipientUserId,
      recipientDriverId,
      bookingId,
      audienceRole,
      payload: this.sanitizePayload(payload),
      idempotencyKey,
    };
  }

  async processDeliveriesForIdempotencyKey(idempotencyKey) {
    const existing = await this.notificationRepository.findByIdempotencyKey(null, idempotencyKey);
    if (!existing?.id) {
      return false;
    }
    await this.processDeliveries(existing.id);
    return true;
  }

  async recoverPendingDeliveries(limit = 100) {
    if (typeof this.notificationRepository.findRecoverableNotificationIds !== 'function') {
      return 0;
    }
    const notificationIds = await this.notificationRepository.findRecoverableNotificationIds(limit);
    for (const notificationId of notificationIds) {
      await this.processDeliveries(notificationId);
    }
    return notificationIds.length;
  }

  async processDeliveries(notificationId) {
    const notification = await this.notificationRepository.findById(notificationId);
    if (!notification) return;

    const deliveries = await this.notificationRepository.findDeliveriesByNotificationId(notificationId);
    const recipient = { userId: notification.user_id, bookingId: notification.booking_id };

    if (['CUSTOMER_GATE_ARRIVED','CUSTOMER_BOOKING_UPDATED'].includes(notification.type)) {
      const current = notification.type !== 'CUSTOMER_GATE_ARRIVED' && await this.notificationRepository.isGateArrivalCurrent(notification);
      if (!current) {
        for (const delivery of deliveries) {
          if (delivery.delivery_status === DELIVERY_STATUS.PENDING || delivery.delivery_status === DELIVERY_STATUS.FAILED) {
            await this.recordDeliveryResult(notificationId, delivery, { status: DELIVERY_STATUS.SKIPPED, error: notification.type === 'CUSTOMER_GATE_ARRIVED' ? 'PERMANENT_GATE_ARRIVAL_ASSIGNMENT_CHANGED' : 'PERMANENT_BOOKING_CHANGE_ASSIGNMENT_CHANGED' });
          }
        }
        return;
      }
    }

    for (const delivery of deliveries) {
      if (delivery.delivery_status === DELIVERY_STATUS.DELIVERED
        || delivery.delivery_status === DELIVERY_STATUS.SKIPPED) {
        continue;
      }

      if (delivery.last_error?.startsWith('PERMANENT_') || Number(delivery.attempt_count) >= 3) {
        continue;
      }

      const adapter = this.adapters[delivery.channel];
      if (!adapter) continue;

      const cancellation = notification.type === 'BOOKING_CANCELLED';
      const start = performance.now();
      const metric = { notificationId, channel: delivery.channel };
      const alarm = cancellation && setTimeout(() => logger.warn('Cancellation delivery slow', metric), 3000);
      try {
        if (delivery.channel === NOTIFICATION_CHANNELS.EMAIL && adapter.excludesOrderEmail?.(notification)) {
          await this.recordDeliveryResult(notificationId, delivery, {
            status: DELIVERY_STATUS.SKIPPED, error: 'EMAIL_POLICY_RECIPIENT_EXCLUDED',
          });
          continue;
        }
        if (cancellation && notification.payload?.asyncCancellation === true &&
            (delivery.channel === NOTIFICATION_CHANNELS.FCM ||
             (delivery.channel === NOTIFICATION_CHANNELS.EMAIL && emailAudience(notification) !== ROLES.CUSTOMER))) {
          if (!await this.notificationRepository.reserveCancellationChannel(delivery)) continue;
          delivery.channelReserved = true;
        }
        if (cancellation) delivery.cancellation = true;
        if (delivery.channel === NOTIFICATION_CHANNELS.EMAIL) {
          const policyError = emailPolicyError(notification);
          if (policyError) {
            await this.recordDeliveryResult(notificationId, delivery, { status: DELIVERY_STATUS.SKIPPED, error: policyError });
            continue;
          }
          if (emailAudience(notification) === ROLES.CUSTOMER) {
            if ((adapter.isConfigured && !adapter.isConfigured()) || (adapter.getRecipientEmail && !adapter.getRecipientEmail(notification))) {
              await this.recordDeliveryResult(notificationId, delivery, await adapter.send(notification, recipient));
              continue;
            }
            // Reserve before SMTP, under a booking row lock. An ambiguous send is
            // never retried: avoiding duplicate customer mail takes precedence.
            const claim = await this.notificationRepository.claimCustomerEmail(notification, delivery);
            if (claim.alreadyProcessed) continue;
            if (!claim.allowed) {
              await this.recordDeliveryResult(notificationId, delivery, { status: DELIVERY_STATUS.SKIPPED, error: claim.error });
              continue;
            }
            delivery.emailReserved = true;
            delivery.emailAttempt = claim.attempt;
          }
        }
        const result = delivery.channel === NOTIFICATION_CHANNELS.FCM
          ? await this.sendFcmToActiveDevices(notification, recipient)
          : await adapter.send(notification, { ...recipient, emailAttempt: delivery.emailAttempt,
            saveEmailEnvelope: delivery.emailAttempt ? (encrypted) => this.notificationRepository.saveEmailEnvelope(delivery.emailAttempt.id, encrypted) : undefined });
        await this.recordDeliveryResult(notificationId, delivery, result);
      } catch (err) {
        if (delivery.channelReserved) {
          await this.recordDeliveryResult(notificationId, delivery, {
            status: DELIVERY_STATUS.FAILED, error: 'PERMANENT_CANCEL_SEND_UNCERTAIN', permanent: true,
          });
          continue;
        }
        await this.recordDeliveryResult(notificationId, delivery, {
          status: DELIVERY_STATUS.FAILED,
          error: delivery.channel === NOTIFICATION_CHANNELS.EMAIL && emailAudience(notification) === ROLES.CUSTOMER
            ? `PERMANENT_EMAIL_SEND_UNCERTAIN:${this.safeDeliveryError(err)}` : this.safeDeliveryError(err),
        });
        logger.warn('Notification adapter failed', {
          notificationId,
          channel: delivery.channel,
          error: cancellation ? 'CANCELLATION_ADAPTER_ERROR' : this.safeDeliveryError(err),
        });
      } finally {
        if (cancellation) {
          clearTimeout(alarm);
          logger.info('Cancellation channel finished', { ...metric, elapsedMs: Math.round(performance.now() - start) });
        }
      }
    }
  }

  async sendFcmToActiveDevices(notification, recipient) {
    const adapter = this.adapters[NOTIFICATION_CHANNELS.FCM];
    if (!adapter) return { status: DELIVERY_STATUS.SKIPPED, error: 'CONFIG_MISSING' };
    if (typeof this.notificationRepository.findActiveFcmDevicesForRecipient !== 'function') {
      return { status: DELIVERY_STATUS.SKIPPED, error: 'CONFIG_MISSING_FCM_TOKEN' };
    }

    const devices = await this.notificationRepository.findActiveFcmDevicesForRecipient(recipient);
    if (!devices.length) {
      return { status: DELIVERY_STATUS.SKIPPED, error: 'CONFIG_MISSING_FCM_TOKEN' };
    }

    let delivered = 0;
    let transientError = null;
    let permanentFailures = 0;
    let uncertain = false;

    for (const device of devices) {
      try {
        const result = await adapter.send({
          ...driverPush(notification, device),
          fcmToken: device.fcm_token,
        }, recipient);
        if (result.status === DELIVERY_STATUS.DELIVERED) {
          delivered += 1;
        } else if (result.permanent) {
          permanentFailures += 1;
          await this.notificationRepository.deactivateDeviceById(null, device.id);
        } else if (result.status === DELIVERY_STATUS.FAILED) {
          transientError = result.error ?? 'FCM_DELIVERY_FAILED';
        }
      } catch (err) {
        if (notification.payload?.asyncCancellation === true &&
            !['messaging/server-unavailable', 'messaging/message-rate-exceeded',
              'messaging/device-message-rate-exceeded'].includes(err.code)) {
          uncertain = true;
        }
        transientError = this.safeDeliveryError(err);
      }
    }

    if (uncertain) {
      logger.warn('Cancellation push requires review', { notificationId: notification.id });
      if (!delivered) return { status: DELIVERY_STATUS.FAILED, permanent: true, error: 'PERMANENT_CANCEL_SEND_UNCERTAIN' };
    }
    if (delivered > 0) {
      return { status: DELIVERY_STATUS.DELIVERED };
    }
    if (transientError) {
      return { status: DELIVERY_STATUS.FAILED, error: transientError };
    }
    if (permanentFailures > 0) {
      return { status: DELIVERY_STATUS.FAILED, error: 'PERMANENT_FCM_INVALID_TOKEN', permanent: true };
    }
    return { status: DELIVERY_STATUS.SKIPPED, error: 'CONFIG_MISSING_FCM_TOKEN' };
  }

  safeDeliveryError(err) {
    const value = typeof err === 'string' ? err : err?.code || err?.message || 'DELIVERY_FAILED';
    return String(value).slice(0, 120);
  }

  async recordDeliveryResult(notificationId, delivery, result) {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      if (delivery.emailAttempt) {
        await this.notificationRepository.finishEmailAttempt(conn, delivery.emailAttempt.id,
          result.emailTrace || { outcome: result.status === DELIVERY_STATUS.DELIVERED ? 'ACCEPTED' : 'UNKNOWN', errorCode: result.error });
      }
      const deliveredAt = result.status === DELIVERY_STATUS.DELIVERED
        ? new Date().toISOString().slice(0, 19).replace('T', ' ')
        : null;
      const error = result.permanent && result.error && !String(result.error).startsWith('PERMANENT_')
        ? `PERMANENT_${result.error}`
        : result.error ?? null;
      await this.notificationRepository.updateDeliveryStatus(
        conn,
        delivery.id,
        result.status,
        error,
        deliveredAt,
        !delivery.emailReserved && !delivery.channelReserved,
      );
      await conn.commit();
      if (delivery.cancellation && (result.status === DELIVERY_STATUS.FAILED ||
          (delivery.channel === 'EMAIL' && result.status === DELIVERY_STATUS.SKIPPED && !error?.startsWith('EMAIL_POLICY_')))) {
        logger.warn('Cancellation delivery needs attention', {
          notificationId, channel: delivery.channel, status: result.status,
          permanent: Boolean(error?.startsWith('PERMANENT_')), attempt: Number(delivery.attempt_count) + 1,
        });
      }
      return true;
    } catch (err) {
      await conn.rollback();
      logger.warn('Notification delivery update failed', {
        notificationId,
        channel: delivery.channel,
        error: this.safeDeliveryError(err),
      });
      return false;
    } finally {
      conn.release();
    }
  }

  mapDeliveryStatusItem(row) {
    return {
      deliveryId: row.id,
      notificationId: row.notification_id,
      notificationType: row.notification_type,
      eventName: row.event_name,
      bookingId: row.booking_id,
      bookingNumber: row.booking_number,
      audienceRole: row.audience_role,
      channel: row.channel,
      deliveryStatus: row.delivery_status,
      attemptCount: Number(row.attempt_count ?? 0),
      lastError: row.last_error,
      deliveredAt: row.delivered_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async listDeliveryStatuses(query) {
    const pagination = this.parsePagination(query);
    const filters = this.parseDeliveryFilters(query);
    const total = await this.notificationRepository.countDeliveries(filters);
    const rows = await this.notificationRepository.findDeliveries(filters, pagination);
    return {
      page: pagination.page,
      pageSize: pagination.limit,
      total,
      items: rows.map((row) => this.mapDeliveryStatusItem(row)),
    };
  }

  async listEmailReviews(query = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const items = await this.notificationRepository.emailReviewRows(query.includeHandled === true || query.includeHandled === 'true', page);
    return { items, page, hasMore: items.length === 100 };
  }

  async reviewEmailDelivery(id, input, actor) {
    if (![ROLES.ADMIN, ROLES.SUPER_ADMIN].includes(actor?.role)) throw new AppError('Administrator required', { statusCode: 403 });
    const delivery = await this.notificationRepository.findEmailDelivery(id);
    if (!delivery) throw new AppError('Email delivery not found', { statusCode: 404 });
    if (input.action !== 'RETRY_APPROVED') {
      const recorded = await this.notificationRepository.addEmailReview(id, actor.id, input.action, input.reason);
      if (!recorded) throw new AppError('Customer email not found', { statusCode: 404 });
      return { recorded: true };
    }
    const notification = await this.notificationRepository.findById(delivery.notification_id);
    if (!notification || emailAudience(notification) !== ROLES.CUSTOMER || emailPolicyError(notification)) {
      throw new AppError('Email recovery blocked by policy', { statusCode: 409, errorCode: 'EMAIL_RECOVERY_BLOCKED' });
    }
    const emailAdapter = this.adapters.EMAIL;
    if (!emailAdapter || emailAdapter.excludesOrderEmail?.(notification) || (emailAdapter.isConfigured && !emailAdapter.isConfigured())
      || (emailAdapter.getRecipientEmail && !emailAdapter.getRecipientEmail(notification))) {
      throw new AppError('Email delivery unavailable', { statusCode: 409, errorCode: 'EMAIL_RECOVERY_BLOCKED' });
    }
    const claim = await this.notificationRepository.claimCustomerEmail(notification, delivery, {
      expectedAttemptId: input.expectedAttemptId, actorUserId: actor.id, reason: input.reason,
    });
    if (!claim.allowed) throw new AppError('Email non-acceptance must be proven', { statusCode: 409, errorCode: 'EMAIL_RECOVERY_BLOCKED' });
    delivery.emailReserved = true;
    delivery.emailAttempt = claim.attempt;
    let result;
    try {
      result = await emailAdapter.send(notification, { emailAttempt: claim.attempt,
        saveEmailEnvelope: (encrypted) => this.notificationRepository.saveEmailEnvelope(claim.attempt.id, encrypted) });
    } catch (err) {
      result = { status: DELIVERY_STATUS.FAILED, error: 'PERMANENT_EMAIL_SEND_UNCERTAIN', emailTrace: { outcome: 'UNKNOWN', errorCode: this.safeDeliveryError(err) } };
    }
    const trackingSaved = await this.recordDeliveryResult(notification.id, delivery, result);
    return { deliveryId: id, deliveryStatus: result.status, outcome: result.emailTrace?.outcome || 'UNKNOWN', trackingSaved };
  }

  mapListItem(row) {
    return {
      notificationId: row.id,
      notificationType: row.type,
      title: row.title,
      body: row.body,
      payload: this.sanitizePayload(row.payload ?? {}),
      read: row.read_at != null,
      readAt: row.read_at,
      createdAt: row.created_at,
    };
  }

  async listForUser(userId, audienceRole, query) {
    const pagination = this.parsePagination(query);
    const filters = {
      ...this.parseListFilters(query),
      userId,
      recipientType: RECIPIENT_TYPES.USER,
      audienceRole,
    };
    const total = await this.notificationRepository.countNotifications(filters);
    const rows = await this.notificationRepository.findNotifications(filters, pagination);
    return {
      page: pagination.page,
      pageSize: pagination.limit,
      total,
      items: rows.map((row) => this.mapListItem(row)),
    };
  }

  async listForGuestBooking(bookingId, query) {
    const pagination = this.parsePagination(query);
    const filters = {
      ...this.parseListFilters(query),
      bookingId,
      recipientType: RECIPIENT_TYPES.GUEST_BOOKING,
    };
    const total = await this.notificationRepository.countNotifications(filters);
    const rows = await this.notificationRepository.findNotifications(filters, pagination);
    return {
      page: pagination.page,
      pageSize: pagination.limit,
      total,
      items: rows.map((row) => this.mapListItem(row)),
    };
  }

  async listForCustomerOwnedBooking(bookingId, userId, query) {
    const pagination = this.parsePagination(query);
    const listFilters = this.parseListFilters(query);
    const userFilters = {
      ...listFilters,
      userId,
      recipientType: RECIPIENT_TYPES.USER,
      audienceRole: ROLES.CUSTOMER,
      bookingId,
    };
    const guestFilters = {
      ...listFilters,
      bookingId,
      recipientType: RECIPIENT_TYPES.GUEST_BOOKING,
    };
    const fetchAll = { limit: 1000, offset: 0 };
    const [userRows, guestRows] = await Promise.all([
      this.notificationRepository.findNotifications(userFilters, fetchAll),
      this.notificationRepository.findNotifications(guestFilters, fetchAll),
    ]);

    const seen = new Set();
    const merged = [];
    for (const row of [...userRows, ...guestRows]) {
      if (seen.has(row.id)) {
        continue;
      }
      seen.add(row.id);
      merged.push(row);
    }
    merged.sort((a, b) => {
      const aTime = new Date(a.created_at).getTime();
      const bTime = new Date(b.created_at).getTime();
      if (bTime !== aTime) {
        return bTime - aTime;
      }
      return b.id - a.id;
    });

    const total = merged.length;
    const pageRows = merged.slice(pagination.offset, pagination.offset + pagination.limit);
    return {
      page: pagination.page,
      pageSize: pagination.limit,
      total,
      items: pageRows.map((row) => this.mapListItem(row)),
    };
  }

  async unreadCountForUser(userId, audienceRole) {
    const count = await this.notificationRepository.countUnread({
      userId,
      recipientType: RECIPIENT_TYPES.USER,
      audienceRole,
    });
    return { unreadCount: count };
  }

  async unreadCountForGuestBooking(bookingId) {
    const count = await this.notificationRepository.countUnread({
      bookingId,
      recipientType: RECIPIENT_TYPES.GUEST_BOOKING,
    });
    return { unreadCount: count };
  }

  async markReadForUser(userId, audienceRole, notificationId) {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const updated = await this.notificationRepository.markRead(conn, notificationId, {
        userId,
        recipientType: RECIPIENT_TYPES.USER,
        audienceRole,
      });
      if (!updated) {
        throw new AppError('Notification not found', {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.NOTIFICATION_NOT_FOUND,
        });
      }
      await conn.commit();
      return { notificationId, read: true };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async markAllReadForUser(userId, audienceRole) {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const count = await this.notificationRepository.markAllRead(conn, {
        userId,
        recipientType: RECIPIENT_TYPES.USER,
        audienceRole,
      });
      await conn.commit();
      return { updatedCount: count };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async markReadForGuestBooking(bookingId, notificationId) {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const updated = await this.notificationRepository.markRead(conn, notificationId, {
        bookingId,
        recipientType: RECIPIENT_TYPES.GUEST_BOOKING,
      });
      if (!updated) {
        throw new AppError('Notification not found', {
          statusCode: HTTP_STATUS.NOT_FOUND,
          errorCode: ERROR_CODES.NOTIFICATION_NOT_FOUND,
        });
      }
      await conn.commit();
      return { notificationId, read: true };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async getBookingNotifications(bookingNumber, authUser, guestAccessToken, query) {
    const normalized = this.bookingService.validateBookingNumber(bookingNumber);
    const booking = await this.bookingRepository.findByBookingNumber(normalized);
    if (!booking) {
      throw new AppError('Booking not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.BOOKING_NOT_FOUND,
      });
    }

    if (
      authUser?.role === ROLES.CUSTOMER
      && booking.customer_user_id
      && booking.customer_user_id === authUser.id
    ) {
      return this.listForCustomerOwnedBooking(booking.id, authUser.id, query);
    }

    const conn = await this.pool.getConnection();
    try {
      await this.bookingService.assertCustomerOrGuestAccess(
        conn,
        booking,
        authUser,
        guestAccessToken,
      );
    } finally {
      conn.release();
    }

    return this.listForGuestBooking(booking.id, query);
  }
}

module.exports = NotificationService;
