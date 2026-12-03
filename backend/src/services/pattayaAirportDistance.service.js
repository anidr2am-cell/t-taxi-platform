const AppError = require("../utils/AppError");
const BKK = Object.freeze({ lat: 13.689999, lng: 100.747924 });
// Same Pattaya centre used in the fare review. Pin changes require a policy review.
const PATTAYA_CENTRE = Object.freeze({ lat: 12.936, lng: 100.886 });
const STEP_METERS = 5000,
  STEP_BAHT = 100;
function blocksFor(actual, reference) {
  if (
    !Number.isSafeInteger(actual) ||
    !Number.isSafeInteger(reference) ||
    actual <= 0 ||
    reference <= 0
  )
    throw new Error("Unverified road distance");
  return Math.floor(Math.max(0, actual - reference) / STEP_METERS);
}
class PattayaAirportDistanceService {
  constructor(roadDistance) {
    this.roadDistance = roadDistance;
  }
  applies(origin, destination) {
    return (
      (origin?.airport_iata === "BKK" &&
        destination?.fare_location_code === "PATTAYA") ||
      (destination?.airport_iata === "BKK" &&
        origin?.fare_location_code === "PATTAYA")
    );
  }
  async apply(quote, input, origin, destination) {
    if (!this.applies(origin, destination)) return quote;
    try {
      if (quote.currency !== "THB") throw Error("Unsupported currency");
      const reference = await this.roadDistance.meters(BKK, PATTAYA_CENTRE);
      const from =
        origin.airport_iata === "BKK"
          ? BKK
          : {
              lat: input.originLat ?? input.origin?.lat,
              lng: input.originLng ?? input.origin?.lng,
            };
      const to =
        destination.airport_iata === "BKK"
          ? BKK
          : {
              lat: input.destinationLat ?? input.destination?.lat,
              lng: input.destinationLng ?? input.destination?.lng,
            };
      const actual = await this.roadDistance.meters(from, to);
      const blocks = blocksFor(actual, reference),
        vehicles = input.vehicleCount ?? 1;
      if (!Number.isInteger(vehicles) || vehicles < 1)
        throw Error("Invalid quantity");
      const perVehicle = blocks * STEP_BAHT,
        amount = perVehicle * vehicles;
      const adjustment = {
        referenceDistanceMeters: reference,
        tripDistanceMeters: actual,
        excessDistanceMeters: Math.max(0, actual - reference),
        stepMeters: STEP_METERS,
        stepBaht: STEP_BAHT,
        chargedBlocks: blocks,
        amountPerVehicle: perVehicle,
        totalAmount: amount,
        reference: "BKK_PATTAYA_CENTRE",
        provider: "GOOGLE_ROUTES",
        rounding: "COMPLETE_BLOCKS",
      };
      return {
        ...quote,
        chargeItems: [
          ...quote.chargeItems,
          ...(amount
            ? [
                {
                  chargeType: "DISTANCE_SURCHARGE",
                  description: "Pattaya airport excess distance",
                  quantity: blocks * vehicles,
                  unitPrice: STEP_BAHT,
                  amount,
                  referenceType: "PATTAYA_AIRPORT_DISTANCE",
                  referenceId: null,
                },
              ]
            : []),
        ],
        totalAmount: Number(quote.totalAmount) + amount,
        distanceAdjustment: adjustment,
      };
    } catch {
      throw new AppError("Fare inquiry required", {
        statusCode: 422,
        errorCode: "INQUIRY_REQUIRED",
      });
    }
  }
}
module.exports = {
  PattayaAirportDistanceService,
  blocksFor,
  BKK,
  PATTAYA_CENTRE,
  STEP_METERS,
  STEP_BAHT,
};
