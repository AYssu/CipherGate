package com.ayssu.ciphergate;

import com.ayssu.ciphergate.service.MinioObjectService;
import com.ayssu.ciphergate.service.PublicAbuseGuard;
import com.ayssu.ciphergate.service.SystemConfigService;
import com.ayssu.ciphergate.service.mail.SystemSmtpMailService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Real HTTP/session/CSRF, MySQL OTP consumption and Redis limits. No external GitHub or SMTP calls. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"spring.data.redis.database=13", "app.session.cookie-secure=false"})
@ActiveProfiles("test")
@Tag("integration")
class DeveloperEmailBindingHttpIntegrationTest {
    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;
    @Autowired SystemConfigService config;
    @MockitoBean SystemSmtpMailService mail;
    @MockitoBean MinioObjectService objects;
    final ObjectMapper json = new ObjectMapper();
    final List<Browser> browsers = new ArrayList<>();
    final Map<String, String> deliveredCodes = new ConcurrentHashMap<>();
    static final String PASSWORD = "BindingAcceptance123!";
    static final String PASSWORD_HASH = new BCryptPasswordEncoder().encode(PASSWORD);
    static final String SMTP_KEYS = "('email.smtp.host','email.smtp.port','email.smtp.username','email.smtp.password','email.from','email.enabled')";
    long adminId, normalId;
    String adminLogin, normalLogin, email;
    List<Map<String, Object>> previousSmtp;
    boolean smtpChanged;

    @BeforeAll static void isolatedDatabaseOnly() {
        String url = System.getenv("CIPHERGATE_BOOT_JDBC_URL");
        if (url == null || !url.matches("jdbc:mysql://[^/]+/ciphergate_boot_test(?:\\?.*)?"))
            throw new IllegalStateException("Isolated ciphergate_boot_test database required");
    }

    @BeforeEach void fixture() {
        resetSourceCounters();
        String fixture = "devbind_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        adminId = 4_000_000_000_000L + Math.floorMod(UUID.randomUUID().getMostSignificantBits(), 1_000_000_000_000L);
        normalId = adminId + 1;
        adminLogin = fixture + "a"; normalLogin = fixture + "b"; email = fixture + "@example.test";
        insertUser(adminId, adminLogin, "SUPER_ADMIN");
        insertUser(normalId, normalLogin, "USER");
        previousSmtp = jdbc.queryForList("SELECT * FROM system_config WHERE config_key IN " + SMTP_KEYS);
        when(mail.isMailEnabledAndConfigured()).thenReturn(true);
        doAnswer(invocation -> {
            String recipient = invocation.getArgument(0), body = invocation.getArgument(2);
            var matcher = Pattern.compile("\\b([0-9]{6})\\b").matcher(body);
            assertTrue(matcher.find(), "OTP mail must contain a six-digit verification code");
            deliveredCodes.put(recipient, matcher.group(1)); return null;
        }).when(mail).sendPlainText(anyString(), anyString(), anyString());
    }

    private void insertUser(long id, String login, String role) {
        jdbc.update("INSERT INTO users(id,github_id,login,password,status,email) VALUES (?,?,?,?,1,?)",
                id, "github-" + login, login, PASSWORD_HASH, "unverified-" + login + "@example.test");
        assertEquals(1, jdbc.update("INSERT INTO user_roles(user_id,role_id) SELECT ?,id FROM roles WHERE role_code=?", id, role));
    }

    @AfterEach void cleanup() throws Exception {
        for (Browser browser : browsers) browser.logout();
        if (adminId == 0) return;
        var otpIds = jdbc.queryForList("SELECT id FROM portal_verify_code WHERE purpose IN (?,?)", Long.class,
                purpose(adminId), purpose(normalId));
        var keys = new ArrayList<String>();
        for (Long id : otpIds) keys.add("abuse:portal-otp-attempt:" + PublicAbuseGuard.digest(id.toString()));
        for (long id : List.of(adminId, normalId)) {
            keys.add("abuse:developer-bind-user:" + PublicAbuseGuard.digest(Long.toString(id)));
            keys.add("portal:otp:send:" + PublicAbuseGuard.digest(purpose(id) + ":" + email));
        }
        keys.add("abuse:portal-mail-email:" + PublicAbuseGuard.digest(email));
        for (String login : List.of(adminLogin, normalLogin))
            keys.add("admin:login:fail:" + PublicAbuseGuard.digest("account:" + login));
        redis.delete(keys);
        jdbc.update("DELETE FROM portal_verify_code WHERE purpose IN (?,?)", purpose(adminId), purpose(normalId));
        jdbc.update("DELETE FROM activity_log WHERE user_id IN (?,?)", adminId, normalId);
        jdbc.update("DELETE FROM user_membership WHERE user_id IN (?,?)", adminId, normalId);
        jdbc.update("DELETE FROM users WHERE id IN (?,?)", adminId, normalId);
        if (smtpChanged) {
            jdbc.update("DELETE FROM system_config WHERE config_key IN " + SMTP_KEYS);
            for (var row : previousSmtp)
                jdbc.update("INSERT INTO system_config(id,config_key,config_value,description,is_encrypted,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
                        row.get("id"), row.get("config_key"), row.get("config_value"), row.get("description"), row.get("is_encrypted"), row.get("created_at"), row.get("updated_at"));
            config.refreshCache();
        }
        resetSourceCounters();
    }

    @Test void unboundGithubPasswordLoginIsSuccessfulButBusinessAndLegacyProfileRemainBlocked() throws Exception {
        Browser admin = login(adminLogin);
        JsonNode info = body(admin.get("/api/user/info"));
        assertTrue(info.path("data").path("emailBindingRequired").asBoolean());
        for (String endpoint : List.of("/api/applications", "/user/profile")) {
            var response = admin.get(endpoint);
            assertEquals(403, response.statusCode());
            assertEquals("EMAIL_BINDING_REQUIRED", body(response).path("reason").asText());
        }
        var profile = admin.mutate("PUT", "/api/user/profile", Map.of("name", "Forbidden edit"), true);
        assertEquals(403, profile.statusCode());
        assertEquals("EMAIL_BINDING_REQUIRED", body(profile).path("reason").asText());
        verify(mail, never()).sendPlainText(anyString(), anyString(), anyString());
    }

    @Test void csrfAndCorrectSingleUseOtpAreRequiredBeforeTheSessionCanUseBusinessApis() throws Exception {
        Browser admin = login(adminLogin);
        assertEquals(403, admin.post("/api/user/email-binding/send-code", Map.of("email", email), false).statusCode());
        verify(mail, never()).sendPlainText(anyString(), anyString(), anyString());
        assertSuccess(admin.post("/api/user/email-binding/send-code", Map.of("email", email), true));
        String code = deliveredCodes.get(email); assertNotNull(code);
        assertEquals(403, admin.post("/api/user/email-binding/confirm", Map.of("email", email, "code", code), false).statusCode());
        String wrong = "000000".equals(code) ? "000001" : "000000";
        assertEquals(400, admin.post("/api/user/email-binding/confirm", Map.of("email", email, "code", wrong), true).statusCode());
        assertNull(boundAt(adminId));
        assertSuccess(admin.post("/api/user/email-binding/confirm", Map.of("email", email.toUpperCase(Locale.ROOT), "code", code), true));
        assertEquals(email, jdbc.queryForObject("SELECT email FROM users WHERE id=?", String.class, adminId));
        assertNotNull(boundAt(adminId));
        assertFalse(body(admin.get("/api/user/info")).path("data").path("emailBindingRequired").asBoolean());
        assertSuccess(admin.get("/api/applications"));
        assertSuccess(admin.get("/user/profile"));
        assertEquals(400, admin.post("/api/user/email-binding/confirm", Map.of("email", email, "code", code), true).statusCode());
    }

    @Test void anotherLoggedInAccountCannotConsumeOrReuseTheFirstAccountsChallenge() throws Exception {
        Browser admin = login(adminLogin), other = login(normalLogin);
        assertSuccess(admin.post("/api/user/email-binding/send-code", Map.of("email", email), true));
        String code = deliveredCodes.get(email); assertNotNull(code);
        assertEquals(400, other.post("/api/user/email-binding/confirm", Map.of("email", email, "code", code), true).statusCode());
        assertNull(boundAt(adminId)); assertNull(boundAt(normalId));
        assertSuccess(admin.post("/api/user/email-binding/confirm", Map.of("email", email, "code", code), true));
        assertNotNull(boundAt(adminId)); assertNull(boundAt(normalId));
        assertEquals(400, other.post("/api/user/email-binding/confirm", Map.of("email", email, "code", code), true).statusCode());
    }

    @Test void bootstrapSmtpSetupRequiresSuperAdministratorAuthenticationAndCsrf() throws Exception {
        Browser anonymous = browser(); anonymous.csrf();
        assertEquals(401, anonymous.get("/api/user/email-binding/options").statusCode());
        assertEquals(401, anonymous.post("/api/user/email-binding/mail-setup", setup(), true).statusCode());
        Browser ordinary = login(normalLogin);
        assertFalse(body(ordinary.get("/api/user/email-binding/options")).path("data").path("canConfigureMail").asBoolean());
        assertEquals(403, ordinary.post("/api/user/email-binding/mail-setup", setup(), true).statusCode());
        Browser admin = login(adminLogin);
        assertTrue(body(admin.get("/api/user/email-binding/options")).path("data").path("canConfigureMail").asBoolean());
        assertEquals(403, admin.post("/api/user/email-binding/mail-setup", setup(), false).statusCode());
        smtpChanged = true;
        var response = admin.post("/api/user/email-binding/mail-setup", setup(), true);
        assertSuccess(response);
        assertFalse(response.body().contains("test-only-smtp-secret"));
        assertEquals("smtp.example.test", config.getConfigValue("email.smtp.host"));
        assertEquals("465", config.getConfigValue("email.smtp.port"));
        assertEquals("true", config.getConfigValue("email.enabled"));
        verify(mail, never()).sendPlainText(anyString(), anyString(), anyString());
    }

    @Test void quotaProductHttpRejectsFractionalOrOverflowIntegersWithoutCreatingAnything() throws Exception {
        jdbc.update("UPDATE users SET email_bound_at=NOW() WHERE id=?", adminId);
        Browser admin = login(adminLogin);
        String code = "HTTP_EXACT_" + adminId;
        Map<String,Object> product = new HashMap<>(Map.of("productCode",code,"productName","HTTP integer test",
                "productType","USER_REGISTER_QUOTA","price",29L,"quotaValue",100L,"status",1));
        try {
            for (String field : List.of("price","quotaValue")) {
                Object previous = product.get(field);
                for (Object invalid : List.of(0L, -1L, Long.MAX_VALUE, new java.math.BigDecimal("0.29"), new java.math.BigDecimal("1.29"), new java.math.BigInteger("9223372036854775808"))) {
                    product.put(field,invalid);
                    var rejected = admin.post("/api/quota-products",product,true);
                    assertEquals(400,rejected.statusCode(),rejected.body());
                    assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM quota_product WHERE product_code=?",Integer.class,code));
                }
                product.put(field,previous);
            }
            assertSuccess(admin.post("/api/quota-products",product,true));
            assertEquals(29,jdbc.queryForObject("SELECT price FROM quota_product WHERE product_code=?",Long.class,code));
            assertEquals(100,jdbc.queryForObject("SELECT quota_value FROM quota_product WHERE product_code=?",Long.class,code));
        } finally { jdbc.update("DELETE FROM quota_product WHERE product_code=?",code); }
    }

    private Map<String, Object> setup() {
        return Map.of("smtpHost", "smtp.example.test", "smtpPort", 465, "smtpUsername", "mailer@example.test",
                "smtpPassword", "test-only-smtp-secret", "fromEmail", "mailer@example.test");
    }
    private Browser browser() { var browser = new Browser(); browsers.add(browser); return browser; }
    private Browser login(String login) throws Exception {
        Browser browser = browser(); browser.csrf();
        assertSuccess(browser.post("/api/auth/login", Map.of("login", login, "password", PASSWORD), true));
        browser.csrf();
        return browser;
    }
    private Object boundAt(long id) { return jdbc.queryForObject("SELECT email_bound_at FROM users WHERE id=?", Object.class, id); }
    private static String purpose(long id) { return "DEV_EMAIL_BIND:" + id; }
    private JsonNode body(HttpResponse<String> response) throws Exception { return json.readTree(response.body()); }
    private void assertSuccess(HttpResponse<String> response) throws Exception {
        assertEquals(200, response.statusCode(), response.body());
        assertEquals(200, body(response).path("code").asInt(), response.body());
    }
    private void resetSourceCounters() {
        var keys = new ArrayList<String>();
        for (String ip : List.of("127.0.0.1", "::1", "0:0:0:0:0:0:0:1")) {
            for (String scope : List.of("admin-login-ip", "developer-bind-ip"))
                keys.add("abuse:" + scope + ":" + PublicAbuseGuard.digest(ip));
            keys.add("admin:login:fail:" + PublicAbuseGuard.digest("ip:" + ip));
        }
        redis.delete(keys);
    }

    private class Browser {
        final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
        final HttpClient client = HttpClient.newBuilder().cookieHandler(cookies).build();
        String token, header;
        HttpResponse<String> get(String path) throws Exception {
            return client.send(HttpRequest.newBuilder(uri(path)).GET().build(), HttpResponse.BodyHandlers.ofString());
        }
        void csrf() throws Exception {
            var response = get("/api/csrf"); assertEquals(200, response.statusCode());
            JsonNode value = body(response); token = value.path("token").asText(); header = value.path("headerName").asText();
            assertFalse(token.isBlank()); assertFalse(header.isBlank());
        }
        HttpResponse<String> post(String path, Object value, boolean withCsrf) throws Exception {
            return mutate("POST", path, value, withCsrf);
        }
        HttpResponse<String> mutate(String method, String path, Object value, boolean withCsrf) throws Exception {
            var request = HttpRequest.newBuilder(uri(path)).header("Content-Type", "application/json");
            if (withCsrf) request.header(header, token);
            return client.send(request.method(method, HttpRequest.BodyPublishers.ofString(json.writeValueAsString(value))).build(), HttpResponse.BodyHandlers.ofString());
        }
        void logout() throws Exception {
            csrf(); post("/logout", Map.of(), true);
        }
        URI uri(String path) { return URI.create("http://127.0.0.1:" + port + path); }
    }
}
