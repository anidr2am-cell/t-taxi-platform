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
        .query({ language: 'ru', input: ' Тестотель Паттайя ' }).expect(200);
      assert.deepEqual(calls.map(c => c.body), [
        { input: 'Тестотель Паттайя', languageCode: 'ru', includedRegionCodes: ['th'] },
        { input: 'Тестотель Паттайя Таиланд', languageCode: 'ru', includedRegionCodes: ['th'] },
      ]);
      assert.ok(calls[1].options.timeout > 0 && calls[1].options.timeout <= calls[0].options.timeout);
      assert.equal(res.body.data.predictions[0].placeId, 'original-id');
    }
  });

  test('nonempty first results, other languages, Latin script and country-qualified queries never retry', async () => {
    for (const [input, language, suggestions] of [
      ['Тестотель Паттайя', 'ru', [hotel]], ['Тестотель Паттайя', 'en', []],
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
    const input = { input: 'Тестотель Паттая', language: 'ru' };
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
      [{ placeId: 'ChIJs6CnycSY4jAR5cqJZjPOsgs', text: { text: 'Mandarin Oriental, Bangkok' } }, city] } };
  } });
  const result = await service.autocomplete({ language: 'ru', input: 'Мандарин Ориентал Бангкок' });
  assert.equal(calls[1].input, 'Mandarin Oriental, Bangkok');
  assert.equal(calls[1].languageCode, 'en');
  assert.deepEqual(calls[1].includedRegionCodes, ['th']);
  assert.deepEqual(result.predictions.map(p => p.placeId), ['ChIJs6CnycSY4jAR5cqJZjPOsgs', 'city']);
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
    assert.equal(predictions[0].mainText, {
      ko: '힐튼 파타야', en: 'Hilton Pattaya', ja: 'ヒルトン パタヤ', th: 'ฮิลตัน พัทยา',
      ru: 'Хилтон Паттайя', zh: '芭提雅希尔顿酒店', 'zh-TW': '芭達雅希爾頓酒店',
    }[language]);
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

describe('verified hotel aliases', () => {
  const id = 'ChIJJdjrvIq9AjERwUYbGvGnua4';
  const name = 'Grande Centre Point Pattaya';
  const target = { placeId: id, text: { text: name } };
  const other = { placeId: 'nearby', text: { text: 'Grande Centre Point Space Pattaya' } };
  const wrong = { placeId: 'restaurant', text: { text: name } };
  const reply = suggestions => ({ data: { suggestions } });
  for (const [language, names] of Object.entries({
    zh: ['芭堤雅格兰德中心点酒店','芭提雅格兰德中心点酒店','芭提雅大中心点酒店','芭堤雅大中心点酒店','芭提雅中心点大酒店'],
    'zh-TW': ['芭達雅格蘭德中心點酒店','芭達雅大中心點酒店','芭達雅格蘭德中心點飯店','芭達雅中心點大飯店','芭提雅格蘭德中心點酒店'],
    ru: ['Гранде Центр Поинт Паттайя','Гранд Центр Поинт Паттайя','Гранде Центр Пойнт Паттайя','Гранд Центр Пойнт Паттайя','Отель Гранд Центр Поинт Паттайя'],
    ko: ['그란데센터포인트 파타야','그랜드 센터 포인트 파타야'],
    ja: ['グランデ・センター・ポイント・パタヤ'], th: ['แกรนด์ เซนเตอร์ พอยต์ พัทยา'], en: ['Grand Center Point Pattaya'],
  })) {
    test(language + ' uses one English fallback and admits only the verified ID', async () => {
      for (const input of names) {
        const calls = [];
        const service = new PlacesService(config, { async post(url, body, options) {
          calls.push({ body, options });
          return reply(calls.length === 1 ? [other] : [wrong, target, target]);
        } });
        const result = await service.autocomplete({ language, input });
        assert.deepEqual(calls.map(c => c.body), [
          { input, languageCode: language, includedRegionCodes: ['th'] },
          { input: name, languageCode: 'en', includedRegionCodes: ['th'] },
        ]);
        assert.ok(calls[1].options.timeout > 0 && calls[1].options.timeout <= calls[0].options.timeout);
        assert.deepEqual(result.predictions.map(p => p.placeId), [id, 'nearby']);
      }
    });
  }

  test('no repeat for a verified native hit or an unrelated query', async () => {
    for (const input of ['芭達雅大中心點酒店', '芭達雅大中心點酒店餐廳', name]) {
      const calls = [];
      const service = new PlacesService(config, createHttpClient({ suggestions: [other, target] }, calls));
      const result = await service.autocomplete({ language: 'zh-TW', input });
      assert.equal(calls.length, 1);
      assert.equal(result.predictions[0].placeId, input.endsWith('餐廳') ? 'nearby' : id);
    }
  });

  test('wrong ID, missing hotel or failed optional fallback never substitutes another branch', async () => {
    for (const fallback of [[], [wrong], null]) {
      let n = 0;
      const service = new PlacesService(config, { async post() {
        if (++n === 1) return reply([other]);
        if (!fallback) throw Error('timeout');
        return reply(fallback);
      } });
      const result = await service.autocomplete({ language: 'zh', input: '芭堤雅格兰德中心点酒店' });
      assert.deepEqual(result.predictions.map(p => p.placeId), ['nearby']);
      assert.equal(n, 2);
    }
  });
});

test('eight hotel identities and consistent search and detail labels across all seven customer languages', async () => {
  const languages = ['ko', 'en', 'ja', 'zh', 'zh-TW', 'th', 'ru'];
  const fixtures = [
    ["ChIJm3fTmwWWAjERWKKhI-eRcQM", "힐튼 파타야", "Hilton Pattaya", "ヒルトン パタヤ", "芭堤雅希尔顿酒店", "芭達雅希爾頓酒店", "ฮิลตัน พัทยา", "Хилтон Паттайя"],
    ["ChIJs6CnycSY4jAR5cqJZjPOsgs", "만다린 오리엔탈 방콕", "Mandarin Oriental, Bangkok", "マンダリン オリエンタル バンコク", "曼谷文华东方酒店", "曼谷文華東方酒店", "แมนดาริน โอเรียนเต็ล กรุงเทพ", "Мандарин Ориентал Бангкок"],
    ["ChIJJdjrvIq9AjERwUYbGvGnua4", "그란데 센터 포인트 파타야", "Grande Centre Point Pattaya", "グランデ センター ポイント パタヤ", "芭堤雅格兰德中心点酒店", "芭達雅格蘭德中心點酒店", "แกรนด์ เซนเตอร์ พอยต์ พัทยา", "Гранде Центр Поинт Паттайя"],
    ["ChIJ0ZBzXf69AjERFCesMTFiFCA", "홀리데이 인 파타야", "Holiday Inn Pattaya", "ホリデイ イン パタヤ", "芭堤雅假日酒店", "芭達雅假日酒店", "ฮอลิเดย์ อินน์ พัทยา", "Холидей Инн Паттайя"],
    ["ChIJQeBAPwSWAjERZ1R-C9zxC_c", "두짓타니 파타야", "Dusit Thani Pattaya", "デュシタニ パタヤ", "芭堤雅都喜天丽酒店", "芭達雅都喜天麗酒店", "ดุสิตธานี พัทยา", "Дусит Тани Паттайя"],
    ["ChIJcf_j1C-Z4jARfDy3FlDr-Wc", "샹그릴라 방콕", "Shangri-La Bangkok", "シャングリラ バンコク", "曼谷香格里拉大酒店", "曼谷香格里拉大酒店", "แชงกรีลา กรุงเทพ", "Шангри Ла Бангкок"],
    ["ChIJp8e_7NOY4jARN83NYCd7tVc", "더 페닌슐라 방콕", "The Peninsula Bangkok", "ザ ペニンシュラ バンコク", "曼谷半岛酒店", "曼谷半島酒店", "เดอะ เพนนินซูลา กรุงเทพ", "Пенинсула Бангкок"],
    ["ChIJP5u9pGCZ4jARukuKPYb6FeY", "반얀트리 방콕", "Banyan Tree Bangkok", "バンヤンツリー バンコク", "曼谷悦榕庄", "曼谷悅榕莊", "บันยันทรี กรุงเทพ", "Баньян Три Бангкок"],
  ];
  for (const [placeId, ...queries] of fixtures) {
    for (const [i, input] of queries.entries()) {
      const calls = [];
      const service = new PlacesService(config, { async post(url, body) {
        calls.push(body);
        const suggestions = body.input === queries[1] ? [{ placeId, text: { text: queries[1] } }] : [];
        return { data: { suggestions } };
      }, async get(url, options) {
        assert.ok(url.endsWith('/' + placeId));
        assert.equal(options.params.languageCode, languages[i]);
        return { data: {
          id: placeId, displayName: { text: queries[1] }, formattedAddress: 'Provider address',
          addressComponents: [{ types: ['country'], shortText: 'TH' }],
          location: { latitude: 12.9348521, longitude: 100.8826471 },
        } };
      } });
      const result = await service.autocomplete({ language: languages[i], input });
      const expected = input === '芭堤雅希尔顿酒店' ? '芭提雅希尔顿酒店' : input;
      assert.equal(result.predictions[0].mainText, expected);
      assert.equal(result.predictions[0].description, expected);
      const details = await service.details({ language: languages[i], placeId });
      assert.deepEqual(details, {
        placeId, name: expected, formattedAddress: 'Provider address', lat: 12.9348521, lng: 100.8826471,
      });
      assert.equal(result.predictions[0]?.placeId, placeId, input);
      assert.equal(calls.length, i === 1 ? 1 : 2);
      assert.deepEqual(calls.at(-1), { input: queries[1], includedRegionCodes: ['th'], languageCode: 'en' });
    }
  }
});

test('English query uses the selected UI language; a same-name branch keeps its own label', async () => {
  const name = 'Grande Centre Point Pattaya';
  const id = 'ChIJJdjrvIq9AjERwUYbGvGnua4';
  const suggestions = ['another-id', id].map(placeId => ({
    placeId, text: { text: name + ', Pattaya' },
    structuredFormat: { mainText: { text: name }, secondaryText: { text: 'Pattaya' } },
  }));
  const calls = [];
  const service = new PlacesService(config, createHttpClient({ suggestions }, calls));
  const result = await service.autocomplete({ language: 'ru', input: name });
  assert.deepEqual(result.predictions.map(p => [p.placeId, p.mainText, p.description]), [
    [id, 'Гранде Центр Поинт Паттайя', 'Гранде Центр Поинт Паттайя, Pattaya'],
    ['another-id', name, name + ', Pattaya'],
  ]);
  assert.equal(calls.length, 1);
  const otherLanguage = await service.autocomplete({ language: 'fr', input: name });
  assert.equal(otherLanguage.predictions[0].mainText, name);
});
