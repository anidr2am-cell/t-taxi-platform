const test = require('node:test');
const assert = require('node:assert/strict');
const nodemailer = require('nodemailer');
const DriverPasswordResetEmailService = require('../src/services/driverPasswordResetEmail.service');

for (const locale of ['ko', 'th']) {
  test(`driver reset email preserves one recipient and UTF-8 subject (${locale})`, async () => {
    const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
    const messages = [];
    const service = new DriverPasswordResetEmailService({
      smtp: { host: 'smtp.invalid', fromEmail: 'test@example.invalid', fromName: 'T-Rider' },
      transport: {
        async sendMail(message) {
          messages.push(await transport.sendMail(message));
        },
      },
    });

    const email = 'driver+qa@example.invalid';
    await service.sendCode({ email, code: '123456', locale });
    assert.equal(messages.length, 1);
    assert.deepEqual(messages[0].envelope.to, [email]);
    assert.equal(messages[0].envelope.from, 'test@example.invalid');
    assert.match(messages[0].message.toString(), /^Subject: =\?UTF-8\?/im);
  });
}
