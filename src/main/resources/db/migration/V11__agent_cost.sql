ALTER TABLE app_agent ADD COLUMN card_balance DECIMAL(16,2) NOT NULL DEFAULT 0;
ALTER TABLE app_agent_quota ADD COLUMN unit_price DECIMAL(16,2) NOT NULL DEFAULT 0;
CREATE TABLE agent_card_ledger (
 id BIGINT AUTO_INCREMENT PRIMARY KEY,
 agent_id BIGINT NOT NULL,
 actor_id BIGINT NOT NULL,
 action VARCHAR(16) NOT NULL,
 key_type VARCHAR(32),
 quantity BIGINT,
 unit_price DECIMAL(16,2),
 amount DECIMAL(16,2) NOT NULL,
 balance DECIMAL(16,2) NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 INDEX idx_agent_ledger (agent_id,id)
);
