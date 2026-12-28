const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

process.env.NODE_ENV = 'test';
process.env.DB_USER = process.env.DB_USER || 'test';
process.env.DB_NAME = process.env.DB_NAME || 'ttaxi_test';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret-value';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-value';

const app = require('../src/app');
const container = require('../src/helpers/container');
const PlacesService = require('../src/services/places.service');
const ERROR_CODES = require('../src/constants/errorCodes');

const config = { apiKey: 'test-google-key' };

function createHttpClient(data, calls) {
  return {
    async post(url, body, options) {
      calls.push({ method: 'POST', url, body, options });
      return { data };
    },
    async get(url, options) {
      calls.push({ method: 'GET', url, options });
      return { data };
    },
  };
}

describe('Places routes', () => {
  beforeEach(() => {
    container.register('placesService', () => new PlacesService({ apiKey: '' }, createHttpClient({}, [])));
  });

  test('both Places endpoints preserve booking languages and reject invalid region tags', async () => {
    const calls = [];
    container.register('placesService', () => new PlacesService(config, createHttpClient({
      id: 'place-1',
      displayName: { text: 'Hilton Pattaya' },
      formattedAddress: 'Pattaya',
      addressComponents: [{ types: ['country'], shortText: 'TH' }],
      location: { latitude: 12.9348, longitude: 100.8826 },
    }, calls)));

    for (const language of ['ko', 'en', 'ja', 'zh', 'zh-TW', 'zh-tw', 'th', 'ru']) {
      const expected = language === 'zh-tw' ? 'zh-TW' : language;
      await request(app).get('/api/v1/places/autocomplete').query({ input: 'Hilton', language }).expect(200);
      assert.equal(calls.pop().body.languageCode, expected);
      await request(app).get('/api/v1/places/details').query({ placeId: 'place-1', language }).expect(200);
      assert.equal(calls.pop().options.params.languageCode, expected);
    }

    await request(app).get('/api/v1/places/autocomplete').query({ input: 'Hilton', language: 'zh-XX' }).expect(400);
    await request(app).get('/api/v1/places/details').query({ placeId: 'place-1', language: 'zh-XX' }).expect(400);
    assert.equal(calls.length, 0);
  });

  test('Taiwan labels match across search and details without changing place identity', async () => {
    const id = 'ChIJm3fTmwWWAjERWKKhI-eRcQM';
    const name = '芭提雅希尔顿酒店';
    const address = 'Moo 9 Nongprue';
    const prediction = (placeId, text) => ({ placePrediction: {
      placeId, text: { text: text + ', ' + address },
      structuredFormat: { mainText: { text }, secondaryText: { text: address } },
    } });
    const provider = {
      suggestions: [prediction(id, name), prediction('other', '芭提雅希尔顿花园酒店')],
      id, displayName: { text: 'Hilton Pattaya' }, formattedAddress: address,
      addressComponents: [{ types: ['country'], shortText: 'TH' }],
      location: { latitude: 12.9348521, longitude: 100.8826471 },
    };
    const calls = [];
    container.register('placesService', () => new PlacesService(config, createHttpClient(provider, calls)));
    const search = await request(app).get('/api/v1/places/autocomplete')
      .query({ input: '芭達雅希爾頓酒店', language: 'zh-TW' }).expect(200);
    const [hotel, other] = search.body.data.predictions;
    assert.equal(hotel.mainText, '芭達雅希爾頓酒店');
    assert.equal(hotel.description, hotel.mainText + ', ' + address);
    assert.equal(other.mainText, '芭達雅希爾頓花園酒店');
    assert.equal(hotel.placeId, id);
    const details = await request(app).get('/api/v1/places/details')
      .query({ placeId: hotel.placeId, language: 'zh-TW' }).expect(200);
    assert.deepEqual(details.body.data, {
      placeId: id, name: hotel.mainText, formattedAddress: address, lat: 12.9348521, lng: 100.8826471,
    });
    const simplified = await request(app).get('/api/v1/places/autocomplete')
      .query({ input: name, language: 'zh' }).expect(200);
    assert.equal(simplified.body.data.predictions[0].mainText, name);
    assert.equal(calls.length, 3);
  });

  test('GET /api/v1/places/autocomplete is mounted and returns predictions', async () => {
    const calls = [];
    container.register('placesService', () => new PlacesService(config, createHttpClient({
      suggestions: [
        {
          placePrediction: {
            placeId: 'place-1',
            text: { text: 'Pattaya Beach, Chon Buri, Thailand' },
            structuredFormat: {
              mainText: { text: 'Pattaya Beach' },
              secondaryText: { text: 'Chon Buri, Thailand' },
            },
          },
        },
      ],
    }, calls)));

    const res = await request(app)
      .get('/api/v1/places/autocomplete')
      .query({ input: '  pattaya  ', language: 'ko' })
      .expect(200);

    assert.equal(res.body.success, true);
    assert.equal(res.body.data.predictions.length, 1);
    assert.deepEqual(res.body.data.predictions[0], {
      placeId: 'place-1',
      description: 'Pattaya Beach, Chon Buri, Thailand',
      mainText: 'Pattaya Beach',
      secondaryText: 'Chon Buri, Thailand',
    });
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].url, 'https://places.googleapis.com/v1/places:autocomplete');
    assert.equal(calls[0].body.input, 'pattaya');
    assert.equal(calls[0].body.languageCode, 'ko');
    assert.equal(calls[0].options.headers['X-Goog-Api-Key'], 'test-google-key');
    assert.match(calls[0].options.headers['X-Goog-FieldMask'], /suggestions\.placePrediction\.placeId/);
  });

  test('input shorter than 2 characters returns validation error', async () => {
    const res = await request(app)
      .get('/api/v1/places/autocomplete')
      .query({ input: 'p', language: 'ko' })
      .expect(400);

    assert.equal(res.body.success, false);
    assert.equal(res.body.error_code, ERROR_CODES.VALIDATION_ERROR);
  });

  test('input longer than 200 characters returns validation error', async () => {
    const res = await request(app)
      .get('/api/v1/places/autocomplete')
      .query({ input: 'a'.repeat(201), language: 'ko' })
      .expect(400);

    assert.equal(res.body.success, false);
    assert.equal(res.body.error_code, ERROR_CODES.VALIDATION_ERROR);
  });

  test('missing Google configuration returns controlled service error instead of route 404', async () => {
    const res = await request(app)
      .get('/api/v1/places/autocomplete')
      .query({ input: 'pattaya', language: 'ko' })
      .expect(503);

    assert.equal(res.body.success, false);
    assert.equal(res.body.error_code, ERROR_CODES.EXTERNAL_API_ERROR);
    assert.match(res.body.message, /not configured/i);
  });

  test('GET /api/v1/places/details returns normalized place details', async () => {
    const calls = [];
    container.register('placesService', () => new PlacesService(config, createHttpClient({
      id: 'place-1',
      displayName: { text: 'Pattaya Beach' },
      formattedAddress: 'Pattaya Beach, Chon Buri, Thailand',
      addressComponents: [{ types: ['country'], shortText: 'TH' }],
      location: { latitude: 12.9236, longitude: 100.8825 },
    }, calls)));

    const res = await request(app)
      .get('/api/v1/places/details')
      .query({ placeId: 'place-1', language: 'ko' })
      .expect(200);

    assert.deepEqual(res.body.data, {
      placeId: 'place-1',
      name: 'Pattaya Beach',
      formattedAddress: 'Pattaya Beach, Chon Buri, Thailand',
      lat: 12.9236,
      lng: 100.8825,
    });
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].url, 'https://places.googleapis.com/v1/places/place-1');
    assert.equal(calls[0].options.params.languageCode, 'ko');
    assert.equal(calls[0].options.headers['X-Goog-Api-Key'], 'test-google-key');
  });
});

describe('Russian Places autocomplete', () => {
  const hotel = { placePrediction: { placeId: 'original-id', text: { text: 'Hilton Pattaya' } } };

  test('empty results retry once with a country hint, preserving the provider ID and timeout budget', async () => {
    for (const first of [{}, { suggestions: [] }]) {
      const calls = [];
      const service = new PlacesService(config, {
        async post(url, body, options) {
          calls.push({ body, options });
          return { data: calls.length === 1 ? first : { suggestions: [hotel] } };
        },
      });
      container.register('placesService', () => service);
      const res = await request(app).get('/api/v1/places/autocomplete')
        .query({ language: 'ru', input: ' Хилтон Паттайя ' }).expect(200);
      assert.deepEqual(calls.map(c => c.body), [
        { input: 'Хилтон Паттайя', languageCode: 'ru', includedRegionCodes: ['th'] },
        { input: 'Хилтон Паттайя Таиланд', languageCode: 'ru', includedRegionCodes: ['th'] },
      ]);
      assert.ok(calls[1].options.timeout > 0 && calls[1].options.timeout <= calls[0].options.timeout);
      assert.equal(res.body.data.predictions[0].placeId, 'original-id');
    }
  });

  test('nonempty first results, other languages, Latin script and country-qualified queries never retry', async () => {
    for (const [input, language, suggestions] of [
      ['Хилтон Паттайя', 'ru', [hotel]], ['Хилтон Паттайя', 'en', []],
      ['Hilton Pattaya', 'ru', []], ['Хилтон ТАИЛАНД', 'ru', []],
      ['Хилтон Тайланд', 'ru', []], ['Хилтон Thailand', 'ru', []],
      ['я'.repeat(200), 'ru', []],
    ]) {
      const calls = [];
      const service = new PlacesService(config, createHttpClient({ suggestions }, calls));
      const result = await service.autocomplete({ input, language });
      assert.equal(result.predictions.length, suggestions.length);
      assert.equal(calls.length, 1);
    }
  });

  test('no loop for an unknown place or retry on upstream errors', async () => {
    const calls = [];
    const input = { input: 'Хилтон Паттая', language: 'ru' };
    const service = new PlacesService(config, createHttpClient({}, calls));
    assert.deepEqual(await service.autocomplete(input), { predictions: [] });
    assert.equal(calls.length, 2);
    for (const failAt of [1, 2]) {
      let count = 0;
      const broken = new PlacesService(config, { async post() {
        if (++count === failAt) throw new Error('upstream');
        return { data: {} };
      } });
      await assert.rejects(broken.autocomplete(input));
      assert.equal(count, failAt);
    }
  });
});

test('Thailand restriction and city ranking apply in all customer locales', async () => {
  const row = (placeId, text) => ({ placePrediction: { placeId, text: { text } } });
  for (const [language, city] of Object.entries({
    ko: '방콕', en: 'Bangkok', ru: 'Бангкок', th: 'กรุงเทพ', ja: 'バンコク', zh: '曼谷', 'zh-TW': '曼谷',
  })) {
    const calls = [];
    const service = new PlacesService(config, createHttpClient({
      suggestions: [row('second', 'Hotel Pattaya'), row('first', 'Hotel Bangkok')],
    }, calls));
    const result = await service.autocomplete({ input: 'Hotel ' + city, language });
    assert.deepEqual(calls[0].body.includedRegionCodes, ['th']);
    assert.equal(result.predictions[0].placeId, 'first');
    await assert.rejects(service.details({ placeId: 'unverified', language }), /Thailand/);
  }
  const foreign = new PlacesService(config, createHttpClient({
    addressComponents: [{ types: ['country'], shortText: 'RU' }],
  }, []));
  await assert.rejects(foreign.details({ placeId: 'moscow' }), /Thailand/);
});

test('Mandarin Oriental retries a generic city and deduplicates provider IDs', async () => {
  const calls = [];
  const service = new PlacesService(config, { async post(url, body) {
    calls.push(body);
    const city = { placeId: 'city', text: { text: 'Бангкок' } };
    return { data: { suggestions: calls.length === 1 ? [city] :
      [{ placeId: 'hotel', text: { text: 'Mandarin Oriental, Bangkok' } }, city] } };
  } });
  const result = await service.autocomplete({ language: 'ru', input: 'Мандарин Ориентал Бангкок' });
  assert.equal(calls[1].input, 'Отель Мандарин Ориентал Бангкок');
  assert.deepEqual(calls[1].includedRegionCodes, ['th']);
  assert.deepEqual(result.predictions.map(p => p.placeId), ['hotel', 'city']);
});

test('customer booking endpoints use the same Thai boundary as the wizard', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dart = fs.readFileSync(path.join(__dirname,
    '../../frontend/lib/features/booking/models/thailand.dart'), 'utf8');
  assert.ok(dart.includes(fs.readFileSync(require.resolve('../src/utils/thailand.json'), 'utf8').trim()));
  const schema = require('../src/validators/booking.validator').createBookingSchema;
  for (const field of ['origin', 'destination']) {
    const place = schema.extract(field);
    for (const [lat, lng] of [[13.69, 100.75], [13.7236158, 100.5143168], [12.95, 100.885]]) {
      assert.ifError(place.validate({ address: 'Hotel', lat, lng }).error);
    }
    for (const [lat, lng] of [[55.75, 37.62], [17.9757, 102.6331], [13.36, 103.86], [null, null], []]) {
      assert.ok(place.validate({ address: 'Thailand', lat, lng }).error);
    }
  }
});

test('explicit foreign searches never call Places, including mixed-language input', async () => {
  const calls = [];
  const service = new PlacesService(config, createHttpClient({}, calls));
  for (const [language, input] of Object.entries({
    ko: '마리나 베이 샌즈 싱가포르', en: 'Marina Bay Sands, SINGAPORE',
    ja: 'シンガポールマリーナベイサンズ', zh: '新加坡滨海湾金沙酒店',
    'zh-TW': '新加坡濱海灣金沙酒店', th: 'มารีนา เบย์ แซนด์ส สิงคโปร์',
    ru: 'Марина Бэй Сэндс Сингапур', mixed: 'Mandarin Oriental Malaysia',
  })) {
    assert.deepEqual(await service.autocomplete({ input, language }), {
      predictions: [], outsideThailand: true,
    });
  }
  assert.equal(calls.length, 0);
  for (const input of ['Singapore Embassy Bangkok', 'Malibu Resort', 'Mandarin Oriental', '香港飯店 曼谷']) {
    assert.deepEqual(await service.autocomplete({ input, language: 'en' }), { predictions: [] });
  }
  assert.equal(calls.length, 4);
});

test('exact hotel outranks a stronger address match in all locales before truncation', async () => {
  const hotel = 'ChIJm3fTmwWWAjERWKKhI-eRcQM';
  const row = (placeId, name, address) => ({ placePrediction: {
    placeId, structuredFormat: { mainText: { text: name }, secondaryText: { text: address } },
  } });
  const suggestions = [
    row('garden', 'Hilton Garden Inn Pattaya City', 'Pattaya'),
    row('other', 'Other Pattaya', 'Pattaya'),
    row('a', 'Other', 'Pattaya'),
    row('b', 'Another', 'Pattaya'),
    row('c', 'Hotel', 'Bangkok'),
    row(hotel, 'Hilton Pattaya', 'Moo 9 Nongprue'),
  ];
  for (const language of ['ko','en','ja','th','zh','zh-TW','ru']) {
    const calls = [];
    const service = new PlacesService(config, createHttpClient({ suggestions }, calls));
    const { predictions } = await service.autocomplete({ language, input: ' ＨＩＬＴＯＮ   pattaya ' });
    assert.deepEqual(predictions.map(p => p.placeId), [hotel,'garden','other','a','b']);
    assert.equal(predictions[0].mainText, language === 'zh-TW' ? '芭達雅希爾頓酒店' : 'Hilton Pattaya');
    assert.equal(calls.length, 1);
  }
});

test('whole names in local scripts and comma variants rank first, without matching prefixes', async () => {
  for (const [input, text] of [
    ['ヒルトン パタヤ','ヒルトン パタヤ'], ['힐튼 파타야','힐튼 파타야'],
    ['芭堤雅希尔顿酒店','芭堤雅希尔顿酒店'], ['芭達雅希爾頓酒店','芭達雅希爾頓酒店'],
    ['Хилтон Паттайя','Хилтон Паттайя'], ['ฮิลตัน พัทยา','ฮิลตัน พัทยา'],
    ['Mandarin Oriental Bangkok','Mandarin Oriental, Bangkok'], ['Aman','Aman'],
  ]) {
    const suggestions = [text + ' Resort', text + ' Inn', text, text].map((name, i) =>
      ({ placeId: String(i), text: { text: name } }));
    const service = new PlacesService(config, createHttpClient({ suggestions }, []));
    const result = await service.autocomplete({ language: 'en', input });
    assert.deepEqual(result.predictions.map(p => p.placeId), ['2','3','0','1']);
  }
});
