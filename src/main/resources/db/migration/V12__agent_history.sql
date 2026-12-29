ALTER TABLE app_agent
    DROP INDEX uk_app_user,
    ADD COLUMN active_user_id BIGINT GENERATED ALWAYS AS (IF(deleted = 0, user_id, NULL)) STORED,
    ADD UNIQUE KEY uk_app_user (app_id, active_user_id);
