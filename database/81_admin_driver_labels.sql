-- Apply before deploying the API. Driver numbers derive from the permanent drivers.id.
CREATE TABLE IF NOT EXISTS admin_driver_labels (
  driver_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  admin_alias VARCHAR(60) NOT NULL DEFAULT '',
  messenger_name VARCHAR(80) NOT NULL DEFAULT '',
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_admin_driver_label FOREIGN KEY (driver_id) REFERENCES drivers(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
