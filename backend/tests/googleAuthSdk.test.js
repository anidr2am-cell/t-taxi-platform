const test = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
const { OAuth2Client } = require('google-auth-library');
const jwt = require('jsonwebtoken');
const SocialAuthService = require('../src/services/socialAuth.service');

test('Google SDK verifies locally signed test tokens and rejects a different audience', async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  t.mock.method(OAuth2Client.prototype, 'getFederatedSignonCertsAsync', async () => ({
    certs: { offline: publicKey.export({ type: 'spki', format: 'pem' }) },
  }));
  const service = new SocialAuthService(null, null, null, { googleClientId: 'offline-app' });
  const token = (audience) => jwt.sign({ sub: 'offline-user' }, privateKey, {
    algorithm: 'RS256', keyid: 'offline', issuer: 'https://accounts.google.com',
    audience, expiresIn: '5m',
  });
  const profile = await service.verifyGoogleIdToken(token('offline-app'));
  assert.equal(profile.providerUserId, 'offline-user');
  await assert.rejects(service.verifyGoogleIdToken(token('other-app')), { statusCode: 401 });
});
