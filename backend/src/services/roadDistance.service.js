const AppError = require("../utils/AppError");
// Server-only Google Routes. Do not log coordinates, API keys or provider bodies.
class RoadDistanceService {
  constructor(apiKey, { fetchFn = fetch } = {}) {
    Object.assign(this, { apiKey, fetchFn });
    this.pending = new Map();
  }
  async meters(origin, destination) {
    const points = [origin, destination].map((p) => ({
      latitude: Number(p?.lat),
      longitude: Number(p?.lng),
    }));
    if (
      [origin, destination].some((p) => p?.lat == null || p?.lng == null) ||
      points.some(
        (p) =>
          !Number.isFinite(p.latitude) ||
          !Number.isFinite(p.longitude) ||
          Math.abs(p.latitude) > 90 ||
          Math.abs(p.longitude) > 180,
      )
    )
      throw this.unavailable();
    const key = points
      .map((p) => `${p.latitude.toFixed(6)},${p.longitude.toFixed(6)}`)
      .join(";");
    if (this.pending.has(key)) return this.pending.get(key);
    // Share concurrent vehicle-card requests, without retaining provider route content.
    const promise = this.load(points).finally(() => this.pending.delete(key));
    this.pending.set(key, promise);
    return promise;
  }

  unavailable() {
    return new AppError("Fare inquiry required", {
      statusCode: 422,
      errorCode: "INQUIRY_REQUIRED",
    });
  }
  async load(points) {
    if (!this.apiKey) throw this.unavailable();
    try {
      const response = await this.fetchFn(
        "https://routes.googleapis.com/directions/v2:computeRoutes",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "X-Goog-Api-Key": this.apiKey,
            "X-Goog-FieldMask": "routes.distanceMeters",
          },
          body: JSON.stringify({
            origin: { location: { latLng: points[0] } },
            destination: { location: { latLng: points[1] } },
            travelMode: "DRIVE",
            routingPreference: "TRAFFIC_UNAWARE",
            computeAlternativeRoutes: false,
          }),
          signal: AbortSignal.timeout(6000),
        },
      );
      if (!response.ok) throw this.unavailable();
      const data = await response.json(),
        meters = data.routes?.[0]?.distanceMeters;
      if (!Number.isSafeInteger(meters) || meters <= 0)
        throw this.unavailable();
      return meters;
    } catch {
      throw this.unavailable();
    }
  }
}
module.exports = RoadDistanceService;
