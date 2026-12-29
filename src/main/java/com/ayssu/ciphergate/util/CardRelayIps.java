package com.ayssu.ciphergate.util;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Arrays;
import java.util.LinkedHashSet;

public final class CardRelayIps {
    private CardRelayIps() {}

    public static String normalize(String input) {
        if (input == null || input.isBlank()) return "";
        if (input.length() > 1024) throw new IllegalArgumentException("出口 IP 列表过长");
        var addresses = new LinkedHashSet<String>();
        for (String value : input.trim().split("[\\s,，]+")) {
            String address = literal(value);
            if (address == null) throw new IllegalArgumentException("请填写完整的 IPv4 或 IPv6 地址");
            addresses.add(address);
        }
        if (addresses.size() > 10) throw new IllegalArgumentException("最多配置 10 个出口 IP");
        return String.join(",", addresses);
    }

    public static boolean matches(String configured, String source) {
        if (configured == null || configured.isBlank()) return false;
        String address = literal(source);
        return address != null && Arrays.asList(configured.split(",")).contains(address);
    }

    private static String literal(String value) {
        if (value == null || value.length() > 45) return null;
        if (!value.matches("(?:[0-9]{1,3}\\.){3}[0-9]{1,3}")
                && !(value.contains(":") && value.matches("[0-9a-fA-F:.]+"))) return null;
        try {
            return InetAddress.getByName(value).getHostAddress();
        } catch (UnknownHostException invalid) {
            return null;
        }
    }
}
