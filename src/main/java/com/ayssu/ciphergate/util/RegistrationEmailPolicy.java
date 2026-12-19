package com.ayssu.ciphergate.util;

import com.ayssu.ciphergate.service.DeveloperEmailIdentityService;
import java.net.IDN;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;

/** Exact mailbox domains only: no user supplied regular expressions or suffix ambiguity. */
public final class RegistrationEmailPolicy {
    private RegistrationEmailPolicy() { }
    public static List<String> domains(String value) {
        if (value == null || value.isBlank()) return List.of();
        if (value.length() > 4000) throw new IllegalArgumentException("邮箱后缀配置过长");
        var result = new LinkedHashSet<String>();
        for (String part : value.trim().split("[\\s,，;；]+")) {
            String domain = part.startsWith("@") ? part.substring(1) : part;
            try { domain = IDN.toASCII(domain, IDN.USE_STD3_ASCII_RULES).toLowerCase(Locale.ROOT); }
            catch (IllegalArgumentException ex) { throw new IllegalArgumentException("邮箱后缀格式无效，请填写 qq.com 这样的完整域名"); }
            if (domain.length() > 253 || !domain.matches("[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+"))
                throw new IllegalArgumentException("邮箱后缀格式无效，请填写 qq.com 这样的完整域名");
            result.add(domain);
        }
        if (result.size() > 100) throw new IllegalArgumentException("最多允许配置100个邮箱后缀");
        return List.copyOf(result);
    }
    public static String normalize(String value) { return String.join("\n", domains(value)); }
    public static void requireAllowed(String email, String policy) {
        String normalized = DeveloperEmailIdentityService.normalize(email);
        var allowed = domains(policy);
        String domain = normalized.substring(normalized.lastIndexOf('@') + 1);
        try { domain = IDN.toASCII(domain, IDN.USE_STD3_ASCII_RULES).toLowerCase(Locale.ROOT); }
        catch (IllegalArgumentException ex) { throw new IllegalArgumentException("请输入有效邮箱"); }
        if (!allowed.isEmpty() && !allowed.contains(domain))
            throw new IllegalArgumentException("请使用允许的邮箱后缀：" + String.join("、", allowed));
    }
}
