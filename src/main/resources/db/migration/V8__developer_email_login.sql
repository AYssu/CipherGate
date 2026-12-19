-- Preserve platform user IDs and all business ownership. GitHub becomes optional.
ALTER TABLE users MODIFY COLUMN github_id VARCHAR(50) NULL;

CREATE TABLE developer_email_identity (
    user_id BIGINT NOT NULL PRIMARY KEY,
    email VARCHAR(254) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    CONSTRAINT uk_developer_login_email UNIQUE (email),
    CONSTRAINT fk_developer_email_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Only an unambiguous, previously verified mailbox is a login credential.
-- Duplicate legacy mailboxes remain untouched and require explicit resolution.
INSERT INTO developer_email_identity(user_id, email)
SELECT u.id, LOWER(TRIM(u.email)) FROM users u
JOIN (
    SELECT LOWER(TRIM(email)) AS normalized FROM users
    WHERE email_bound_at IS NOT NULL AND email IS NOT NULL AND TRIM(email) <> ''
    GROUP BY LOWER(TRIM(email)) HAVING COUNT(*) = 1
) unique_email ON unique_email.normalized = LOWER(TRIM(u.email))
WHERE u.email_bound_at IS NOT NULL;
