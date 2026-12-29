ALTER TABLE license_key
    DROP INDEX key_code,
    ADD UNIQUE INDEX uk_license_app_code (app_id, key_code);
