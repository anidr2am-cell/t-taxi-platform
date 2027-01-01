const DELIVERY_STATUS = require('../constants/notificationDeliveryStatus');
const NOTIFICATION_CHANNELS = require('../constants/notificationChannels');
const config = require('../config/env');
const fs = require('node:fs');
const {withReceiptPdf,withoutPdfModel}=require('../templates/customerReceiptPdf');
const { isCustomerEmail, renderCustomerEmail } = require('../templates/customerEmail');
const { emailPolicyError, isTripEndEmail } = require('../policies/notificationEmail.policy');
const { smtpFailureEvidence } = require('../policies/emailAttempt.policy');
const { encrypt, decrypt } = require('../utils/tokenEncryption.util');

const logger = require('../utils/logger');
const { setTimeout: delay } = require('node:timers/promises');

async function sendCancellation(transport, message, wait = delay) {
  // Retry only explicit temporary rejection or failure before SMTP.
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await transport.sendMail(message);
    } catch (err) {
      const evidence = smtpFailureEvidence(err);
      if (attempt >= 3 || evidence.outcome !== 'NOT_ACCEPTED'
          || evidence.smtpResponseCode >= 500) throw err;
      logger.warn('Cancellation SMTP temporary rejection', { attempt });
      await wait(attempt * 1000);
    }
  }
}

const CONFIG_MISSING = 'CONFIG_MISSING';
const INVALID_RECIPIENT = 'PERMANENT_INVALID_RECIPIENT';
const FCM_TOKEN_MISSING = 'CONFIG_MISSING_FCM_TOKEN';
const FCM_INVALID_TOKEN = 'PERMANENT_FCM_INVALID_TOKEN';

class InAppNotificationAdapter {
  async send(_notification, _recipient) {
    return { status: DELIVERY_STATUS.DELIVERED };
  }
}

class EmailNotificationAdapter {
  constructor(options = {}) {
    this.smtp = options.smtp ?? config.smtp;
    this.transportFactory = options.transportFactory;
    this.transport = options.transport ?? null;
    this.customerWebOrigin = options.customerWebOrigin || config.server.publicApiUrl || 'https://trider.taxi';
    this.googleReviewUrlProvider = options.googleReviewUrlProvider || (async () => {
      const SettingsRepository = require('../repositories/settings.repository');
      const row = await new SettingsRepository().findByGroupAndKey('operations', 'googleReviewUrl');
      return row?.value || '';
    });
  }

  isConfigured() {
    const smtp = this.smtp;
    return Boolean(smtp.host && (smtp.fromEmail || smtp.from));
  }

  normalizeFrom() {
    const from = this.smtp.fromEmail || this.smtp.from;
    if (!from) return null;
    return this.smtp.fromName ? `"${this.smtp.fromName}" <${from}>` : from;
  }

  approvedEmail(notification) {
    if(notification.payload?.adminReceipt!==true && notification.payload?.adminBookingConfirmation!==true)return null;
    if(typeof notification.payload.approvedEmail!=='string')throw new Error('Approved email is missing');
    return JSON.parse(decrypt(notification.payload.approvedEmail));
  }

  excludesOrderEmail(notification) {
    if (!notification.booking_id || notification.payload?.adminReceipt === true ||
        notification.payload?.adminBookingConfirmation === true) return false;
    const email = this.getRecipientEmail(notification);
    return Boolean(email && this.smtp.orderEmailExclusions?.includes(email.toLowerCase()));
  }

  getRecipientEmail(notification) {
    const email = this.approvedEmail(notification)?.to || notification.recipient_email;
    if (!email || typeof email !== 'string') return null;
    const normalized = email.trim();
    if (notification.type === 'BOOKING_CANCELLED' && /[,;<>:"\\\r\n]/.test(normalized)) return null;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ? normalized : null;
  }

  buildMessage(notification) {
    if (isCustomerEmail(notification)) {
      return renderCustomerEmail(notification, {
        origin: this.customerWebOrigin, googleReviewUrl: notification.google_review_url || '',
      });
    }
    const bookingNumber = notification.booking_number
      || notification.payload?.bookingNumber
      || 'your booking';
    const locale = String(notification.recipient_locale || notification.payload?.locale || '').toLowerCase();
    const isKorean = locale.startsWith('ko');
    const pickup = notification.scheduled_pickup_at
      ? `${isKorean ? '픽업' : 'Pickup'}: ${notification.scheduled_pickup_at}`
      : null;
    const route = [notification.origin_address, notification.destination_address]
      .filter(Boolean)
      .join(' to ');
    const status = notification.booking_status
      ? `${isKorean ? '현재 상태' : 'Current status'}: ${notification.booking_status}`
      : null;
    const lines = [
      notification.body,
      '',
      `${isKorean ? '예약번호' : 'Booking'}: ${bookingNumber}`,
      pickup,
      route ? `${isKorean ? '경로' : 'Route'}: ${route}` : null,
      status,
      '',
      isKorean
        ? 'T-Ride에서 예약번호와 전화번호로 예약 상태를 확인할 수 있습니다.'
        : 'You can check your booking status in T-Ride with your booking number and phone number.',
    ].filter((line) => line != null);

    return {
      subject: notification.title,
      text: lines.join('\n'),
    };
  }

  async createTransport() {
    if (this.transport) return this.transport;
    if (this.transportFactory) {
      this.transport = this.transportFactory({
        host: this.smtp.host,
        port: this.smtp.port,
        secure: Boolean(this.smtp.secure),
        auth: this.smtp.user ? {
          user: this.smtp.user,
          pass: this.smtp.password,
        } : undefined,
      });
      return this.transport;
    }

    // Loaded lazily so tests and unconfigured local development do not need SMTP setup.
    // eslint-disable-next-line global-require
    const nodemailer = require('nodemailer');
    this.transport = nodemailer.createTransport({
      host: this.smtp.host,
      port: this.smtp.port,
      secure: Boolean(this.smtp.secure),
      auth: this.smtp.user ? {
        user: this.smtp.user,
        pass: this.smtp.password,
      } : undefined,
    });
    return this.transport;
  }

  isPermanentSmtpError(err) {
    const code = String(err?.code || err?.responseCode || '');
    const message = String(err?.message || '').toLowerCase();
    return code === '550'
      || code === '553'
      || message.includes('invalid recipient')
      || message.includes('recipient address rejected');
  }

  async send(notification, recipient = {}) {
    if (this.excludesOrderEmail(notification)) {
      return { status: DELIVERY_STATUS.SKIPPED, error: 'EMAIL_POLICY_RECIPIENT_EXCLUDED' };
    }
    const policyError = emailPolicyError(notification);
    if (policyError) return { status: DELIVERY_STATUS.SKIPPED, error: policyError };
    if (!this.isConfigured()) {
      return { status: DELIVERY_STATUS.SKIPPED, error: CONFIG_MISSING };
    }

    const to = this.getRecipientEmail(notification);
    const tripEnd = isTripEndEmail(notification) && isCustomerEmail(notification)
      && !notification.payload?.adminReceipt;
    if (!to && (notification.type === 'BOOKING_CANCELLED' || tripEnd)
        && !(notification.recipient_email ?? '').toString().trim()) {
      return { status: DELIVERY_STATUS.SKIPPED, error: 'PERMANENT_MISSING_ADDRESS', permanent: true };
    }
    if (!to) {
      return { status: DELIVERY_STATUS.FAILED, error: INVALID_RECIPIENT, permanent: true };
    }

    try {
      const approved=this.approvedEmail(notification);
      let emailNotification = notification;
      if (!approved && isCustomerEmail(notification) && (isTripEndEmail(notification) || notification.type==='REVIEW_REQUESTED')) {
        let googleUrl = '';
        try { googleUrl = await this.googleReviewUrlProvider(); } catch (_) {
          // A missing/unavailable optional setting must not change email delivery/retry behavior.
        }
        emailNotification = { ...notification, google_review_url: googleUrl };
      }
      const restored = recipient.emailAttempt?.envelope ? JSON.parse(decrypt(recipient.emailAttempt.envelope)) : null;
      if (restored && restored.to !== to) throw Object.assign(new Error('Recipient changed'), { code: 'EMAIL_RECIPIENT_CHANGED' });
      const built=await (approved||restored ? withoutPdfModel(this.buildMessage(emailNotification)) : withReceiptPdf(this.buildMessage(emailNotification)));
      const message = {
        from: this.normalizeFrom(),
        to,
        ...built,
        ...(approved || {}),
        ...(restored || {}),
        ...(recipient.emailAttempt ? { messageId: recipient.emailAttempt.messageId,
          headers: { 'X-TRider-Email-Trace': recipient.emailAttempt.traceId } } : {}),
      };
      if (recipient.saveEmailEnvelope) await recipient.saveEmailEnvelope(encrypt(JSON.stringify(message)));
      const transport = await this.createTransport();
      const info = notification.type === 'BOOKING_CANCELLED'
        ? await sendCancellation(transport, message) : await transport.sendMail(message);
      return { status: DELIVERY_STATUS.DELIVERED,
        ...(recipient.emailAttempt ? { emailTrace: { outcome: 'ACCEPTED',
          providerMessageId: String(info?.response || '').match(/queued as\s+<?([A-Za-z0-9_.@+-]+)>?/i)?.[1] || null } } : {}) };
    } catch (err) {
      if (recipient.emailAttempt) {
        const evidence = smtpFailureEvidence(err);
        return { status: DELIVERY_STATUS.FAILED, permanent: true, emailTrace: evidence,
          error: `${evidence.outcome === 'NOT_ACCEPTED' ? 'PERMANENT_EMAIL_NOT_ACCEPTED' : 'PERMANENT_EMAIL_SEND_UNCERTAIN'}:${evidence.errorCode}` };
      }
      if (this.isPermanentSmtpError(err)) {
        return { status: DELIVERY_STATUS.FAILED, error: INVALID_RECIPIENT, permanent: true };
      }
      if (notification.type === 'BOOKING_CANCELLED') {
        return { status: DELIVERY_STATUS.FAILED, permanent: true,
          error: smtpFailureEvidence(err).outcome === 'NOT_ACCEPTED'
            ? 'PERMANENT_CANCEL_SMTP_REJECTED' : 'PERMANENT_CANCEL_SEND_UNCERTAIN' };
      }
      throw err;
    }
  }
}

class FcmNotificationAdapter {
  constructor(options = {}) {
    this.firebase = options.firebase ?? config.firebase;
    this.admin = options.admin ?? null;
    this.app = null;
  }

  isConfigured() {
    const fb = this.firebase;
    return Boolean(
      fb.serviceAccountPath
      || (fb.projectId && fb.clientEmail && fb.privateKey),
    );
  }

  buildMessage(notification) {
    return {
      notification: {
        title: notification.title,
        body: notification.body,
      },
      data: {
        notificationId: String(notification.id),
        // Older foreground APKs hardcode Gate 7 for the legacy event.
        notificationType: notification.type==='CUSTOMER_GATE_ARRIVED' && notification.payload?.gate==='3' ? 'CUSTOMER_SIGN_ARRIVED' : notification.type,
        bookingNumber: String(notification.booking_number || notification.payload?.bookingNumber || ''),
      },
      android: {
        priority: 'high',
      },
    };
  }

  getToken(notification) {
    const token = notification.fcm_token ?? notification.fcmToken;
    return typeof token === 'string' && token.trim()
      ? token.trim()
      : null;
  }

  isInvalidTokenError(err) {
    const code = String(err?.code || err?.errorInfo?.code || '');
    const message = String(err?.message || '').toLowerCase();
    return code === 'messaging/registration-token-not-registered'
      || code === 'messaging/invalid-registration-token'
      || code === 'messaging/invalid-argument'
      || message.includes('registration token is not a valid')
      || message.includes('requested entity was not found');
  }

  async getAdmin() {
    if (this.admin) return this.admin;
    // eslint-disable-next-line global-require
    const { cert, getApps, initializeApp } = require('firebase-admin/app');
    const { getMessaging } = require('firebase-admin/messaging');
    this.admin = { cert, getApps, initializeApp, getMessaging };
    return this.admin;
  }

  buildFirebaseCredential(admin) {
    if (this.firebase.serviceAccountPath) {
      const raw = fs.readFileSync(this.firebase.serviceAccountPath, 'utf8');
      return admin.cert(JSON.parse(raw));
    }
    if (this.firebase.clientEmail && this.firebase.privateKey) {
      return admin.cert({
        projectId: this.firebase.projectId,
        clientEmail: this.firebase.clientEmail,
        privateKey: this.firebase.privateKey.replace(/\\n/g, '\n'),
      });
    }
    return null;
  }

  async send(notification, _recipient) {
    if (!this.isConfigured()) {
      return { status: DELIVERY_STATUS.SKIPPED, error: CONFIG_MISSING };
    }

    const token = this.getToken(notification);
    if (!token) {
      return { status: DELIVERY_STATUS.SKIPPED, error: FCM_TOKEN_MISSING };
    }

    const admin = await this.getAdmin();
    if (!admin.getApps().length) {
      const credential = this.buildFirebaseCredential(admin);
      if (!credential) {
        return { status: DELIVERY_STATUS.SKIPPED, error: CONFIG_MISSING };
      }
      admin.initializeApp({ credential });
    }

    try {
      await admin.getMessaging().send({
        token,
        ...this.buildMessage(notification),
      });
      return { status: DELIVERY_STATUS.DELIVERED };
    } catch (err) {
      if (this.isInvalidTokenError(err)) {
        return { status: DELIVERY_STATUS.FAILED, error: FCM_INVALID_TOKEN, permanent: true };
      }
      throw err;
    }
  }
}

function createDeliveryAdapters() {
  return {
    [NOTIFICATION_CHANNELS.IN_APP]: new InAppNotificationAdapter(),
    [NOTIFICATION_CHANNELS.EMAIL]: new EmailNotificationAdapter(),
    [NOTIFICATION_CHANNELS.FCM]: new FcmNotificationAdapter(),
  };
}

module.exports = {
  sendCancellation,
  InAppNotificationAdapter,
  EmailNotificationAdapter,
  FcmNotificationAdapter,
  createDeliveryAdapters,
  FCM_INVALID_TOKEN,
};
