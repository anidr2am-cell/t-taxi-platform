# 게시물별 예약 출처 (2026-10-26)

외부 홍보 링크의 `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`를 사용한다.
예: Facebook / organic_social / 202611_golf_planning / story_20261101.
동일 사이트 블로그→예약 링크에 별도 UTM을 만들지 않는다.

## 저장과 동의

- 정적 랜딩·블로그가 같은 수집 코드를 사용한다. 언어 변경과 블로그·예약 이동 시
  동의 미선택 상태에서는 허용된 UTM 값만 링크에 이어 붙이고 저장/전송하지 않는다.
- 분석 허용 시 같은 origin의 기존 first/last-touch 저장소에 최대 90일 보관한다.
  거부/철회 시 삭제하며 예약은 그대로 가능하다. 브라우저 저장소 차단도 예약을 막지 않는다.
- 첫 유입은 유지하고 이후 외부 캠페인 유입은 last touch로 기록한다. 내부 링크가
  외부 캠페인을 덮어쓰지 않는다. 관리자·기사·계정·OAuth 경로를 유입으로 수집하지 않는다.
- 예약 앱은 동의한 출처만 기존 예약 API로 보내고, 서버가 허용 필드를 정제해
  bookings.metadata.marketing_attribution.first_touch / last_touch에 기록한다.
  이 변경에는 DB 마이그레이션, 요금·결제·배차 변경이 없다.
- GA4에는 전체 쿼리 대신 정제한 campaign_* 설정과 traffic_* 예약 이벤트 정보를 쓴다.
  예약 이벤트 출처는 전송 시점에 다시 읽어 예약 중 동의한 경우도 반영한다.

## 성과 확인

원본 게시물 ID/공개 URL과 UTM을 대조하고 최초 유입과 마지막 캠페인을 별도로 표시한다.
읽기 전용 집계 예시(기간은 운영 보고 범위로 바꾼다):

```sql
SELECT booking_source, status,
 JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.marketing_attribution.last_touch.source')) AS source,
 JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.marketing_attribution.last_touch.campaign')) AS campaign,
 JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.marketing_attribution.last_touch.content')) AS content,
 COUNT(*) AS bookings
FROM bookings
WHERE deleted_at IS NULL AND created_at >= '2026-10-27 00:00:00'
GROUP BY booking_source, status, source, campaign, content;
```

관리자 수기(ADMIN_MANUAL), 테스트·중복·취소 상태를 구분한다. 출처 없는 예약은 미확인으로
남기며 GA4 booking_completed 횟수를 실제 예약 건수로 대신하지 않는다. Meta 조회/링크 클릭,
GA4 방문, 실제 예약은 각 원본과 동일 기간·시간대로 비교한다.

Instagram 캡션의 주소/이미지 주소는 클릭 가능한 게시물별 링크가 아니다. 공통 프로필 링크,
직접 주소 입력, 다른 기기, 메신저 상담 후 수기 예약, 분석 거부, 링크 표식 제거 등은 특정
게시물로 확정할 수 없다. 이 기능은 과거 출처를 소급 복원하거나 광고 기여의 인과성을
증명하지 않는다. 확인되지 않은 예약을 임의로 배분하지 않는다.

검증: Node 실제 공유 스크립트 실행(동의·언어·블로그·TTL·저장소 차단), Flutter 저장소→예약
payload, 서버 createBooking→repository metadata 검증. 운영 확인은 실제 고객 예약 생성 없이
정적 자산과 예약 화면·서비스 응답을 검사한다.

GA4 설정 근거: https://developers.google.com/analytics/devguides/collection/ga4/reference/config

## 2026-12-21 출처 누락 진단

마지막 source 단독 조회는 캠페인 확인용으로도 medium 및 campaign과 함께 사용한다.
출처 누락 집계는 docs/bkk-source-coverage.sql의 기간을 바꿔 사용한다. 마지막 출처,
최초 출처만 존재, 과거 최초 참조 호스트만 존재, 미상은 분리한다. 신규 허용 목록의
외부 참조는 UTM 신호가 전혀 없을 때만 medium=referral로 기록한다. last_touch는
최근 식별 가능한 외부 유입을 포함하며 이전 캠페인과 다를 수 있다. 이전 데이터의
최초 참조를 마지막 접점으로 간주하지 않는다. google_app은 Google 앱 참조 단서다.
검색·광고·추천을 구별하지 못한다. 출처 없음은 직접 방문이나 거부를 뜻하지 않는다.
동의 전 저장·전송하지 않으며 동의 전에 페이지가 전환되면 참조 단서가 사라질 수 있다.

## AI 유입과 예약 결과 (2026-12-30 검수안)

기존 허용 목록에 ChatGPT(chatgpt.com, chat.openai.com), Claude(claude.ai),
Gemini(gemini.google.com), Perplexity(perplexity.ai, www.perplexity.ai)를 추가한다.
정적 페이지와 예약 웹에서 같은 호스트만 인정한다. Google 일반 검색, 브라우저명,
봇 방문, 직접 방문으로 AI 추천을 추정하지 않는다. 기존 UTM이 우선한다.
기존 동의 절차, 최대 90일 보관과 철회 시 브라우저 저장소 삭제를 유지한다.
동의가 미정이면 기존 내부 링크의 #tride_ref 규칙만 이용한다. 출처가 누락될 수
있으며 이미 서버에 접수된 주문은 수정하지 않는다. 대화 본문, 프롬프트,
AI 대화 주소를 수집하는 필드나 신규 분석 전송을 추가하지 않는다.

### 주간 집계

1. 동의한 방문은 기존 GA4에서 확인 가능한 세션 출처와 예약 단계 이벤트의
   traffic_source, traffic_medium을 확인한다. 블로그 자체에 새 방문 태그를 넣지 않는다.
   booking_completed 및 generate_lead는 동일한 접수 성공을 표현하므로 합산하지 않는다.
   집계 불가능한 방문과 상담, 이탈률은 미확인으로 둔다.
2. 별도 권한이 있는 읽기 전용 보고 환경에서 기존 방콕 시간 세션을 사용한다.
   @from_bkk와 @until_bkk를 접수일 기준 시작(포함)과 끝(미포함)으로 설정한 뒤
   ai-booking-outcomes.sql을 실행한다. 기간 미지정 시 결과 없음. 예시 기간은
   2027-01-04 00:00:00 이상 2027-01-11 00:00:00 미만이다.
   기존 예약 원장에 대해 마지막 식별 출처 한 개만 집계하며 식별자를 출력하지 않는다.
   matching_referrer는 도메인과 일치하는 참조 신호, tag_or_relay_only는 링크 태그 또는
   내부 전달 단서다. 둘 모두 실제 AI 답변의 추천 증거로 취급하지 않는다.
   최초 유입만 있는 건은 최근 출처 미상이다. 관리자 수동 접수, 보관·삭제 건은 제외한다.
3. submitted는 접수 건수, confirmation_observed는 현재 또는 이력에 CONFIRMED가 있는 건수,
   ride_finished는 정산 대기와 완료의 합, completed는 COMPLETED만 의미한다.
   확인 이력과 이후 취소는 겹칠 수 있다. 열을 합산하지 않는다. 실적을 발표하기 전
   테스트와 재접수 중복은 별도 검증한다. 취소 후 재신청은 서로 다른 예약이며
   자동으로 동일 고객으로 묶지 않는다. GA4 세션과 예약 건수의 모집단을 혼합하지 않는다.
   기간별 접수 후 결과가 변할 수 있어 조회 기준일을 병기한다.

### 격리 검증

운영 DB에서는 fixture 사용 금지. 빈 시험 DB 한 연결에서 ai-booking-fixture.sql을
먼저 실행하고 이어서 ai-booking-outcomes.sql을 실행한다. 임시 테이블 13건 중
9건 대상, 참조 일치 5건, 태그 단서 1건, 기타 1건, 미상 2건을 기대한다.
확정 이력 3건, 운행 종료 2건, 완료 1건이며 중복 로그가 접수 수를 늘리지 않는다.
롤백은 공개 웹과 예약 앱의 직전 빌드로 복귀한다. 기존 출처 기록은 보존한다.
