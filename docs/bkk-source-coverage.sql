START TRANSACTION READ ONLY;
-- Bangkok time. Count CUSTOMER applications, not unique passengers or confirmations.
WITH b AS (
 SELECT CASE WHEN JSON_VALID(b.metadata) THEN b.metadata ELSE '{}' END m
 FROM bookings b JOIN routes r ON r.id=b.route_id AND r.deleted_at IS NULL
 JOIN locations lo ON lo.id=r.origin_location_id AND lo.deleted_at IS NULL
 JOIN locations ld ON ld.id=r.destination_location_id AND ld.deleted_at IS NULL
 JOIN service_types st ON st.id=b.service_type_id
 WHERE b.created_at >= '2026-12-14 00:00:00' AND b.created_at < '2026-12-21 00:00:00'
 AND b.deleted_at IS NULL AND b.booking_source='CUSTOMER'
 AND lo.code='BKK' AND ld.code='PATTAYA' AND st.code='AIRPORT_PICKUP'
), touches AS (
 SELECT JSON_VALUE(m,'$.marketing_attribution.first_touch.source') f,
 JSON_VALUE(m,'$.marketing_attribution.last_touch.source') l,
 JSON_VALUE(m,'$.marketing_attribution.first_touch.referrer_host') h,
 JSON_EXISTS(m,'$.marketing_attribution') has_metadata FROM b
)
SELECT CASE WHEN NULLIF(l,'') IS NOT NULL THEN 'last_source_present'
 WHEN NULLIF(f,'') IS NOT NULL THEN 'first_source_only'
 WHEN h IN ('com.google.android.googlequicksearchbox') THEN 'first_referral_google_app'
 WHEN h IN ('com.google.android.apps.maps','maps.google.com') THEN 'first_referral_google_maps'
 WHEN h IN ('google.com','www.google.com','www.google.co.kr','www.google.co.th','www.google.co.jp','www.google.com.tw','www.google.co.uk','www.google.com.au','www.google.de','www.google.fr','www.google.ca','www.google.com.sg') THEN 'first_referral_google'
 WHEN h IN ('naver.com','www.naver.com','m.naver.com','search.naver.com','m.search.naver.com','blog.naver.com','m.blog.naver.com','cafe.naver.com','m.cafe.naver.com') THEN 'first_referral_naver'
 WHEN h IN ('facebook.com','www.facebook.com','l.facebook.com','lm.facebook.com','m.facebook.com') THEN 'first_referral_facebook'
 WHEN h IN ('l.instagram.com','www.instagram.com','instagram.com') THEN 'first_referral_instagram'
 WHEN h IN ('youtube.com','www.youtube.com','m.youtube.com','youtu.be') THEN 'first_referral_youtube'
 WHEN h IN ('www.bing.com','bing.com') THEN 'first_referral_bing'
 WHEN h IN ('yandex.ru','yandex.com') THEN 'first_referral_yandex'
 WHEN has_metadata THEN 'unknown_with_metadata'
 ELSE 'unknown_no_metadata' END evidence,COUNT(*) applications
FROM touches GROUP BY evidence;
ROLLBACK;
