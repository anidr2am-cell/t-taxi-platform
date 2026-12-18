const {atDispatch}=require('../services/dispatchObservation');
const asyncHandler = require("../utils/asyncHandler");
const { success, paginate } = require("../utils/apiResponse");
const container = require("../helpers/container");

const getAdminDispatchService = () => container.get("adminDispatchService");
const getAdminQrReissueService = () => container.get("adminQrReissueService");
const getAdminBookingNoteService = () =>
  container.get("adminBookingNoteService");
const getBookingService = () => container.get("bookingService");
const getDriverSuspensionService = () =>
  container.get("driverSuspensionService");

const listBookings = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().listBookings(
    req.query,
    req.user,
  );
  return paginate(res, {
    page: data.page,
    pageSize: data.pageSize,
    total: data.total,
    items: data.items,
    view: data.view,
  });
});

const getBookingsSummary = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().getBookingsSummary(req.user);
  return success(res, data);
});

const getBookingDetail = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().getBookingDetail(
    req.params.bookingNumber,
    req.user,
  );
  return success(res, data);
});

const getDriverDetail = asyncHandler(async (req, res) =>
  success(res, await getAdminDispatchService().getDriverDetail(Number(req.params.id))),
);
const getCustomerBriefPhotos = asyncHandler(async (req, res) =>
  success(res, await getAdminDispatchService().getCustomerBriefPhotos(req.params.bookingNumber)),
);
const getCustomerBriefPhoto = asyncHandler(async (req, res) => {
  const file = await getAdminDispatchService().getCustomerBriefPhotos(req.params.bookingNumber, Number(req.params.fileId));
  const { resolveUploadAbsolutePath } = require('../utils/uploadPath.util');
  return res.sendFile(resolveUploadAbsolutePath(file.file_path), { headers: {
    'Content-Type': file.mime_type, 'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  }});
});

const listDrivers = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().listDrivers(req.query);
  return success(res, data);
});

const archiveDrivers = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().archiveDrivers(
    req.body,
    req.user,
  );
  return success(res, data, "Drivers archived");
});

const restoreDriver = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().restoreDriver(
    req.params.id,
    req.user,
  );
  return success(res, data, "Driver restored");
});

const getDriverDeletionPreview = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().getDriverDeletionPreview(
    req.params.id,
  );
  return success(res, data);
});

const getDriverSuspensionPreview = asyncHandler(async (req, res) =>
  success(res, await getDriverSuspensionService().preview(req.params.id)),
);
const suspendDriver = asyncHandler(async (req, res) =>
  success(
    res,
    await getDriverSuspensionService().suspend(
      req.params.id,
      req.body.reason,
      req.user,
    ),
  ),
);
const unsuspendDriver = asyncHandler(async (req, res) =>
  success(
    res,
    await getDriverSuspensionService().unsuspend(
      req.params.id,
      req.body.reason,
      req.user,
    ),
  ),
);
const getDriverSuspensionHistory = asyncHandler(async (req, res) =>
  success(res, await getDriverSuspensionService().history(req.params.id)),
);

const assignDriver = asyncHandler(async (req, res) => {
  const data = await atDispatch(req, res, () => getAdminDispatchService().assignDriver(
    req.params.bookingNumber,
    req.body,
    req.user,
  ));
  return success(res, data, "Driver assigned");
});

const reassignDriver = asyncHandler(async (req, res) => {
  const data = await atDispatch(req, res, () => getAdminDispatchService().reassignDriver(
    req.params.bookingNumber,
    req.body,
    req.user,
  ));
  return success(res, data, "Driver reassigned");
});

const unassignDriver = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().unassignDriver(
    req.params.bookingNumber,
    req.body,
    req.user,
  );
  return success(res, data, "Driver unassigned");
});

const completeActiveTrip = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().completeActiveTrip(
    req.params.bookingNumber,
    req.user,
  );
  return success(res, data, "Trip completed");
});

const getDriverCandidates = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().getDriverCandidates(
    req.params.bookingNumber,
  );
  return success(res, data, "OK");
});

const autoAssignDriver = asyncHandler(async (req, res) => {
  const data = await atDispatch(req, res, () => getAdminDispatchService().autoAssignDriver(
    req.params.bookingNumber,
    req.body,
    req.user,
  ));
  return success(res, data, "Driver assigned");
});

const reissueQr = asyncHandler(async (req, res) => {
  const data = await getAdminQrReissueService().reissueQr(
    req.params.bookingNumber,
    req.body.type,
    req.user,
  );
  return success(res, data, "QR token reissued");
});

const listBookingNotes = asyncHandler(async (req, res) => {
  const data = await getAdminBookingNoteService().list(
    req.params.bookingNumber,
    req.query,
    req.user,
  );
  return paginate(res, data);
});

const createBookingNote = asyncHandler(async (req, res) => {
  const data = await getAdminBookingNoteService().create(
    req.params.bookingNumber,
    req.body,
    req.user,
  );
  return success(res, data, "Internal note added", 201);
});

const archiveBookings = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().archiveBookings(
    req.body,
    req.user,
  );
  return success(res, data, "Bookings archived");
});

const restoreBookings = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().restoreBookings(
    req.body,
    req.user,
  );
  return success(res, data, "Bookings restored");
});

const processBookingNoShow = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().processNoShow(
    req.params.bookingNumber,
    req.body,
    req.user,
  );
  return success(res, data, "Booking marked as no-show");
});

const createManualBooking = asyncHandler(async (req, res) => {
  const data = await getBookingService().createAdminManualBooking(
    req.body,
    req.user,
  );
  return success(res, data, "Admin manual booking created", 201);
});

const updateManualBooking = asyncHandler(async (req, res) => {
  const data = await getBookingService().updateAdminManualBooking(
    req.params.bookingNumber,
    req.body,
    req.user,
  );
  return success(res, data, "Admin manual booking updated");
});

const cancelManualBooking = asyncHandler(async (req, res) => {
  const data = await getAdminDispatchService().cancelManualBooking(
    req.params.bookingNumber,
    req.body,
    req.user,
  );
  return success(res, data, "Admin manual booking cancelled");
});

module.exports = {
  getDriverDetail, getCustomerBriefPhotos, getCustomerBriefPhoto,
  listBookings,
  getBookingsSummary,
  getBookingDetail,
  listDrivers,
  archiveDrivers,
  restoreDriver,
  getDriverDeletionPreview,
  getDriverSuspensionPreview,
  suspendDriver,
  unsuspendDriver,
  getDriverSuspensionHistory,
  assignDriver,
  reassignDriver,
  unassignDriver,
  completeActiveTrip,
  getDriverCandidates,
  autoAssignDriver,
  reissueQr,
  listBookingNotes,
  createBookingNote,
  archiveBookings,
  restoreBookings,
  processBookingNoShow,
  createManualBooking,
  updateManualBooking,
  cancelManualBooking,
  cancelBooking: asyncHandler(async (req, res) => {
    const data = await getAdminDispatchService().cancelManualBooking(
      req.params.bookingNumber, req.body, req.user, req.body.source,
    );
    return success(res, data, "Booking cancelled");
  }),
};
