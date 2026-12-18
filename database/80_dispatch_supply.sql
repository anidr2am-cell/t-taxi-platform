CREATE TABLE dispatch_outcomes (
  operation_key BINARY(32) PRIMARY KEY,
  result ENUM('SUCCESS','TECHNICAL_FAILURE','REFUSED') NOT NULL,
  occurred_utc DATETIME(3) NOT NULL,
  INDEX dispatch_window (result,occurred_utc)
) ENGINE=InnoDB;
CREATE TABLE dispatch_incidents (
  incident_key BINARY(32) PRIMARY KEY,
  opened_utc DATETIME(3) NOT NULL,
  resolved_utc DATETIME(3) NULL,
  CHECK(resolved_utc IS NULL OR resolved_utc >= opened_utc),
  INDEX incident_window(resolved_utc,opened_utc)
) ENGINE=InnoDB;
CREATE TABLE dispatch_eligibility (
  status_log_id BIGINT UNSIGNED PRIMARY KEY,
  booking_id BIGINT UNSIGNED NOT NULL,
  decision ENUM('DEFERRED','STARTED') NOT NULL,
  observed_utc DATETIME(3) NOT NULL,
  dispatch_eligible_at DATETIME(3) NULL,
  CHECK((decision='DEFERRED' AND dispatch_eligible_at IS NULL) OR
        (decision='STARTED' AND dispatch_eligible_at IS NOT NULL AND dispatch_eligible_at>=observed_utc))
) ENGINE=InnoDB;

CREATE TABLE dispatch_expected (
  writer BINARY(16) NOT NULL,
  seq BIGINT UNSIGNED NOT NULL CHECK(seq>0),
  operation_key BINARY(32) NOT NULL UNIQUE,
  PRIMARY KEY(writer,seq)
) ENGINE=InnoDB;

CREATE TABLE dispatch_writers (
  writer BINARY(16) PRIMARY KEY,
  last_seq BIGINT UNSIGNED NOT NULL DEFAULT 0,
  since_utc DATETIME(3) NOT NULL,
  pulse_utc DATETIME(3) NOT NULL,
  online TINYINT NOT NULL DEFAULT 1,
  gap TINYINT NOT NULL DEFAULT 0
) ENGINE=InnoDB;
