package com.ayssu.ciphergate.portal.util;

import com.ayssu.ciphergate.entity.AppUser;
import com.nimbusds.jose.JOSEException;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jose.crypto.MACVerifier;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import java.text.ParseException;
import java.util.List;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.Date;
import java.util.HashMap;
import java.util.Map;

@Slf4j
@Component
public class PortalJwtUtil {

    private final byte[] signingKey;
    private final JWSAlgorithm algorithm;
    private final long expirationMs;

    public PortalJwtUtil(@Value("${portal.jwt.secret:}") String secret,
                         @Value("${portal.jwt.expiration:86400000}") long expirationMs) {
        if (secret == null || secret.isBlank()
                || secret.getBytes(StandardCharsets.UTF_8).length < 32
                || secret.strip().equals("CipherGatePortalJwtSecret2026!@#$%^&*()_+AbCdEfGhIjKlMnOpQrStUvWxYz")) {
            throw new IllegalArgumentException("PORTAL_JWT_SECRET must be an independent secret of at least 32 UTF-8 bytes; the historical default is forbidden");
        }
        if (expirationMs <= 0) {
            throw new IllegalArgumentException("portal.jwt.expiration must be positive");
        }
        this.signingKey = secret.getBytes(StandardCharsets.UTF_8);
        this.algorithm = signingKey.length >= 64 ? JWSAlgorithm.HS512
                : signingKey.length >= 48 ? JWSAlgorithm.HS384 : JWSAlgorithm.HS256;
        this.expirationMs = expirationMs;
    }

    public String generateToken(Long appUserId, Long appId, String email, String nickname) {
        Map<String, Object> claims = new HashMap<>();
        claims.put("appId", appId);
        claims.put("email", email);
        claims.put("nickname", nickname);

        return issue(appUserId, claims, expirationMs);
    }

    /** Fingerprint revokes sessions immediately after a credential/email change, without storing hashes in JWTs. */
    public String credentialStamp(AppUser user) {
        try {
            javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(signingKey, "HmacSHA256"));
            return java.util.HexFormat.of().formatHex(mac.doFinal((user.getId() + ":" + user.getAppId() + ":" + user.getEmail() + ":" + user.getPassword()).getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.GeneralSecurityException e) { throw new IllegalStateException(e); }
    }

    public String generateSessionToken(AppUser user) {
        return issue(user.getId(), Map.of("appId", user.getAppId(), "email", user.getEmail(),
            "nickname", user.getNickname() == null ? "" : user.getNickname(), "purpose", "SESSION", "credential", credentialStamp(user)), expirationMs);
    }

    public String generateSelectionToken(String email, List<AppUser> verifiedUsers) {
        Map<String, String> grants = new HashMap<>();
        for (AppUser user : verifiedUsers) grants.put(user.getId().toString(), credentialStamp(user));
        return issue(0L, Map.of("appId", 0L, "email", email, "purpose", "SELECT_APP", "grants", grants), Math.min(expirationMs, 300_000));
    }

    private String issue(Long userId, Map<String, ?> claims, long lifetime) {
        Date now = new Date();
        JWTClaimsSet.Builder builder = new JWTClaimsSet.Builder()
                .subject(userId.toString()).issueTime(now).expirationTime(new Date(now.getTime() + lifetime));
        claims.forEach(builder::claim);
        SignedJWT jwt = new SignedJWT(new JWSHeader(algorithm), builder.build());
        try {
            jwt.sign(new MACSigner(signingKey));
            return jwt.serialize();
        } catch (JOSEException e) {
            throw new IllegalStateException("Unable to sign portal JWT", e);
        }
    }

    public JWTClaimsSet parseToken(String token) {
        try {
            SignedJWT jwt = SignedJWT.parse(token);
            if (!algorithm.equals(jwt.getHeader().getAlgorithm()) || !jwt.verify(new MACVerifier(signingKey))) {
                throw new IllegalArgumentException("Invalid portal JWT signature");
            }
            JWTClaimsSet claims = jwt.getJWTClaimsSet();
            Date now = new Date();
            if (claims.getExpirationTime() == null || !claims.getExpirationTime().after(now)
                    || (claims.getNotBeforeTime() != null && claims.getNotBeforeTime().after(now))) {
                throw new IllegalArgumentException("Portal JWT is outside its validity period");
            }
            return claims;
        } catch (ParseException | JOSEException e) {
            throw new IllegalArgumentException("Invalid portal JWT", e);
        }
    }

    public Long getUserIdFromToken(String token) {
        JWTClaimsSet claims = parseToken(token);
        return Long.parseLong(claims.getSubject());
    }

    public Long getAppIdFromToken(String token) {
        JWTClaimsSet claims = parseToken(token);
        return ((Number) claims.getClaim("appId")).longValue();
    }

    public String getEmailFromToken(String token) {
        JWTClaimsSet claims = parseToken(token);
        return (String) claims.getClaim("email");
    }

    public boolean validateToken(String token) {
        try {
            parseToken(token);
            return true;
        } catch (Exception e) {
            log.debug("Portal JWT token invalid");
            return false;
        }
    }
}
