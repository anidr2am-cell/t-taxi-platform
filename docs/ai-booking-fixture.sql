-- Isolated QA database only, synthetic TEMPORARY tables in a single connection.
CREATE TEMPORARY TABLE bookings (
 id INT PRIMARY KEY, status VARCHAR(30), created_at DATETIME DEFAULT '2026-12-30 10:00:00',
 booking_source VARCHAR(24) DEFAULT 'CUSTOMER', is_archived INT DEFAULT 0,
 deleted_at DATETIME NULL, metadata TEXT
);
CREATE TEMPORARY TABLE booking_status_logs (booking_id INT, from_status VARCHAR(30), to_status VARCHAR(30));
SET @from_bkk='2026-12-30 00:00:00', @until_bkk='2026-12-31 00:00:00';
SET @cg='{"marketing_attribution":{"last_touch":{"source":"chatgpt","medium":"referral","referrer_host":"chatgpt.com"}}}';
INSERT INTO bookings (id,status,metadata) VALUES
 (1,'COMPLETED',@cg),(2,'PENDING',@cg),
 (3,'CONFIRMED','{"marketing_attribution":{"last_touch":{"source":"claude","medium":"referral","referrer_host":"claude.ai"}}}'),
 (4,'SETTLEMENT_PENDING','{"marketing_attribution":{"last_touch":{"source":"gemini","medium":"referral","referrer_host":"gemini.google.com"}}}'),
 (5,'NO_SHOW','{"marketing_attribution":{"last_touch":{"source":"perplexity","medium":"referral","referrer_host":"www.perplexity.ai"}}}'),
 (6,'CANCELLED','{"marketing_attribution":{"last_touch":{"source":"chatgpt.com"}}}'),
 (7,'PENDING','{"marketing_attribution":{"first_touch":{"source":"gemini"},"last_touch":{"source":"google"}}}'),
 (8,'OPEN',NULL),(9,'PENDING','invalid');
INSERT INTO booking_status_logs VALUES (1,'OPEN','CONFIRMED'),(1,'CONFIRMED','DRIVER_ASSIGNED'),(4,'OPEN','CONFIRMED');
INSERT INTO bookings(id,status,metadata,booking_source) VALUES (10,'COMPLETED',@cg,'ADMIN_MANUAL');
INSERT INTO bookings(id,status,metadata,is_archived) VALUES (11,'COMPLETED',@cg,1);
INSERT INTO bookings(id,status,metadata,deleted_at) VALUES (12,'COMPLETED',@cg,@until_bkk);
INSERT INTO bookings(id,status,metadata,created_at) VALUES (13,'COMPLETED',@cg,@until_bkk);
