# Special-period surcharges

Admin menu: **Special-period surcharges / 특수기간 할증**. An administrator enters start/end calendar dates and THB amounts per active vehicle type, then saves. Both dates are included, based on the pickup date in **Asia/Bangkok (UTC+7)**. Zero means no surcharge for that type. Active periods cannot overlap; inactive periods may overlap. A period can be edited, disabled or deleted. At most 30 periods fit the bounded settings document.

The admin-only GET/PUT `/api/v1/admin/pricing/special-periods` API stores a versioned document under the existing `settings` key `pricing/special_period_surcharges`. No migration or seed is needed. Missing configuration means no special-period fee. Saves use an InnoDB transaction and unique-key row lock; stale revisions return 409 instead of overwriting another administrator's changes. The existing settings audit actor columns record the operator. No existing booking or settlement records are updated.

Public quotes and new customer bookings calculate a separate `SEASON_SURCHARGE` line. The configured THB amount is multiplied by vehicle count, once per quote. Route, regional override, distance-band and golf paths share the addition. A round trip uses its booking pickup date, not a separate return-leg surcharge. Date-free landing/catalog prices are unchanged. Existing distance/option charges and discount order are retained; coupons/mileage continue using existing rules. Commission and dispatch rules are unchanged.

Vehicle selection, final review and completed-booking review show the localized surcharge line, period dates, base fare and total separately, with a Bangkok pickup-date explanation. Labels support ko/en/th/ja/zh/zh-TW/ru. Changing the pickup date already invalidates the existing quote in the booking controller.

Booking creation recalculates the fee server-side and checks `expectedSpecialPeriodSurcharge` from the displayed quote. A missing/mismatched acknowledgement when a surcharge applies returns `SPECIAL_PERIOD_PRICE_CHANGED` before booking writes. The current web client returns to vehicle/fare review and retains entered customer/route data. Refresh customer/admin clients before enabling periods. Old clients without the acknowledgement must refresh to book affected dates; they cannot silently book an unseen surcharge.

Already agreed booking fares remain snapshots. Admin manual-call pricing and manual booking edits retain their explicitly entered/agreed fares; they are not silently repriced by this feature. Non-THB quotes with an applicable THB surcharge require an inquiry rather than mixing currencies.

## Verification and rollout

- Backend boundary tests include Bangkok midnight, inclusive end day, leap days, invalid amounts/dates, inactive periods, overlap, vehicle counts, real regional/distance/golf quote paths and role enforcement.
- Widget/controller tests cover 375px in all supported customer languages, failed/stale save preserving input, payload acknowledgement and fare-change review without losing input.
- Isolated MariaDB rehearsal checks first-save races, revision conflicts, rollback and settings audit actor. Only synthetic settings/vehicle data is used; no booking/message/payment endpoint exists in the preview server.
- Deployment is pending separate approval. Back up DB/uploads and verify the Drive copy, then deploy backend before frontend with `--no-deps`. No schema migration is needed. Review/activate real periods only after the new web client is live.
- Rollback by restoring the previous backend/frontend images and HEAD, without restoring operational DB data. The versioned setting may remain in DB; older code ignores this new key. Coordinate disabling periods before any intentional rollback so newly quoted fares are not unexpectedly changed.
