const { createHash } = require('node:crypto');
const Parent = require('./adminReceiptEmail.service');
const { invoiceKey } = require('../policies/notificationEmail.policy');
const { copy, escapeHtml, bangkokDateTime, normalizeLocale } = require('../templates/customerEmail');
const { receiptDocument } = require('../templates/customerReceipt');
const { withReceiptPdf, PDF_TEMPLATE_VERSION } = require('../templates/customerReceiptPdf');

function metadata(row) {
  return typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata || {};
}

class AdminInvoiceEmailService extends Parent {
  async reviewUrl() { return ''; }

  approval(row) {
    const key = invoiceKey(row.status);
    const sourceDeliveryId = metadata(row)[key]?.deliveryId;
    return { key: sourceDeliveryId ? key + ':resend:' + sourceDeliveryId : key, sourceDeliveryId, invoiceKey: key, event: 'ADMIN_INVOICE_APPROVED', type: 'ADMIN_INVOICE',
      activity: 'INVOICE_EMAIL_APPROVED', description: 'Administrator approved a transfer invoice email' };
  }

  eligibility(row,history) {
    const key = invoiceKey(row.status);
    if (!key || row.currency !== 'THB' || !String(row.total_amount ?? '').trim()
        || !Number.isFinite(Number(row.total_amount)) || Number(row.total_amount) < 0
        || ['REFUNDED','PARTIALLY_REFUNDED'].includes(row.payment_status)) return 'INVOICE_UNAVAILABLE';
    const record = metadata(row)[key];
    if (!record) return null;
    const last = history.find(h => String(h.id) === String(record.deliveryId));
    return last && this.isAccepted(last) ? null : 'RECEIPT_EMAIL_EXISTING_ATTEMPT';
  }

  async context(number, conn = null, lock = false) {
    const row = await this.repo.booking(conn,number,lock);
    if (!row) {
      const AppError = require('../utils/AppError');
      throw new AppError('BOOKING_NOT_FOUND',{statusCode:404,errorCode:'BOOKING_NOT_FOUND'});
    }
    const history = await this.repo.invoiceHistory(conn,row.id);
    return {row,history};
  }

  state(row,history) {
    const reason = this.eligibility(row,history);
    const record = metadata(row)[invoiceKey(row.status)];
    const latest = history.find(h => String(h.id) === String(record?.deliveryId));
    return { lastSentAt: history.find(h => this.isAccepted(h))?.delivered_at ?? null, sentCount: history.filter(h => this.isAccepted(h)).length, resend: Boolean(record && !reason),
      eligible: !reason, reason, email: row.customer_email || '',
      locale: normalizeLocale(metadata(row).locale) || 'en',
      configured: Boolean(this.notificationService.adapters.EMAIL?.isConfigured()),
      delivery: latest ? {status:latest.delivery_status} : null };
  }

  async document(row,{email,locale}) {
    const model = {
      type:'ADMIN_INVOICE', booking_number:row.booking_number, booking_metadata:row.metadata,
      booking_status:row.status, booking_total_amount:row.total_amount, booking_currency:row.currency,
      booking_payment_status:row.payment_status, booking_payment_method:row.payment_method,
      booking_vehicle_type:row.vehicle_type_code, origin_address:row.origin_address,
      destination_address:row.destination_address,
    };
    const render = issuedAt => receiptDocument(model,{locale,labels:copy[locale],issuedAt,
      pickupAt:bangkokDateTime(row.scheduled_pickup_at),escapeHtml,formatDateTime:bangkokDateTime});
    const doc = render(bangkokDateTime(this.now().toISOString()));
    const previewHash = createHash('sha256').update(JSON.stringify({email,locale,model:{
      sourceDeliveryId:this.approval(row).sourceDeliveryId ?? null,status:row.status,payment:row.payment_status,lines:render(null).lines,
    },PDF_TEMPLATE_VERSION})).digest('hex');
    const {kind,title,rows,note,statusNote} = doc;
    return withReceiptPdf({email,previewHash,subject:doc.subject,text:doc.lines.join('\n'),html:doc.html,
      receiptPdfModel:{locale,kind,title,rows,note,statusNote,bookingNumber:row.booking_number}});
  }
}
module.exports = AdminInvoiceEmailService;
