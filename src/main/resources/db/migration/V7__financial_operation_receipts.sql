-- A receipt commits in the same transaction as its financial effect.
-- Keep receipts across releases so retries cannot debit or credit twice.
CREATE TABLE financial_operation_receipt (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    actor_id BIGINT NOT NULL,
    operation_code VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    result_reference VARCHAR(128) NULL,
    result_json LONGTEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_financial_request (actor_id, operation_code, request_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
