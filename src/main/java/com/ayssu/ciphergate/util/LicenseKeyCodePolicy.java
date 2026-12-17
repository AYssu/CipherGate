package com.ayssu.ciphergate.util;

import java.util.regex.Pattern;

/** Values remain opaque data: callers must use bound SQL parameters and escaped output. */
public final class LicenseKeyCodePolicy {
    public static final int MAX_LENGTH = 64;
    private static final Pattern CHARACTERS = Pattern.compile("[\\p{L}\\p{N}\\p{P}\\p{S}]+");
    private LicenseKeyCodePolicy() {}

    public static String normalize(String value) {
        if (value == null) return "";
        if (value.codePoints().anyMatch(cp -> Character.isISOControl(cp) || Character.getType(cp) == Character.FORMAT)) {
            throw new IllegalArgumentException("卡密不能包含换行或不可见字符");
        }
        // Preserve non-ASCII characters exactly; retain existing ASCII case-insensitive behavior.
        String trimmed = value.trim();
        var result = new StringBuilder(trimmed.length());
        trimmed.codePoints().forEach(cp -> result.appendCodePoint(cp >= 'a' && cp <= 'z' ? cp - 32 : cp));
        return result.toString();
    }

    public static int length(String value) { return value.codePointCount(0, value.length()); }

    /** Old imports could contain short keys; lookup must not apply the new creation minimum. */
    public static String forLookup(String value) { return require(normalize(value), 1, MAX_LENGTH); }

    public static String mask(String value) {
        if (value == null || value.isEmpty()) return "";
        int length = length(value);
        int prefix = length <= 8 ? Math.min(2, length) : 4;
        return value.substring(0, value.offsetByCodePoints(0, prefix)) + "****"
                + (length <= 8 ? "" : value.substring(value.offsetByCodePoints(0, length - 4)));
    }

    public static String require(String value, int min, int max) {
        if (value == null || !CHARACTERS.matcher(value).matches()) {
            throw new IllegalArgumentException("卡密支持中文、字母、数字和常用符号，不能包含空格、换行或不可见字符");
        }
        int length = length(value);
        if (length < min || length > max) {
            throw new IllegalArgumentException("卡密长度须为 " + min + "–" + max + " 个字符");
        }
        return value;
    }
}
