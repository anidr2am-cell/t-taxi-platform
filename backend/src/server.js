/**
 * server.js — Application entry point
 *
 * 역할:
 * 1. 환경 변수 로드 (dotenv)
 * 2. Express app 생성 (app.js)
 * 3. HTTP 서버 + Socket.IO 부트
 * 4. Graceful shutdown (SIGTERM / SIGINT)
 *
 * 실행: npm run dev | npm start
 */
require('dotenv').config();

const http = require('http');
const { Server } = require('socket.io');
const app = require('./app');
const config = require('./config');
const logger = require('./utils/logger');
const { initSocket } = require('./socket');
const { registerSettlementHandlers } = require('./events/handlers/settlement.handler');
const container = require('./helpers/container');

registerSettlementHandlers();

const PORT = config.server.port;
const feed = require('./services/dispatchSupply.service').install(
  app, require('./config/env').dispatchSupply, logger);

const httpServer = http.createServer(app);

const io = new Server(httpServer, {
  path: config.socket.path,
  cors: {
    origin: config.cors.options.origin,
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

initSocket(io);

httpServer.listen(PORT, () => {
  logger.info(`T-Ride API listening on http://localhost:${PORT}`);
  logger.info(`Environment: ${config.server.nodeEnv}`);
if (config.swagger.enabled) {
    logger.info(`Swagger UI: http://localhost:${PORT}${config.swagger.route}`);
  }
  logger.info(`API base: http://localhost:${PORT}/api/${config.server.apiVersion}`);

  container.get('outboxProcessor').recoverOnStartup().catch((err) => {
    logger.warn('Outbox startup recovery failed', { error: err.message });
  });

  container.get('notificationService').recoverPendingDeliveries().then((processed) => {
    if (processed > 0) {
      logger.info('Notification startup recovery processed pending deliveries', { processed });
    }
  }).catch((err) => {
    logger.warn('Notification startup recovery failed', { error: err.message });
  });

  const processor = container.get('outboxProcessor');
  cancellationTimer = setInterval(() => processor.recoverCancellations(), 30000);
  cancellationTimer.unref();
  container.get('flightSyncSchedulerService').start();
  container.get('urgentNegotiationSchedulerService').start();
  container.get('bookingIdempotencyCleanupSchedulerService').start();
});

let cancellationTimer;
function shutdown(signal) {
  clearInterval(cancellationTimer);
  logger.info(`${signal} received — shutting down gracefully`);
  try {
    container.get('flightSyncSchedulerService').stop();
  } catch (err) {
    logger.warn('Flight sync worker stop failed', { error: err.message });
  }
  try {
    container.get('urgentNegotiationSchedulerService').stop();
  } catch (err) {
    logger.warn('Urgent negotiation timeout worker stop failed', { error: err.message });
  }
  try {
    container.get('bookingIdempotencyCleanupSchedulerService').stop();
  } catch (err) {
    logger.warn('Booking idempotency cleanup worker stop failed', { error: err.message });
  }
  httpServer.close(async () => {
    try { await feed?.close(); } catch { logger.warn('Dispatch writer close failed'); }
    logger.info('HTTP server closed');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Rejection', { reason });
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception', { err });
  shutdown('uncaughtException');
});

module.exports = { httpServer, io };
