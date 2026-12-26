package com.ayssu.ciphergate.portal.util;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.PlainJWT;
import com.nimbusds.jwt.SignedJWT;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import java.nio.charset.StandardCharsets;
import java.util.Date;

import static org.junit.jupiter.api.Assertions.*;

class PortalJwtUtilTest {
    public static final String TEST_SECRET = "ciphergate-unit-test-secret-for-jwt-only-123456789";
    private final PortalJwtUtil jwt = new PortalJwtUtil(TEST_SECRET, 60_000);

    @Test void missingAndWeakSecretsCannotBePaddedIntoSigningKeys() {
        for (String secret : new String[]{null, "", " ", "1234567890123456789012345678901",
                "CipherGatePortalJwtSecret2026!@#$%^&*()_+AbCdEfGhIjKlMnOpQrStUvWxYz"}) {
            assertThrows(IllegalArgumentException.class, () -> new PortalJwtUtil(secret, 60_000));
        }
    }

    @Test void missingConfigurationFailsDuringBeanCreation() {
        new ApplicationContextRunner().withUserConfiguration(PortalJwtUtil.class).run(context -> {
            assertNotNull(context.getStartupFailure());
            assertTrue(context.getStartupFailure().getMessage().contains("PortalJwtUtil"));
        });
    }

    @Test void nonPositiveExpirationFailsFast() {
        assertThrows(IllegalArgumentException.class, () -> new PortalJwtUtil(TEST_SECRET, 0));
        assertThrows(IllegalArgumentException.class, () -> new PortalJwtUtil(TEST_SECRET, -1));
    }

    @Test void validTokenRoundTripsIdentityAndExpiry() {
        String token = jwt.generateToken(41L, 12L, "member@example.test", "Member");
        assertTrue(jwt.validateToken(token));
        assertEquals(41L, jwt.getUserIdFromToken(token));
        assertEquals(12L, jwt.getAppIdFromToken(token));
        assertEquals("member@example.test", jwt.getEmailFromToken(token));
        assertEquals("Member", jwt.parseToken(token).getClaim("nickname"));
        assertEquals(60_000L, jwt.parseToken(token).getExpirationTime().getTime()
                - jwt.parseToken(token).getIssueTime().getTime());
    }

    @Test void differentServerKeysCannotValidateEachOthersTokens() {
        var other = new PortalJwtUtil("another-server-independent-signing-secret-123456789", 60_000);
        assertFalse(other.validateToken(jwt.generateToken(41L, 12L, "member@example.test", "Member")));
    }

    @Test void tamperingMalformedAndUnsignedTokensAreRejected() {
        String token = jwt.generateToken(41L, 12L, "member@example.test", "Member");
        String[] parts = token.split("\\.");
        String replacement = java.util.Base64.getUrlEncoder().withoutPadding()
                .encodeToString("{\"sub\":\"1\",\"appId\":1}".getBytes(StandardCharsets.UTF_8));
        assertFalse(jwt.validateToken(parts[0] + "." + replacement + "." + parts[2]));
        assertFalse(jwt.validateToken("not-a-jwt"));
        assertFalse(jwt.validateToken(new PlainJWT(new JWTClaimsSet.Builder().subject("1").build()).serialize()));
    }

    @Test void expiredTokenCannotAuthenticate() throws Exception {
        SignedJWT expired = new SignedJWT(new JWSHeader(JWSAlgorithm.HS384),
                new JWTClaimsSet.Builder().subject("41").claim("appId", 12L)
                        .issueTime(new Date(0)).expirationTime(new Date(1000)).build());
        expired.sign(new MACSigner(TEST_SECRET.getBytes(StandardCharsets.UTF_8)));
        assertFalse(jwt.validateToken(expired.serialize()));
    }
}
