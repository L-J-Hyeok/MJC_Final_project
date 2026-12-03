-- Draft for the tablet and laptop catalog. Run on an isolated schema for review.
CREATE TABLE device_catalog_models (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  model_key VARCHAR(80) NOT NULL,
  category VARCHAR(16) NOT NULL,
  brand VARCHAR(80) NOT NULL,
  model_name VARCHAR(120) NOT NULL,
  source_refs JSON NOT NULL,
  CONSTRAINT uq_device_catalog_model_key UNIQUE (model_key),
  CONSTRAINT uq_device_catalog_model_name UNIQUE (category, brand, model_name),
  CONSTRAINT uq_device_catalog_model_category UNIQUE (id, category),
  CONSTRAINT ck_device_catalog_model_category CHECK (category IN ('tablet', 'laptop')),
  CONSTRAINT ck_device_catalog_model_sources CHECK (JSON_TYPE(source_refs) = 'OBJECT')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE device_catalog_variants (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  model_id BIGINT UNSIGNED NOT NULL,
  category VARCHAR(16) NOT NULL,
  variant_key VARCHAR(100) NOT NULL,
  domestic_model_number VARCHAR(80) NOT NULL,
  retail_sku VARCHAR(80) NULL,
  variant_type VARCHAR(16) NOT NULL,
  chipset VARCHAR(120) NULL,
  ram_gb SMALLINT UNSIGNED NULL,
  storage_gb INT UNSIGNED NOT NULL,
  color VARCHAR(40) NOT NULL,
  os VARCHAR(16) NULL,
  certification_json JSON NULL,
  source_refs JSON NOT NULL,
  checked_at DATE NOT NULL,
  review_status VARCHAR(16) NOT NULL DEFAULT 'pending',
  CONSTRAINT fk_device_catalog_variant_model FOREIGN KEY (model_id, category)
    REFERENCES device_catalog_models (id, category) ON DELETE RESTRICT,
  CONSTRAINT uq_device_catalog_variant_key UNIQUE (variant_key),
  CONSTRAINT uq_device_catalog_variant_sku UNIQUE (model_id, retail_sku),
  UNIQUE KEY uq_device_catalog_variant_facts (
    model_id, domestic_model_number, variant_type, storage_gb, color,
    (COALESCE(chipset, '')), (COALESCE(ram_gb, 0)), (COALESCE(os, ''))
  ),
  INDEX ix_device_catalog_variant_filter (category, variant_type, storage_gb, ram_gb),
  INDEX ix_device_catalog_variant_number (domestic_model_number),
  CONSTRAINT ck_device_catalog_variant_type CHECK (
    (category = 'tablet' AND variant_type IN ('wifi', 'cellular_lte', 'cellular_5g')) OR
    (category = 'laptop' AND variant_type IN ('clamshell', 'convertible'))
  ),
  CONSTRAINT ck_device_catalog_variant_capacity CHECK (storage_gb > 0 AND (ram_gb IS NULL OR ram_gb > 0)),
  CONSTRAINT ck_device_catalog_laptop_specs CHECK (
    category <> 'laptop' OR (chipset IS NOT NULL AND CHAR_LENGTH(TRIM(chipset)) > 0 AND ram_gb IS NOT NULL)
  ),
  CONSTRAINT ck_device_catalog_variant_sources CHECK (
    JSON_TYPE(source_refs) = 'OBJECT' AND
    (certification_json IS NULL OR JSON_TYPE(certification_json) = 'OBJECT')
  ),
  CONSTRAINT ck_device_catalog_variant_review CHECK (review_status IN ('pending', 'approved', 'held', 'rejected'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
