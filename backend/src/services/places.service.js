const foreignDestination = require('../utils/foreignDestination');
const inThailand = require('../utils/thailand');
const { cities, rankPlaces } = require('../utils/placeRanking');
const hotelAlias = require('../utils/hotelAlias');
const axios = require('axios');
const AppError = require('../utils/AppError');
const HTTP_STATUS = require('../constants/httpStatus');
const ERROR_CODES = require('../constants/errorCodes');
const logger = require('../utils/logger');

const BASE_URL = 'https://places.googleapis.com/v1';
const TIMEOUT_MS = 5000;

// Google can return Simplified Chinese predictions and English details for
// the same place. Keep reviewed Taiwan names scoped to exact provider IDs.
const taiwanNames = new Map([
  ['ChIJm3fTmwWWAjERWKKhI-eRcQM', '芭達雅希爾頓酒店'],
]);

let convertToTraditional;
function taiwanText(text) {
  if (!/\p{Script=Han}/u.test(text)) return text;
  convertToTraditional ??= require('opencc-js').Converter({ from: 'cn', to: 'tw' });
  return convertToTraditional(text).replaceAll('芭提雅', '芭達雅');
}

function localizePlace(place, language, field) {
  if (language !== 'zh-TW') return place;
  const original = place[field];
  const label = original.trim() && (taiwanNames.get(place.placeId) || taiwanText(original));
  if (field === 'mainText') {
    const description = original && place.description.startsWith(original)
      ? label + taiwanText(place.description.slice(original.length))
      : taiwanText(place.description);
    return { ...place, mainText: label, description, secondaryText: taiwanText(place.secondaryText) };
  }
  return { ...place, name: label };
}

class PlacesService {
  constructor(config, httpClient = axios) {
    this.config = config;
    this.httpClient = httpClient;
  }

  normalizeInput(input) {
    const value = String(input ?? '').trim();
    if (value.length < 2) {
      throw new AppError('Place search input must be at least 2 characters', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }
    if (value.length > 200) {
      throw new AppError('Place search input must be at most 200 characters', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }
    return value;
  }

  normalizeLanguage(language) {
    const value = String(language ?? '').trim().toLowerCase();
    if (value === 'zh-tw') return 'zh-TW';
    return /^[a-z]{2}$/.test(value) ? value : 'en';
  }

  normalizePlaceId(placeId) {
    const value = String(placeId ?? '').trim();
    if (!value) {
      throw new AppError('placeId is required', {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
      });
    }
    return value;
  }

  ensureConfigured() {
    if (!this.config?.apiKey) {
      throw new AppError('Google Places provider is not configured', {
        statusCode: HTTP_STATUS.SERVICE_UNAVAILABLE,
        errorCode: ERROR_CODES.EXTERNAL_API_ERROR,
      });
    }
  }

  mapProviderErrorStatus(status) {
    if (status === 404) {
      return new AppError('Place not found', {
        statusCode: HTTP_STATUS.NOT_FOUND,
        errorCode: ERROR_CODES.GOOGLE_PLACE_NOT_FOUND,
      });
    }
    if (status === 401 || status === 403) {
      return new AppError('Google Places provider is not configured', {
        statusCode: HTTP_STATUS.SERVICE_UNAVAILABLE,
        errorCode: ERROR_CODES.EXTERNAL_API_ERROR,
      });
    }

    return new AppError('Google Places provider error', {
      statusCode: HTTP_STATUS.BAD_GATEWAY,
      errorCode: ERROR_CODES.EXTERNAL_API_ERROR,
    });
  }

  mapRequestError(err) {
    if (err instanceof AppError) return err;
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') {
      return new AppError('Google Places provider timed out', {
        statusCode: HTTP_STATUS.GATEWAY_TIMEOUT,
        errorCode: ERROR_CODES.EXTERNAL_API_ERROR,
      });
    }
    if (err.response?.status) {
      return this.mapProviderErrorStatus(err.response.status);
    }
    return new AppError('Google Places provider error', {
      statusCode: HTTP_STATUS.BAD_GATEWAY,
      errorCode: ERROR_CODES.EXTERNAL_API_ERROR,
    });
  }

  logProviderFailure(errorCode) {
    logger.warn('Google Places lookup failed', {
      errorCode,
      provider: 'GOOGLE_PLACES',
    });
  }

  normalizePrediction(item) {
    const placePrediction = item?.placePrediction ?? item;
    const structured = placePrediction?.structuredFormat ?? {};
    const fallbackText = placePrediction?.text?.text ?? '';
    return {
      placeId: placePrediction?.placeId ?? '',
      description: fallbackText,
      mainText: structured.mainText?.text ?? fallbackText,
      secondaryText: structured.secondaryText?.text ?? '',
    };
  }

  normalizeDetails(result) {
    const location = result?.location ?? {};
    return {
      placeId: result?.id ?? '',
      name: result?.displayName?.text ?? '',
      formattedAddress: result?.formattedAddress ?? '',
      lat: typeof location.latitude === 'number' ? location.latitude : null,
      lng: typeof location.longitude === 'number' ? location.longitude : null,
    };
  }

  async autocomplete(input) {
    const normalizedInput = this.normalizeInput(input.input);
    const language = this.normalizeLanguage(input.language);
    if (foreignDestination(normalizedInput)) {
      return { predictions: [], outsideThailand: true };
    }
    this.ensureConfigured();

    try {
      const lookup = (query, timeout, languageCode = language) => this.httpClient.post(`${BASE_URL}/places:autocomplete`, {
        input: query,
        includedRegionCodes: ['th'],
        languageCode,
      }, {
        timeout,
        headers: {
          'X-Goog-Api-Key': this.config.apiKey,
          'X-Goog-FieldMask': [
            'suggestions.placePrediction.placeId',
            'suggestions.placePrediction.text',
            'suggestions.placePrediction.structuredFormat',
          ].join(','),
        },
      });

      const started = performance.now();
      const city = cities.find(pattern => pattern.test(normalizedInput));
      const providerNames = new Map();
      const read = response => (response.data?.suggestions ?? [])
        .map(item => {
          const row = this.normalizePrediction(item);
          providerNames.set(row.placeId, row.mainText);
          return localizePlace(row, language, 'mainText');
        })
        .filter(row => row.placeId);
      const first = await lookup(normalizedInput, TIMEOUT_MS);
      const rows = read(first);
      const empty = first.data && (Object.keys(first.data).length === 0 ||
        Array.isArray(first.data.suggestions) && !rows.length);
      const hotelQuery = city && !/аэропорт|airport|отель|вокзал|станция/iu.test(normalizedInput) &&
        normalizedInput.replace(city, '').trim().length >= 4;
      const generic = hotelQuery && rows.length && rows.every(row =>
        !city.test(row.mainText + ' ' + row.secondaryText) ||
        !row.mainText.replace(city, '').trim() || /аэропорт|airport/iu.test(row.mainText));
      const hotel = hotelAlias(normalizedInput);
      if (hotel) {
        const remaining = TIMEOUT_MS - Math.ceil(performance.now() - started);
        if (!rows.some(row => row.placeId === hotel.placeId) &&
            normalizedInput !== hotel.english && remaining > 0) {
          // Only the reviewed ID can supplement the original provider results.
          try {
            const extra = read(await lookup(hotel.english, remaining, 'en'));
            const match = extra.find(row => row.placeId === hotel.placeId);
            if (match) rows.push(match);
          } catch (err) {
            if (!rows.length) throw err;
            this.logProviderFailure(this.mapRequestError(err).errorCode);
          }
        }
      } else if (language === 'ru' && /[а-яё]/iu.test(normalizedInput) &&
          !/(?:таиланд|тайланд|thailand|ประเทศไทย)/iu.test(normalizedInput) &&
          (empty || generic)) {
        const expanded = hotelQuery && (!empty || /\s/u.test(normalizedInput.replace(city, '').trim()))
          ? 'Отель ' + normalizedInput : normalizedInput + ' Таиланд';
        const remaining = TIMEOUT_MS - Math.ceil(performance.now() - started);
        if (expanded.length <= 200 && remaining > 0) {
          const extra = read(await lookup(expanded, remaining));
          rows.unshift(...extra);
        }
      }
      const unique = [...new Map(rows.map(row => [row.placeId, row])).values()];
      const ranked = rankPlaces(unique, normalizedInput, providerNames);
      if (hotel) {
        const position = ranked.findIndex(row => row.placeId === hotel.placeId);
        if (position > 0) ranked.unshift(...ranked.splice(position, 1));
      }
      return { predictions: ranked.slice(0, 5) };
    } catch (err) {
      const mapped = this.mapRequestError(err);
      this.logProviderFailure(mapped.errorCode);
      throw mapped;
    }
  }

  async details(input) {
    const placeId = this.normalizePlaceId(input.placeId);
    const language = this.normalizeLanguage(input.language);
    this.ensureConfigured();

    try {
      const response = await this.httpClient.get(`${BASE_URL}/places/${encodeURIComponent(placeId)}`, {
        timeout: TIMEOUT_MS,
        params: {
          languageCode: language,
        },
        headers: {
          'X-Goog-Api-Key': this.config.apiKey,
          'X-Goog-FieldMask': 'id,displayName,formattedAddress,location,addressComponents',
        },
      });

      const country = response.data?.addressComponents?.find(c => c.types?.includes('country'));
      const details = this.normalizeDetails(response.data);
      if (country?.shortText?.toUpperCase() !== 'TH' || !inThailand(details.lat, details.lng)) {
        throw new AppError('Select a place in Thailand', {
          statusCode: HTTP_STATUS.BAD_REQUEST, errorCode: ERROR_CODES.VALIDATION_ERROR,
        });
      }
      return localizePlace(details, language, 'name');
    } catch (err) {
      const mapped = this.mapRequestError(err);
      this.logProviderFailure(mapped.errorCode);
      throw mapped;
    }
  }
}

module.exports = PlacesService;
