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
    @MockitoBean org.springframework.security.oauth2.client.registration.ClientRegistrationRepository oauthClients;
    static com.sun.net.httpserver.HttpServer oauthProvider;
    static volatile long oauthGithubId;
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
    final List<Long> registeredUsers = new ArrayList<>();

    @BeforeAll static void isolatedDatabaseOnly() {
        String url = System.getenv("CIPHERGATE_BOOT_JDBC_URL");
        if (url == null || !url.matches("jdbc:mysql://[^/]+/ciphergate_boot_test(?:\\?.*)?"))
            throw new IllegalStateException("Isolated ciphergate_boot_test database required");
    }

    @BeforeAll static void startLocalOAuthProvider() throws Exception {
        oauthProvider=com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1",0),0);
        oauthProvider.createContext("/token", exchange -> {
            byte[] bytes="{\"access_token\":\"test-only-oauth-token\",\"token_type\":\"bearer\",\"expires_in\":300}".getBytes(java.nio.charset.StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(200,bytes.length);
            try(var output=exchange.getResponseBody()){output.write(bytes);}
        });
        oauthProvider.createContext("/user", exchange -> {
            byte[] bytes=("{\"id\":"+oauthGithubId+",\"login\":\"linked-developer\",\"name\":\"Linked developer\",\"email\":\"unverified-provider@example.test\"}").getBytes(java.nio.charset.StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(200,bytes.length);
            try(var output=exchange.getResponseBody()){output.write(bytes);}
        });
        oauthProvider.start();
    }
    @AfterAll static void stopLocalOAuthProvider(){if(oauthProvider!=null)oauthProvider.stop(0);}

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
        String provider="http://127.0.0.1:"+oauthProvider.getAddress().getPort();
        var registration=org.springframework.security.oauth2.client.registration.ClientRegistration.withRegistrationId("github")
                .clientId("test-client").clientSecret("test-only-client-secret")
                .authorizationGrantType(org.springframework.security.oauth2.core.AuthorizationGrantType.AUTHORIZATION_CODE)
                .redirectUri("{baseUrl}/login/oauth2/code/{registrationId}").scope("read:user")
                .authorizationUri(provider+"/authorize").tokenUri(provider+"/token").userInfoUri(provider+"/user").userNameAttributeName("id").build();
        when(oauthClients.findByRegistrationId("github")).thenReturn(registration);
    }

    private void insertUser(long id, String login, String role) {
        jdbc.update("INSERT INTO users(id,github_id,login,password,status,email) VALUES (?,?,?,?,1,?)",
                id, "github-" + login, login, PASSWORD_HASH, "unverified-" + login + "@example.test");
        assertEquals(1, jdbc.update("INSERT INTO user_roles(user_id,role_id) SELECT ?,id FROM roles WHERE role_code=?", id, role));
    }

    @AfterEach void cleanup() throws Exception {
        for (Browser browser : browsers) browser.logout();
        for (Long id : registeredUsers) {
            String registeredEmail=jdbc.queryForObject("SELECT email FROM users WHERE id=?",String.class,id);
            jdbc.update("DELETE FROM portal_verify_code WHERE email=?", registeredEmail);
            jdbc.update("DELETE FROM activity_log WHERE user_id=?", id);
            jdbc.update("DELETE FROM user_membership WHERE user_id=?", id);
            jdbc.update("DELETE FROM users WHERE id=?", id);
        }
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
        String code = deliveredCode(email); assertNotNull(code);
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
        String code = deliveredCode(email); assertNotNull(code);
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

    @Test void emailRegistrationLoginAndRecoveryUseOneOrdinaryAccountWithCsrfAndSingleUseOtp() throws Exception {
        Browser anonymous=browser(); anonymous.csrf();
        assertTrue(body(anonymous.get("/api/auth/email/options")).path("data").path("mailReady").asBoolean());
        Map<String,Object> credentials=Map.of("email",email,"code","123456","password",PASSWORD);
        assertEquals(403,anonymous.post("/api/auth/email/register",credentials,false).statusCode());
        assertEquals(400,anonymous.post("/api/auth/email/register",credentials,true).statusCode());
        var challenge=challenge(anonymous,"developer-register");
        var send=Map.of("email",email,"action","register","challenge",challenge);
        assertEquals(403,anonymous.post("/api/auth/email/send-code",send,false).statusCode());
        assertSuccess(anonymous.post("/api/auth/email/send-code",send,true));
        assertEquals(400,anonymous.post("/api/auth/email/send-code",send,true).statusCode(),"CAPTCHA must be single-use");
        String code=deliveredCode(email); assertNotNull(code);
        assertSuccess(anonymous.post("/api/auth/email/register",Map.of("email",email.toUpperCase(Locale.ROOT),"code",code,"password",PASSWORD),true));
        Long id=jdbc.queryForObject("SELECT user_id FROM developer_email_identity WHERE email=?",Long.class,email); registeredUsers.add(id);
        assertNull(jdbc.queryForObject("SELECT github_id FROM users WHERE id=?",String.class,id));
        assertEquals(List.of("USER"),jdbc.queryForList("SELECT r.role_code FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=?",String.class,id));
        assertEquals(1,jdbc.queryForObject("SELECT COUNT(*) FROM user_membership WHERE user_id=?",Integer.class,id));
        assertEquals(400,anonymous.post("/api/auth/email/register",Map.of("email",email,"code",code,"password",PASSWORD),true).statusCode());
        Browser signedIn=login(email.toUpperCase(Locale.ROOT));
        assertEquals(id,body(signedIn.get("/api/user/info")).path("data").path("id").asLong());
        assertSuccess(signedIn.get("/api/applications")); assertSuccess(signedIn.get("/api/activity/unread/count"));
        var update=signedIn.mutate("PUT","/api/user/profile",Map.of("email","changed@example.test"),true);
        assertEquals(400,body(update).path("code").asInt(),update.body());
        assertEquals(400,anonymous.post("/api/auth/email/recover",Map.of("email",email,"code",code,"password","NewPassword123!"),true).statusCode(),"Registration OTP cannot reset passwords");
        deliveredCodes.remove(email);
        assertSuccess(anonymous.post("/api/auth/email/send-code",Map.of("email",email,"action","recover","challenge",challenge(anonymous,"developer-recover")),true));
        String resetCode=deliveredCode(email);
        var reset=Map.of("email",email,"code",resetCode,"password","NewPassword123!");
        assertSuccess(anonymous.post("/api/auth/email/recover",reset,true));
        assertEquals(403,signedIn.get("/api/applications").statusCode(),"Password changes invalidate earlier password sessions");
        assertEquals(400,anonymous.post("/api/auth/email/recover",reset,true).statusCode());
        assertEquals(401,body(anonymous.post("/api/auth/login",Map.of("login",email,"password",PASSWORD),true)).path("code").asInt());
        assertSuccess(anonymous.post("/api/auth/login",Map.of("login",email,"password","NewPassword123!"),true));
        anonymous.csrf();
        assertEquals(id,body(anonymous.get("/api/user/info")).path("data").path("id").asLong());
    }

    @Test void githubDeveloperCanEnableEmailPasswordLoginWithoutChangingThePlatformUserId() throws Exception {
        Browser admin=login(adminLogin);
        assertSuccess(admin.post("/api/user/email-binding/send-code",Map.of("email",email),true));
        assertSuccess(admin.post("/api/user/email-binding/confirm",Map.of("email",email,"code",deliveredCode(email)),true));
        assertSuccess(admin.post("/api/auth/password-code",Map.of(),true));
        Map<String,Object> password=Map.of("newPassword","NewPassword123!","emailCode",deliveredCode(email));
        assertEquals(403,admin.post("/api/auth/set-password",password,false).statusCode());
        assertSuccess(admin.post("/api/auth/set-password",password,true));
        assertEquals(401,admin.get("/api/applications").statusCode());
        Browser fresh=browser(); fresh.csrf();
        assertSuccess(fresh.post("/api/auth/login",Map.of("login",email,"password","NewPassword123!"),true));
        fresh.csrf();
        assertEquals(adminId,body(fresh.get("/api/user/info")).path("data").path("id").asLong());
        assertEquals("github-"+adminLogin,jdbc.queryForObject("SELECT github_id FROM users WHERE id=?",String.class,adminId));
    }

    @Test void registrationDomainsRequireAdminAndApplyAtSendAndSubmissionWithoutBlockingExistingLogin() throws Exception {
        jdbc.update("UPDATE users SET email_bound_at=NOW() WHERE id IN (?,?)",adminId,normalId);
        Browser admin=login(adminLogin),ordinary=login(normalLogin),anonymous=browser(); anonymous.csrf();
        String key="developer.registration.emailDomains";
        String previous=config.getConfigValue(key);
        try {
            assertEquals(403,ordinary.mutate("PUT","/api/config/developer-registration",Map.of("allowedEmailDomains","qq.com"),true).statusCode());
            assertEquals(403,admin.mutate("PUT","/api/config/developer-registration",Map.of("allowedEmailDomains","qq.com"),false).statusCode());
            assertSuccess(admin.mutate("PUT","/api/config/developer-registration",Map.of("allowedEmailDomains","@QQ.COM,qq.com"),true));
            assertEquals("qq.com",body(admin.get("/api/config/developer-registration")).path("data").path("allowedEmailDomains").asText());
            assertEquals("qq.com",body(anonymous.get("/api/auth/email/options")).path("data").path("allowedEmailDomains").get(0).asText());
            assertEquals(400,anonymous.post("/api/auth/email/send-code",Map.of("email",email,"action","register","challenge",challenge(anonymous,"developer-register")),true).statusCode());
            assertEquals(400,anonymous.post("/api/auth/email/register",Map.of("email",email,"code","123456","password",PASSWORD),true).statusCode());
            verify(mail,never()).sendPlainText(anyString(),anyString(),anyString());
            assertSuccess(admin.get("/api/applications"));
            assertEquals(400,admin.mutate("PUT","/api/config/developer-registration",Map.of("allowedEmailDomains","*.qq.com"),true).statusCode());
        } finally { config.setConfigValue(key,previous==null?"":previous,"开发者注册允许的邮箱后缀",false); }
    }

    @Test void completeOAuthBindingKeepsEmailAccountAssetsAndNormalGithubLoginReusesIt() throws Exception {
        jdbc.update("UPDATE users SET github_id=NULL,email=?,email_bound_at=NOW() WHERE id=?",email,normalId);
        jdbc.update("INSERT INTO developer_email_identity(user_id,email) VALUES (?,?)",normalId,email);
        Browser owner=login(email); oauthGithubId=normalId;
        long count=jdbc.queryForObject("SELECT COUNT(*) FROM users",Long.class);
        assertEquals(403,owner.post("/api/user/github-binding/start",Map.of("currentPassword",PASSWORD),false).statusCode());
        assertEquals(400,owner.post("/api/user/github-binding/start",Map.of("currentPassword","wrong-password"),true).statusCode());
        var begin=owner.post("/api/user/github-binding/start",Map.of("currentPassword",PASSWORD),true);assertSuccess(begin);
        String authorization=body(begin).path("data").path("authorizationUrl").asText();
        var redirect=owner.get(authorization);assertEquals(302,redirect.statusCode(),redirect.body());
        String state=stateFrom(redirect);
        var callback=owner.get("/login/oauth2/code/github?code=test-only-code&state="+java.net.URLEncoder.encode(state,java.nio.charset.StandardCharsets.UTF_8));
        assertEquals(302,callback.statusCode(),callback.body());
        assertTrue(callback.headers().firstValue("location").orElse("").endsWith("/profile?github=linked"));
        assertEquals(Long.toString(normalId),jdbc.queryForObject("SELECT github_id FROM users WHERE id=?",String.class,normalId));
        assertEquals(email,jdbc.queryForObject("SELECT email FROM users WHERE id=?",String.class,normalId),"Unverified provider email must never replace verified login email");
        assertEquals(count,jdbc.queryForObject("SELECT COUNT(*) FROM users",Long.class));
        assertEquals(normalId,body(owner.get("/api/user/info")).path("data").path("id").asLong());
        Browser github=browser();
        var loginRedirect=github.get("/api/oauth2/authorization/github");assertEquals(302,loginRedirect.statusCode());
        var normalLogin=github.get("/login/oauth2/code/github?code=another-test-code&state="+java.net.URLEncoder.encode(stateFrom(loginRedirect),java.nio.charset.StandardCharsets.UTF_8));
        assertEquals(302,normalLogin.statusCode());
        assertEquals(normalId,body(github.get("/api/user/info")).path("data").path("id").asLong());
        assertEquals(count,jdbc.queryForObject("SELECT COUNT(*) FROM users",Long.class));
    }

    @Test void registrationRoleFailureRollsBackUserIdentityMembershipAndOtpConsumption() throws Exception {
        Browser anonymous=browser();anonymous.csrf();
        assertSuccess(anonymous.post("/api/auth/email/send-code",Map.of("email",email,"action","register","challenge",challenge(anonymous,"developer-register")),true));
        var credentials=Map.of("email",email,"code",deliveredCode(email),"password",PASSWORD);
        jdbc.update("UPDATE roles SET status=0 WHERE role_code='USER'");
        try {
            assertEquals(400,anonymous.post("/api/auth/email/register",credentials,true).statusCode());
            assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM users WHERE email=?",Integer.class,email));
            assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM developer_email_identity WHERE email=?",Integer.class,email));
            assertEquals(0,jdbc.queryForObject("SELECT used FROM portal_verify_code WHERE email=? AND purpose='DEV_REGISTER' ORDER BY id DESC LIMIT 1",Integer.class,email));
        } finally { jdbc.update("UPDATE roles SET status=1 WHERE role_code='USER'"); }
        assertSuccess(anonymous.post("/api/auth/email/register",credentials,true));
        registeredUsers.add(jdbc.queryForObject("SELECT user_id FROM developer_email_identity WHERE email=?",Long.class,email));
    }

    @Test void applicationOwnerCanConfigureExactDomainsAndPreviouslyIssuedOtpCannotBypassNewPolicy() throws Exception {
        jdbc.update("UPDATE users SET email_bound_at=NOW() WHERE id=?",adminId);
        Browser admin=login(adminLogin),anonymous=browser();
        long appId=adminId;
        jdbc.update("INSERT INTO application(id,owner_id,app_name,app_key,app_secret,status) VALUES (?,?,'Email policy test',?,'private-test-app-secret',1)",appId,adminId,"email-policy-"+appId);
        try {
            var send=new HashMap<String,Object>(challenge(anonymous,"register-email"));send.put("appId",appId);send.put("email",email);
            assertSuccess(anonymous.post("/api/public/app-user/register/send-email-code",send,false));
            String code=deliveredCode(email);
            assertSuccess(admin.mutate("PUT","/api/applications/"+appId,Map.of("registrationEmailDomains","@QQ.COM,qq.com"),true));
            var options=anonymous.get("/api/public/app-user/register/options/"+appId);assertSuccess(options);
            assertEquals(List.of("qq.com"),json.convertValue(body(options).path("data").path("allowedEmailDomains"),List.class));
            assertFalse(options.body().contains("private-test-app-secret"));
            var rejected=anonymous.post("/api/public/app-user/register/submit",Map.of("appId",appId,"username","domain-account","email",email,"emailCode",code,"password",PASSWORD),false);
            assertEquals(400,body(rejected).path("code").asInt(),rejected.body());
            assertEquals(0,jdbc.queryForObject("SELECT COUNT(*) FROM app_user WHERE app_id=?",Integer.class,appId));
            var invalid=admin.mutate("PUT","/api/applications/"+appId,Map.of("registrationEmailDomains","*.qq.com"),true);
            assertEquals(400,body(invalid).path("code").asInt(),invalid.body());
            assertEquals("qq.com",jdbc.queryForObject("SELECT registration_email_domains FROM application WHERE id=?",String.class,appId));
            assertSuccess(admin.mutate("PUT","/api/applications/"+appId,Map.of("registrationEmailDomains",""),true));
            assertEquals("",jdbc.queryForObject("SELECT registration_email_domains FROM application WHERE id=?",String.class,appId));
        } finally { jdbc.update("DELETE FROM application WHERE id=?",appId); }
    }

    private String stateFrom(HttpResponse<String> response) {
        String query=URI.create(response.headers().firstValue("location").orElseThrow()).getRawQuery();
        return Arrays.stream(query.split("&")).map(value -> value.split("=",2)).filter(parts -> parts[0].equals("state"))
                .map(parts -> java.net.URLDecoder.decode(parts[1],java.nio.charset.StandardCharsets.UTF_8)).findFirst().orElseThrow();
    }

    private Map<String,String> challenge(Browser browser,String purpose) throws Exception {
        var issued=browser.get("/api/public/challenge?purpose="+purpose); assertSuccess(issued);
        String id=body(issued).path("data").path("captchaId").asText();
        String stored=redis.opsForValue().get("public:challenge:"+id); assertNotNull(stored);
        return Map.of("captchaId",id,"captchaCode",stored.substring(stored.lastIndexOf(':')+1));
    }

    private String deliveredCode(String recipient) throws Exception {
        long deadline=System.nanoTime()+java.util.concurrent.TimeUnit.SECONDS.toNanos(5);
        while(System.nanoTime()<deadline) {
            String code=deliveredCodes.get(recipient);
            if(code!=null)return code;
            Thread.sleep(20);
        }
        fail("Verification email was not delivered");return null;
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
            for (String scope : List.of("admin-login-ip", "developer-bind-ip", "developer-email-send-ip", "developer-register-submit-ip", "developer-recover-submit-ip", "public-challenge", "public-developer-register-ip", "public-developer-recover-ip", "all-mail"))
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
