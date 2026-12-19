ALTER TABLE application ADD COLUMN registration_email_domains VARCHAR(4000) NULL
    COMMENT 'Self-registration allowed exact email domains; empty permits all valid mailboxes';
