const fs = require('node:fs/promises');
const path = require('node:path');
const { pool } = require('../config/database');
const { uploadDir, upload } = require('../config/multer');
const AppError = require('../utils/AppError');
const FileRepository = require('../repositories/file.repository');
const { files } = require('./adminDriverVehicleMedia.service');
const { validInsuranceDate, driverInsurance } = require('../utils/driverInsurance.util');

const photo = 'DRIVER_VEHICLE_PHOTO';
const certificate = 'DRIVER_INSURANCE_CERTIFICATE';
const parse = upload.fields([
  { name: 'vehiclePhotos', maxCount: 6 },
  { name: 'insuranceCertificate', maxCount: 1 },
]);
function receive(req, res, next) {
  parse(req, res, err => next(err ? new AppError('Invalid vehicle upload', {
    statusCode: err.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
  }) : undefined));
}

async function detect(file, allowPdf) {
  const handle = await fs.open(file.path, 'r');
  const h = Buffer.alloc(16);
  try { await handle.read(h); } finally { await handle.close(); }
  const ext = path.extname(file.filename).toLowerCase();
  if (['.jpg', '.jpeg'].includes(ext) && h.readUIntBE(0, 3) === 0xffd8ff) return 'image/jpeg';
  if (ext === '.png' && h.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (ext === '.webp' && h.toString('ascii', 0, 4) === 'RIFF' && h.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (allowPdf && ext === '.pdf' && h.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf';
  throw new AppError('Invalid vehicle file format');
}

async function save(driverId, vehicleId, actor, body, parts = {}, db = pool) {
  const photos = parts.vehiclePhotos || [];
  const certs = parts.insuranceCertificate || [];
  const incoming = [...photos, ...certs];
  let conn;
  let committing = false;
  try {
    const date = body.expiresOn;
    if (!incoming.length || (certs.length ? !validInsuranceDate(date) : date !== undefined)) {
      throw new AppError('Select files and confirm the insurance expiry');
    }
    if (incoming.reduce((n, f) => n + f.size, 0) > 42 * 1024 * 1024) {
      throw new AppError('Upload exceeds 42 MB', { statusCode: 413 });
    }
    const mime = new Map();
    for (const file of incoming) mime.set(file, await detect(file, certs.includes(file)));
    conn = await db.getConnection();
    await conn.beginTransaction();
    const [[vehicle]] = await conn.query(`
      SELECT v.plate_number, DATE_FORMAT(v.insurance_expires_on, '%Y-%m-%d') AS expiry
      FROM driver_vehicles v JOIN drivers d ON d.id=v.driver_id AND d.deleted_at IS NULL
      WHERE v.driver_id=? AND v.id=? AND v.deleted_at IS NULL FOR UPDATE`, [driverId, vehicleId]);
    if (!vehicle) throw new AppError('Vehicle not found', { statusCode: 404 });
    const current = await files(driverId, vehicleId, null, conn);
    const before = current.map(f => f.fileId);
    if (body.plate !== vehicle.plate_number || body.version !== before.join(',') ||
        (certs.length && body.previousExpiry !== (vehicle.expiry || ''))) {
      throw new AppError('Vehicle changed. Reload before saving.', { statusCode: 409 });
    }
    // Keep only readable photos from this exact vehicle when appending.
    const kept = photos.length && body.mode === 'append'
      ? current.filter(f => f.category === photo && f.available).map(f => f.fileId) : [];
    if (photos.length && (!['append', 'replace'].includes(body.mode) || kept.length + photos.length > 6)) {
      throw new AppError('Select up to six vehicle photos');
    }
    const added = [];
    for (const [category, batch] of [[photo, photos], [certificate, certs]]) {
      if (!batch.length) continue;
      // Replace current links only. Original application evidence and files stay intact.
      await conn.query('DELETE FROM driver_vehicle_files WHERE driver_vehicle_id=? AND category=?', [vehicleId, category]);
      const ids = category === photo ? [...kept] : [];
      for (const file of batch) {
        const id = await new FileRepository().insert(conn, {
          entityType: 'driver_vehicle', entityId: vehicleId,
          filePath: path.relative(uploadDir, file.path).split(path.sep).join('/'),
          mimeType: mime.get(file), fileSize: file.size, originalFilename: file.filename,
          uploadedByUserId: actor.id, createdBy: actor.id, updatedBy: actor.id,
        });
        added.push(id);
        ids.push(id);
      }
      for (const [index, id] of ids.entries()) {
        await conn.query('INSERT INTO driver_vehicle_files (driver_vehicle_id,file_id,category,sort_order) VALUES (?,?,?,?)',
          [vehicleId, id, category, index + 1]);
      }
    }
    if (certs.length) await conn.query('UPDATE driver_vehicles SET insurance_expires_on=? WHERE id=?', [date, vehicleId]);
    await conn.query(`INSERT INTO audit_logs (user_id,action,entity_type,entity_id,payload)
      VALUES (?, 'ADMIN_VEHICLE_MEDIA_UPDATED','driver_vehicle',?,?)`, [
      actor.id, vehicleId, JSON.stringify({ driverId, before, kept, added, previousExpiry: vehicle.expiry, expiresOn: date }),
    ]);
    committing = true;
    await conn.commit();
    return { insurance: driverInsurance(date || vehicle.expiry) };
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    // A lost commit acknowledgement must never leave a committed record without its file.
    if (!committing) await Promise.allSettled(incoming.map(f => fs.unlink(f.path)));
    throw err;
  } finally {
    conn?.release();
  }
}

module.exports = { receive, save };
