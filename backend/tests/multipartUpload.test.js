const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const request = require('supertest');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trider-multipart-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
process.env.UPLOAD_DIR = dir;
process.env.UPLOAD_MAX_FILE_SIZE_MB = '1';
const { upload, single } = require('../src/config/multer');

const app = express();
function result(req, res) {
  const files = req.file ? [req.file] : Object.values(req.files).flat();
  res.json({
    note: req.body.note,
    files: files.map(file => ({
      field: file.fieldname,
      ext: path.extname(file.filename),
      bytes: fs.readFileSync(file.path).toString('hex'),
    })),
  });
}
app.post('/single', single, result);
app.post('/support', upload.array('attachments', 5), result);
app.post('/vehicle', upload.fields([
  { name: 'vehiclePhotos', maxCount: 6 },
  { name: 'insuranceCertificate', maxCount: 1 },
]), result);
app.use((err, req, res, next) => {
  res.status(400).json({ code: err.code || err.message });
});

const image = Buffer.from('89504e470d0a1a0a', 'hex');
const pdf = Buffer.from('%PDF-1.4');
const stored = () => fs.readdirSync(dir, { recursive: true })
  .filter(name => fs.statSync(path.join(dir, name)).isFile()).sort();

test('single upload preserves bytes and UTF-8 form data for generic mobile MIME', async () => {
  const note = 'หลักฐานการโอน 송금증';
  await request(app).post('/single').field('note', note)
    .attach('file', image, { filename: 'receipt.png', contentType: 'application/octet-stream' })
    .expect(200, { note, files: [{ field: 'file', ext: '.png', bytes: image.toString('hex') }] });
});

test('vehicle fields retain photo bytes and PDF under their own keys', async () => {
  await request(app).post('/vehicle')
    .attach('vehiclePhotos', image, 'car.png')
    .attach('insuranceCertificate', pdf, 'insurance.pdf')
    .expect(200, { files: [
      { field: 'vehiclePhotos', ext: '.png', bytes: image.toString('hex') },
      { field: 'insuranceCertificate', ext: '.pdf', bytes: pdf.toString('hex') },
    ] });
});

test('five support files work and a sixth rejects the batch without leaving files', async () => {
  const batch = count => {
    const post = request(app).post('/support');
    for (let i = 0; i < count; i++) post.attach('attachments', image, i + '.png');
    return post;
  };
  const response = await batch(5).expect(200);
  assert.equal(response.body.files.length, 5);
  const before = stored();
  await batch(6).expect(400, { code: 'LIMIT_UNEXPECTED_FILE' });
  assert.deepEqual(stored(), before);
});

test('invalid type, field, size and incomplete form leave prior uploads intact', async () => {
  const before = stored();
  await request(app).post('/single')
    .attach('file', image, { filename: 'blocked.svg', contentType: 'image/png' })
    .expect(400, { code: 'INVALID_FILE_TYPE' });
  await request(app).post('/single').attach('other', image, 'car.png')
    .expect(400, { code: 'LIMIT_UNEXPECTED_FILE' });
  await request(app).post('/single').attach('file', Buffer.alloc(1024 * 1024 + 1), 'large.png')
    .expect(400, { code: 'LIMIT_FILE_SIZE' });
  await request(app).post('/single').set('Content-Type', 'multipart/form-data; boundary=demo')
    .send('--demo\r\nContent-Disposition: form-data; name="note"\r\n\r\nincomplete')
    .expect(400);
  assert.deepEqual(stored(), before);
});
