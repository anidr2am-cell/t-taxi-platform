const Joi = require('joi');

const PLACES_INPUT_MAX_LENGTH = 200;
const placesLanguage = Joi.string().trim().lowercase().pattern(/^(?:[a-z]{2}|zh-tw)$/).default('en');

const placesAutocompleteQuerySchema = Joi.object({
  input: Joi.string().trim().min(2).max(PLACES_INPUT_MAX_LENGTH).required(),
  language: placesLanguage,
});

const placesDetailsQuerySchema = Joi.object({
  placeId: Joi.string().trim().min(1).max(PLACES_INPUT_MAX_LENGTH).required(),
  language: placesLanguage,
});

module.exports = {
  PLACES_INPUT_MAX_LENGTH,
  placesAutocompleteQuerySchema,
  placesDetailsQuerySchema,
};
