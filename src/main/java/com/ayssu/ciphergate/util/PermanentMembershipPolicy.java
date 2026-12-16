package com.ayssu.ciphergate.util;

import java.time.LocalDateTime;

/** Shared permanent-membership classification and canonical expiry. */
public final class PermanentMembershipPolicy {

    public static final LocalDateTime START = LocalDateTime.of(2099, 1, 1, 0, 0);
    public static final LocalDateTime EXPIRES_AT = LocalDateTime.of(2099, 12, 12, 23, 59, 59);

    private PermanentMembershipPolicy() {
    }

    public static boolean isPermanent(LocalDateTime expiresAt) {
        return expiresAt != null && !expiresAt.isBefore(START);
    }

    /** Preserve absent and earlier expiries, including unactivated cards. */
    public static LocalDateTime cap(LocalDateTime expiresAt) {
        return expiresAt != null && expiresAt.isAfter(EXPIRES_AT) ? EXPIRES_AT : expiresAt;
    }
}
