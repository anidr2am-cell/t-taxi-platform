-- Use a read-only connection. Bind @from_bkk (inclusive) and @until_bkk
-- (exclusive) to booking creation dates in the existing Bangkok DB session.
-- Only public labels leave SQL. Missing attribution is not a direct visit.
START TRANSACTION READ ONLY;
WITH cohort AS (
  SELECT b.id, b.status,
         CASE WHEN JSON_VALID(b.metadata) THEN b.metadata ELSE '{}' END AS meta
  FROM bookings b
  WHERE b.created_at >= @from_bkk AND b.created_at < @until_bkk
    AND b.booking_source = 'CUSTOMER' AND b.deleted_at IS NULL AND b.is_archived = 0
), touches AS (
  SELECT id, status,
    LOWER(JSON_UNQUOTE(JSON_EXTRACT(meta, '$.marketing_attribution.last_touch.source'))) AS src,
    LOWER(JSON_UNQUOTE(JSON_EXTRACT(meta, '$.marketing_attribution.last_touch.medium'))) AS medium,
    LOWER(JSON_UNQUOTE(JSON_EXTRACT(meta, '$.marketing_attribution.last_touch.referrer_host'))) AS host_name
  FROM cohort
), labelled AS (
  SELECT id, status, medium, host_name,
    CASE WHEN src IN ('chatgpt','chatgpt.com','chat.openai.com') THEN 'chatgpt'
         WHEN src IN ('claude','claude.ai') THEN 'claude'
         WHEN src IN ('gemini','gemini.google.com') THEN 'gemini'
         WHEN src IN ('perplexity','perplexity.ai','www.perplexity.ai') THEN 'perplexity'
         WHEN src IS NULL OR src IN ('','null') THEN 'unknown'
         ELSE 'other' END AS channel
  FROM touches
), outcomes AS (
  SELECT channel, status,
    CASE WHEN channel IN ('other','unknown') THEN 'not_attributed_to_ai'
         WHEN medium = 'referral' AND (
           (channel='chatgpt' AND host_name IN ('chatgpt.com','chat.openai.com'))
           OR (channel='claude' AND host_name='claude.ai')
           OR (channel='gemini' AND host_name='gemini.google.com')
           OR (channel='perplexity' AND host_name IN ('perplexity.ai','www.perplexity.ai'))
         ) THEN 'matching_referrer'
         ELSE 'tag_or_relay_only' END AS evidence,
    (status='CONFIRMED' OR EXISTS (
       SELECT 1 FROM booking_status_logs l WHERE l.booking_id=labelled.id
       AND (l.to_status='CONFIRMED' OR l.from_status='CONFIRMED')
    )) AS confirmation_seen
  FROM labelled
)
SELECT channel, evidence, COUNT(*) AS submitted,
       SUM(confirmation_seen) AS confirmation_observed,
       SUM(status IN ('SETTLEMENT_PENDING','COMPLETED')) AS ride_finished,
       SUM(status='COMPLETED') AS completed,
       SUM(status='CANCELLED') AS cancelled, SUM(status='NO_SHOW') AS no_show
FROM outcomes
GROUP BY channel, evidence ORDER BY channel, evidence;
COMMIT;
