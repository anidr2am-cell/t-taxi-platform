# BKK–Pattaya excess road-distance surcharge

Status: implementation for review; not enabled in production.

## Policy
- BKK ↔ regions whose fare_location_code is PATTAYA, including the golf belt and Siracha/Bangsaen shared fare.
- Canonical reference: Google Routes DRIVE/TRAFFIC_UNAWARE, BKK (13.689999, 100.747924) → central Pattaya (12.936, 100.886). Airport-side trip pin uses the same BKK coordinate; the other endpoint is the selected place. Trip direction is retained.
- Fee per vehicle = floor(max(0, tripMeters − referenceMeters) / 5000) × THB100.
- Less than 5,000m remainder is not charged. Shorter routes keep their base fare.
- Existing option charges remain additive; no extra toll/parking/waiting charges introduced.
- Dedicated golf group quotes, other regions/airports, same-region city transfers and published route catalog remain unchanged.
- Existing bookings are not recalculated. New booking creation uses the existing server quote calculation again.

## Examples (synthetic distances)
| Reference | Trip | Excess | Per-car fee |
|---|---|---|---|
|121.600km|120.000km|0|฿0|
|121.600km|126.599km|4.999km|฿0|
|121.600km|126.600km|5.000km|฿100|
|121.600km|131.599km|9.999km|฿100|
|121.600km|131.600km|10.000km|฿200|
|121.600km|150.700km|29.100km|฿500|

These examples do not certify Google road distances for any operating booking.

## Provider and release prerequisite
Use existing server-only GOOGLE_MAPS_API_KEY with Google Routes computeRoutes permission. Only routes.distanceMeters is requested. No provider result persistence, keys, addresses or provider error bodies in logs. Concurrent vehicle requests share only in-flight requests. Each request has a 6s timeout. A missing/denied/unavailable/invalid distance returns 422 INQUIRY_REQUIRED rather than silently accepting the base fare. No public OSRM demo fallback.

Read-only operating reference probe returned HTTP403 PERMISSION_DENIED / ACCESS_DENIED. No Google settings were changed. Verify Routes access and baseline/representative route distances before activation.

## Activation / rollback
Default PATTAYA_AIRPORT_DISTANCE_SURCHARGE_ENABLED=false. After separate deployment approval, backup and Drive hash verification, enable only together with REGION_FIXED_FARES_ENABLED=true and working Google Routes permission. Deploy backend then frontend using existing --no-deps procedure. No migration required; do not restart DB/proxy. Verify new quotes without creating bookings/messages. Rollback immediately by setting the new flag false and recreating only backend; revert frontend to previous image if needed. Existing bookings and fare tables remain intact.

## Review preview
The QA entry view=distance renders the actual production distance explanation with synthetic distances and three sample vehicle totals. It does not contact production or create a booking. Its QA banner distinguishes it from an operating quote.
