package com.ayssu.ciphergate.util;

import com.ayssu.ciphergate.entity.LicenseKey;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;

public final class LicenseActivation {
    private LicenseActivation() {}

    public static void restoreBoundCard(LicenseKey key, LocalDateTime now) {
        LocalDateTime activation = key.getLastUsedAt() == null ? now : key.getLastUsedAt();
        LocalDateTime expiresAt = resolveExpiry(key, activation);
        key.setFirstUsedAt(activation);
        key.setExpiresAt(expiresAt);
        key.setStatus(expiresAt.isAfter(now) ? 2 : 3);
    }

    public static LocalDateTime resolveExpiry(LicenseKey key, LocalDateTime now) {
        if (key.getExpiresAt() != null) {
            return PermanentMembershipPolicy.cap(key.getExpiresAt());
        }
        String kt = key.getKeyType() != null ? key.getKeyType().trim().toUpperCase() : "";
        if ("PERMANENT".equals(kt)) {
            return PermanentMembershipPolicy.EXPIRES_AT;
        }
        Integer v = key.getDurationValue();
        int mult = (v == null || v <= 0) ? 1 : v;
        String unit = key.getDurationUnit();
        if (StringUtils.hasText(unit)) {
            String u = unit.trim().toUpperCase();
            return PermanentMembershipPolicy.cap(switch (u) {
                case "MIN", "MINUTE", "MINUTES" -> now.plusMinutes(mult);
                case "H", "HOUR", "HOURS" -> now.plusHours(mult);
                case "D", "DAY", "DAYS" -> now.plusDays(mult);
                case "W", "WEEK", "WEEKS" -> now.plusWeeks(mult);
                case "M", "MONTH", "MONTHS" -> now.plusMonths(mult);
                case "QUARTER" -> now.plusMonths(3L * mult);
                case "HALF_YEAR" -> now.plusMonths(6L * mult);
                case "Y", "YEAR", "YEARS" -> now.plusYears(mult);
                default -> now.plusDays(mult);
            });
        }
        // 未写 durationUnit 时按卡密类型推算（与后台创建/批量生成表单一致）
        return PermanentMembershipPolicy.cap(switch (kt) {
            case "DAY" -> now.plusDays(mult);
            case "WEEK" -> now.plusWeeks(mult);
            case "MONTH" -> now.plusMonths(mult);
            case "QUARTER" -> now.plusMonths(3L * mult);
            case "HALF_YEAR" -> now.plusMonths(6L * mult);
            case "YEAR" -> now.plusYears(mult);
            case "CUSTOM" -> {
                if (v == null || v <= 0) {
                    yield PermanentMembershipPolicy.EXPIRES_AT;
                }
                yield now.plusDays(mult);
            }
            default -> {
                if (v == null || v <= 0) {
                    yield PermanentMembershipPolicy.EXPIRES_AT;
                }
                yield now.plusDays(mult);
            }
        });
    }
}
