const express = require("express");
const adminController = require("../controllers/admin.controller");
const driverLocationController = require("../controllers/driverLocation.controller");
const validate = require("../middlewares/validate.middleware");
const { authMiddleware } = require("../middlewares/auth.middleware");
const roleMiddleware = require("../middlewares/role.middleware");
const ROLES = require("../constants/roles");
const {
  adminBookingListQuerySchema,
  bookingNumberParamsSchema,
  assignDriverSchema,
  reassignDriverSchema,
  unassignDriverSchema,
  autoAssignDriverSchema,
  qrReissueSchema,
  adminBookingNotesQuerySchema,
  createAdminBookingNoteSchema,
  processBookingNoShowSchema,
  archiveBookingsSchema,
  archiveDriversSchema,
  driverIdParamsSchema,
  adminManualBookingCreateSchema,
  adminManualBookingUpdateSchema,
  adminManualBookingCancelSchema,
  adminCancelSchema,
  adminListDriversQuerySchema,
  driverSuspensionReasonSchema,
} = require("../validators/admin.validator");
const {
  adminDriverLocationQuerySchema,
} = require("../validators/driverLocation.validator");

const router = express.Router();
const adminOnly = [
  authMiddleware,
  roleMiddleware([ROLES.ADMIN, ROLES.SUPER_ADMIN]),
];

const Joi = require('joi');
const { LOCALES, MANUAL_REVIEW_LOCALES, CHANNELS } = require('../utils/reviewRequest.util');
const { success } = require('../utils/apiResponse');
const asyncHandler = require('../utils/asyncHandler');
const container = require('../helpers/container');
const departureBody = Joi.object({flightDate:Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required()});
router.post('/bookings/:bookingNumber/flight-departure/preview',adminOnly,
 validate({params:bookingNumberParamsSchema,body:departureBody}),
 asyncHandler(async(req,res)=>success(res,await container.get('adminFlightDepartureService').preview(req.params.bookingNumber,req.body))));
router.post('/bookings/:bookingNumber/flight-departure/confirm',adminOnly,
 validate({params:bookingNumberParamsSchema,body:departureBody.keys({scheduledAt:Joi.string().isoDate().required()})}),
 asyncHandler(async(req,res)=>success(res,await container.get('adminFlightDepartureService').confirm(req.params.bookingNumber,req.body,req.user))));
const labels = require('../repositories/adminDriverLabels');
const {pool: directoryPool} = require('../config/database');
const labelText = limit => Joi.string().trim().max(limit).allow('').pattern(/^[^\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]*$/u).required();
router.get('/arrival-alerts',adminOnly,asyncHandler(async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  const [rows]=await directoryPool.query(`SELECT b.booking_number AS number FROM notifications n
    JOIN bookings b ON b.id=n.booking_id AND b.deleted_at IS NULL
    JOIN booking_driver_assignments a ON a.booking_id=b.id AND a.is_active=1 AND a.deleted_at IS NULL
    WHERE n.type='CUSTOMER_GATE_ARRIVED' AND n.read_at IS NULL
    AND n.idempotency_key=CONCAT('gate-arrival:',b.id,':',a.id)
    AND n.created_at <= NOW()-INTERVAL 3 MINUTE
    AND b.status IN ('DRIVER_ASSIGNED','ON_ROUTE','DRIVER_ARRIVED')
    ORDER BY n.created_at`);
  return success(res,{alerts:rows});
}));
router.get('/drivers/directory', adminOnly, asyncHandler(async (req,res) => {
  res.set('Cache-Control','private, no-store');
  return success(res, await labels.directory(directoryPool));
}));
router.patch('/drivers/:id/labels', adminOnly, validate({
  params: driverIdParamsSchema,
  body: Joi.object({adminAlias:labelText(60), messengerName:labelText(80)}).required(),
}), asyncHandler(async (req,res) => {
  const saved = await labels.save(directoryPool,Number(req.params.id),req.body);
  if (!saved) return res.status(404).json({message:'Driver not found'});
  return success(res,{saved:true});
}));
const vehicleMediaParams = Joi.object({
  id: Joi.number().integer().positive().required(),
  vehicleId: Joi.number().integer().positive().required(),
});
const vehicleUpload = require('../services/adminVehicleUpload.service');
router.post('/drivers/:id/vehicles/:vehicleId/media', adminOnly,
  validate({ params: vehicleMediaParams }),
  vehicleUpload.receive,
  asyncHandler(async (req, res) => success(res, await vehicleUpload.save(
    Number(req.params.id), Number(req.params.vehicleId), req.user, req.body || {}, req.files))),
);
router.get('/drivers/:id/vehicles/:vehicleId/media', adminOnly,
  validate({ params: vehicleMediaParams }),
  asyncHandler(async (req, res) => success(res, await require('../services/adminDriverVehicleMedia.service')
    .files(Number(req.params.id), Number(req.params.vehicleId)))),
);
router.get('/drivers/:id/vehicles/:vehicleId/media/:fileId', adminOnly,
  validate({ params: vehicleMediaParams.keys({ fileId: Joi.number().integer().positive().required() }) }),
  asyncHandler(async (req, res) => {
    const file = await require('../services/adminDriverVehicleMedia.service')
      .files(Number(req.params.id), Number(req.params.vehicleId), Number(req.params.fileId));
    return res.sendFile(require('../utils/uploadPath.util').resolveUploadAbsolutePath(file.file_path), {
      headers: { 'Content-Type': file.mime_type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  }),
);
router.patch('/drivers/:id/vehicles/:vehicleId/insurance', adminOnly,
  validate({ params: vehicleMediaParams, body: Joi.object({
    expiresOn: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow(null).required(),
  }) }),
  asyncHandler(async (req, res) => success(res,
    await require('../services/adminDriverVehicleMedia.service').updateInsurance(
      Number(req.params.id), Number(req.params.vehicleId), req.body.expiresOn, req.user))),
);
router.post('/drivers/:id/delete', adminOnly,
  validate({
    params: driverIdParamsSchema,
    body: Joi.object({ reason: Joi.string().trim().min(1).max(500).required() }).unknown(false),
  }),
  asyncHandler(async (req, res) => {
    const { pool } = require('../config/database');
    const { deleteDriver } = require('../services/adminDriverDeletion.service');
    return success(res, await deleteDriver(pool, Number(req.params.id), req.body.reason, req.user));
  }),
);
const receiptEmailInput=Joi.object({email:Joi.string().trim().email({tlds:{allow:false}}).max(254).required(),locale:Joi.string().valid(...LOCALES).required()}).unknown(false);
router.get('/bookings/:bookingNumber/booking-email',adminOnly,validate({params:bookingNumberParamsSchema}),
  asyncHandler(async(req,res)=>success(res,await container.get('adminBookingEmailService').get(req.params.bookingNumber,req.user))));
router.post('/bookings/:bookingNumber/booking-email/preview',adminOnly,validate({params:bookingNumberParamsSchema,body:receiptEmailInput}),
  asyncHandler(async(req,res)=>success(res,await container.get('adminBookingEmailService').preview(req.params.bookingNumber,req.body,req.user))));
router.post('/bookings/:bookingNumber/booking-email/send',adminOnly,validate({params:bookingNumberParamsSchema,body:receiptEmailInput.keys({resend:Joi.boolean().valid(true).optional(),previewHash:Joi.string().hex().length(64).required(),confirmed:Joi.boolean().valid(true).required()})}),
  asyncHandler(async(req,res)=>success(res,await container.get('adminBookingEmailService').send(req.params.bookingNumber,req.body,req.user))));
router.post('/bookings/:bookingNumber/driver-collection',adminOnly,
  validate({params:bookingNumberParamsSchema,body:Joi.object({choice:Joi.string().valid('PAID','CUSTOMER_DIRECT').required(),confirmed:Joi.boolean().valid(true).required(),expectedAmount:Joi.number().min(0).required(),expectedCurrency:Joi.string().valid('THB').required(),expectedStatus:Joi.string().valid('UNPAID','PENDING','PAID').required()}).unknown(false)}),
  asyncHandler(async(req,res)=>success(res,await container.get('adminReceiptEmailService').decideDriverCollection(req.params.bookingNumber,req.body,req.user))));
router.post('/bookings/:bookingNumber/customer-payment/confirm',adminOnly,
  validate({params:bookingNumberParamsSchema,body:Joi.object({confirmed:Joi.boolean().valid(true).required(),reason:Joi.string().trim().min(1).max(500).required(),expectedAmount:Joi.number().min(0).required(),expectedCurrency:Joi.string().valid('THB').required()}).unknown(false)}),
  asyncHandler(async(req,res)=>success(res,await container.get('adminReceiptEmailService').confirmPayment(req.params.bookingNumber,req.body,req.user))));
router.get('/bookings/:bookingNumber/invoice-email',adminOnly,validate({params:bookingNumberParamsSchema}),
  asyncHandler(async(req,res)=>success(res,await container.get('adminInvoiceEmailService').get(req.params.bookingNumber,req.user))));
router.post('/bookings/:bookingNumber/invoice-email/preview',adminOnly,validate({params:bookingNumberParamsSchema,body:receiptEmailInput}),
  asyncHandler(async(req,res)=>success(res,await container.get('adminInvoiceEmailService').preview(req.params.bookingNumber,req.body,req.user))));
router.post('/bookings/:bookingNumber/invoice-email/send',adminOnly,validate({params:bookingNumberParamsSchema,body:receiptEmailInput.keys({resend:Joi.boolean().valid(true).optional(),previewHash:Joi.string().hex().length(64).required(),confirmed:Joi.boolean().valid(true).required()})}),
  asyncHandler(async(req,res)=>success(res,await container.get('adminInvoiceEmailService').send(req.params.bookingNumber,req.body,req.user))));
router.get('/bookings/:bookingNumber/receipt-email',adminOnly,validate({params:bookingNumberParamsSchema}),
  asyncHandler(async(req,res)=>success(res,await container.get('adminReceiptEmailService').get(req.params.bookingNumber,req.user))));
router.post('/bookings/:bookingNumber/receipt-email/preview',adminOnly,validate({params:bookingNumberParamsSchema,body:receiptEmailInput}),
  asyncHandler(async(req,res)=>success(res,await container.get('adminReceiptEmailService').preview(req.params.bookingNumber,req.body,req.user))));
router.post('/bookings/:bookingNumber/receipt-email/send',adminOnly,validate({params:bookingNumberParamsSchema,body:receiptEmailInput.keys({previewHash:Joi.string().hex().length(64).required(),confirmed:Joi.boolean().valid(true).required()})}),
  asyncHandler(async(req,res)=>success(res,await container.get('adminReceiptEmailService').send(req.params.bookingNumber,req.body,req.user))));

router.get('/bookings/:bookingNumber/review-request', adminOnly,
  validate({ params: bookingNumberParamsSchema }),
  asyncHandler(async (req, res) => success(res, await container.get('reviewRequestService').get(req.params.bookingNumber))));
router.post('/bookings/:bookingNumber/review-request', adminOnly,
  validate({ params: bookingNumberParamsSchema, body: Joi.object({
    action: Joi.string().valid('COPY', 'SENT', 'OPT_OUT').required(),
    locale: Joi.string().valid(...MANUAL_REVIEW_LOCALES).when('action', { is: 'OPT_OUT', then: Joi.optional(), otherwise: Joi.required() }),
    channel: Joi.string().valid(...CHANNELS).when('action', { is: 'SENT', then: Joi.required(), otherwise: Joi.forbidden() }),
    confirmResend: Joi.boolean().optional(),
    optedOut: Joi.boolean().when('action', { is: 'OPT_OUT', then: Joi.required(), otherwise: Joi.forbidden() }),
  }).unknown(false) }),
  asyncHandler(async (req, res) => success(res, await container.get('reviewRequestService').update(req.params.bookingNumber, req.body, req.user))));

router.get("/bookings/summary", adminOnly, adminController.getBookingsSummary);

router.post(
  "/bookings/manual",
  adminOnly,
  validate({ body: adminManualBookingCreateSchema }),
  adminController.createManualBooking,
);

router.patch(
  "/bookings/:bookingNumber/manual",
  adminOnly,
  validate({
    params: bookingNumberParamsSchema,
    body: adminManualBookingUpdateSchema,
  }),
  adminController.updateManualBooking,
);

router.post(
  "/bookings/:bookingNumber/cancel",
  adminOnly,
  validate({ params: bookingNumberParamsSchema, body: adminCancelSchema }),
  adminController.cancelBooking,
);

router.post(
  "/bookings/:bookingNumber/manual/cancel",
  adminOnly,
  validate({
    params: bookingNumberParamsSchema,
    body: adminManualBookingCancelSchema,
  }),
  adminController.cancelManualBooking,
);

router.get(
  "/bookings",
  adminOnly,
  validate({ query: adminBookingListQuerySchema }),
  adminController.listBookings,
);

router.get(
  "/bookings/:bookingNumber",
  adminOnly,
  validate({ params: bookingNumberParamsSchema }),
  adminController.getBookingDetail,
);

router.post(
  "/bookings/archive",
  adminOnly,
  validate({ body: archiveBookingsSchema }),
  adminController.archiveBookings,
);

router.post(
  "/bookings/restore",
  adminOnly,
  validate({ body: archiveBookingsSchema }),
  adminController.restoreBookings,
);

router.get(
  "/bookings/:bookingNumber/notes",
  adminOnly,
  validate({
    params: bookingNumberParamsSchema,
    query: adminBookingNotesQuerySchema,
  }),
  adminController.listBookingNotes,
);

router.post(
  "/bookings/:bookingNumber/notes",
  adminOnly,
  validate({
    params: bookingNumberParamsSchema,
    body: createAdminBookingNoteSchema,
  }),
  adminController.createBookingNote,
);

router.post(
  "/bookings/:bookingNumber/no-show",
  adminOnly,
  validate({
    params: bookingNumberParamsSchema,
    body: processBookingNoShowSchema,
  }),
  adminController.processBookingNoShow,
);

router.post(
  "/bookings/:bookingNumber/assign-driver",
  adminOnly,
  validate({ params: bookingNumberParamsSchema, body: assignDriverSchema }),
  adminController.assignDriver,
);

router.post(
  "/bookings/:bookingNumber/reassign-driver",
  adminOnly,
  validate({ params: bookingNumberParamsSchema, body: reassignDriverSchema }),
  adminController.reassignDriver,
);

router.post(
  "/bookings/:bookingNumber/unassign-driver",
  adminOnly,
  validate({ params: bookingNumberParamsSchema, body: unassignDriverSchema }),
  adminController.unassignDriver,
);

router.post(
  "/bookings/:bookingNumber/complete-trip",
  adminOnly,
  validate({ params: bookingNumberParamsSchema }),
  adminController.completeActiveTrip,
);

router.get(
  "/bookings/:bookingNumber/driver-candidates",
  adminOnly,
  validate({ params: bookingNumberParamsSchema }),
  adminController.getDriverCandidates,
);

router.post(
  "/bookings/:bookingNumber/auto-assign",
  adminOnly,
  validate({ params: bookingNumberParamsSchema, body: autoAssignDriverSchema }),
  adminController.autoAssignDriver,
);

router.post(
  "/bookings/:bookingNumber/qr/reissue",
  adminOnly,
  validate({ params: bookingNumberParamsSchema, body: qrReissueSchema }),
  adminController.reissueQr,
);

router.get(
  "/drivers",
  adminOnly,
  validate({ query: adminListDriversQuerySchema }),
  adminController.listDrivers,
);

router.post(
  "/drivers/archive",
  adminOnly,
  validate({ body: archiveDriversSchema }),
  adminController.archiveDrivers,
);

router.post(
  "/drivers/:id/restore",
  adminOnly,
  validate({ params: driverIdParamsSchema }),
  adminController.restoreDriver,
);

router.get(
  "/drivers/:id/deletion-preview",
  adminOnly,
  validate({ params: driverIdParamsSchema }),
  adminController.getDriverDeletionPreview,
);
router.get(
  "/drivers/:id/suspension-preview",
  adminOnly,
  validate({ params: driverIdParamsSchema }),
  adminController.getDriverSuspensionPreview,
);
router.get(
  "/drivers/:id/suspension-history",
  adminOnly,
  validate({ params: driverIdParamsSchema }),
  adminController.getDriverSuspensionHistory,
);
router.post(
  "/drivers/:id/suspend",
  adminOnly,
  validate({
    params: driverIdParamsSchema,
    body: driverSuspensionReasonSchema,
  }),
  adminController.suspendDriver,
);
router.post(
  "/drivers/:id/unsuspend",
  adminOnly,
  validate({
    params: driverIdParamsSchema,
    body: driverSuspensionReasonSchema,
  }),
  adminController.unsuspendDriver,
);

router.get(
  "/drivers/locations",
  adminOnly,
  validate({ query: adminDriverLocationQuerySchema }),
  driverLocationController.listAdminDriverLocations,
);

const bookingContactConnectionController = require("../controllers/bookingContactConnection.controller");

router.post(
  "/bookings/:bookingNumber/contact/verify",
  adminOnly,
  validate({ params: bookingNumberParamsSchema }),
  bookingContactConnectionController.adminVerifyContact,
);

router.post(
  "/bookings/:bookingNumber/contact/dispatch-retry",
  adminOnly,
  validate({ params: bookingNumberParamsSchema }),
  bookingContactConnectionController.adminRetryContactDispatch,
);

router.get('/drivers/:id', adminOnly, validate({ params: driverIdParamsSchema }), adminController.getDriverDetail);
router.get('/bookings/:bookingNumber/customer-brief/photos', adminOnly,
  validate({ params: bookingNumberParamsSchema }), adminController.getCustomerBriefPhotos);
router.get('/bookings/:bookingNumber/customer-brief/photos/:fileId', adminOnly,
  (req, res, next) => {
    if (!/^TX\d{12}$/.test(req.params.bookingNumber) || !/^[1-9]\d*$/.test(req.params.fileId))
      return res.status(400).json({ success: false, message: 'Invalid photo request' });
    next();
  }, adminController.getCustomerBriefPhoto);
module.exports = router;
