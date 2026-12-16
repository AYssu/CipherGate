package com.ayssu.ciphergate.aspect;

import com.ayssu.ciphergate.annotation.IdempotentOperation;
import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.controller.LicenseKeyController;
import com.ayssu.ciphergate.dto.*;
import com.ayssu.ciphergate.entity.LicenseKey;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.service.LicenseKeyService;
import com.ayssu.ciphergate.service.UserService;
import com.ayssu.ciphergate.service.impl.AppUserServiceImpl;
import com.ayssu.ciphergate.service.impl.LicenseKeyServiceImpl;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.aop.aspectj.annotation.AspectJProxyFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Real AOP + InnoDB transactions; only the operation test database may be reset. */
@Tag("integration")
@EnabledIfEnvironmentVariable(named = "CIPHERGATE_MIGRATION_JDBC_URL", matches = ".+")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class OperationIdempotencyMysqlTest {
    private JdbcTemplate jdbc;
    private DataSourceTransactionManager transactions;
    private final ObjectMapper json = new ObjectMapper().findAndRegisterModules();
    private LicenseKeyService business;
    private LicenseKeyServiceImpl permissionBridge;
    private UserService users;
    private LicenseKeyController controller;
    private OperationIdempotencyAspect aspect;
    private AtomicInteger executions;
    private static final long ACTOR = 710001L, APP = 44L, RECORD = 7L;

    @BeforeAll void isolatedDatabase() throws Exception {
        String configured = System.getenv("CIPHERGATE_MIGRATION_JDBC_URL");
        if (!configured.matches("jdbc:mysql://[^/]+/ciphergate_(?:migration|operation)_test(?:\\?.*)?"))
            throw new IllegalArgumentException("An isolated migration/operation database URL is required");
        String url = configured.replaceFirst("/ciphergate_migration_test(?=\\?|$)", "/ciphergate_operation_test");
        if (!url.matches("jdbc:mysql://[^/]+/ciphergate_operation_test(?:\\?.*)?"))
            throw new IllegalArgumentException("Only ciphergate_operation_test may be modified");
        var dataSource = new DriverManagerDataSource(url,
                System.getenv().getOrDefault("CIPHERGATE_MIGRATION_JDBC_USER", "root"),
                System.getenv().getOrDefault("CIPHERGATE_MIGRATION_JDBC_PASSWORD", ""));
        jdbc = new JdbcTemplate(dataSource);
        try (var connection = dataSource.getConnection(); var statement = connection.createStatement()) {
            statement.execute("SET FOREIGN_KEY_CHECKS=0");
            for (String table : jdbc.queryForList("SHOW TABLES", String.class))
                statement.execute("DROP TABLE `" + table.replace("`", "``") + "`");
            statement.execute("SET FOREIGN_KEY_CHECKS=1");
        }
        Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate();
        jdbc.execute("CREATE TABLE operation_test_effect(target_id BIGINT PRIMARY KEY, amount BIGINT NOT NULL) ENGINE=InnoDB");
        transactions = new DataSourceTransactionManager(dataSource);
    }

    @BeforeEach void fixtures() {
        jdbc.update("DELETE FROM financial_operation_receipt");
        jdbc.update("DELETE FROM operation_test_effect");
        business = mock(LicenseKeyService.class);
        permissionBridge = mock(LicenseKeyServiceImpl.class);
        users = mock(UserService.class);
        executions = new AtomicInteger();
        aspect = new OperationIdempotencyAspect(jdbc, json, transactions,
                provider(mock(AppUserServiceImpl.class)), provider(permissionBridge), provider(users));
        controller = advised(new LicenseKeyController(business, users, json));
        when(business.createLicenseKey(any(LicenseKeyDTO.class), anyLong())).thenAnswer(call -> {
            LicenseKeyDTO dto = call.getArgument(0);
            executions.incrementAndGet();
            credit(dto.getDurationValue());
            return key(dto.getDurationValue());
        });
    }

    @AfterEach void clearThreadIdentity() {
        RequestContextHolder.resetRequestAttributes();
        SecurityContextHolder.clearContext();
    }

    @SuppressWarnings("unchecked") private static <T> ObjectProvider<T> provider(T instance) {
        ObjectProvider<T> provider = mock(ObjectProvider.class);
        when(provider.getObject()).thenReturn(instance);
        return provider;
    }

    @SuppressWarnings("unchecked") private <T> T advised(T target) {
        var proxy = new AspectJProxyFactory(target);
        proxy.setProxyTargetClass(true);
        proxy.addAspect(aspect);
        return (T) proxy.getProxy();
    }

    private void credit(int amount) {
        jdbc.update("INSERT INTO operation_test_effect(target_id,amount) VALUES (?,?) ON DUPLICATE KEY UPDATE amount=amount+?", RECORD, amount, amount);
    }

    private LicenseKey key(int duration) {
        var key = new LicenseKey();key.setId(RECORD);key.setAppId(APP);key.setKeyCode("TESTONLYKEY");key.setDurationValue(duration);
        return key;
    }

    private LicenseKeyDTO payload(int duration) {
        var dto = new LicenseKeyDTO();dto.setAppId(APP);dto.setKeyType("DAY");dto.setDurationValue(duration);
        return dto;
    }

    private long credited() {
        return jdbc.queryForObject("SELECT COALESCE(SUM(amount),0) FROM operation_test_effect", Long.class);
    }

    private int receipts() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM financial_operation_receipt", Integer.class);
    }

    private <T> T request(String path, String requestKey, boolean oauth, Supplier<T> action) {
        var request = new MockHttpServletRequest("POST", path);
        if (requestKey != null) request.addHeader("Idempotency-Key", requestKey);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        if (oauth) {
            var principal = new DefaultOAuth2User(List.of(), Map.of("id", "github-710001", "login", "test-owner"), "id");
            SecurityContextHolder.getContext().setAuthentication(new OAuth2AuthenticationToken(principal, List.of(), "github"));
        } else {
            var actor = new User();actor.setId(ACTOR);
            SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(actor, "", List.of()));
        }
        try { return action.get(); }
        finally { RequestContextHolder.resetRequestAttributes();SecurityContextHolder.clearContext(); }
    }

    private Result<LicenseKey> create(String key, int duration) {
        return request("/api/licenses", key, false, () -> controller.createLicenseKey(payload(duration)));
    }

    private <T> List<T> concurrent(Callable<T> left, Callable<T> right) throws Exception {
        var start = new CountDownLatch(1);
        var ready = new CountDownLatch(2);
        var pool = Executors.newFixedThreadPool(2);
        try {
            var pending = new ArrayList<Future<T>>();
            for (Callable<T> call : List.of(left, right)) pending.add(pool.submit(() -> { ready.countDown();start.await();return call.call(); }));
            assertTrue(ready.await(10, TimeUnit.SECONDS));start.countDown();
            return List.of(pending.get(0).get(20, TimeUnit.SECONDS), pending.get(1).get(20, TimeUnit.SECONDS));
        } finally { pool.shutdownNow(); }
    }

    @Test void concurrentSameReceiptCommitsOneMutationAndReplaysTheTypedResult() throws Exception {
        var results = concurrent(() -> create("same_receipt_key_0001", 29), () -> create("same_receipt_key_0001", 29));
        assertEquals(1, executions.get());assertEquals(29, credited());assertEquals(1, receipts());
        for (var result : results) {
            assertTrue(result.getSuccess());assertInstanceOf(LicenseKey.class, result.getData());assertEquals(RECORD, result.getData().getId());
        }
        verify(permissionBridge).assertOperationReplayPermission(APP, List.of(RECORD), ACTOR, true);
        assertNotNull(jdbc.queryForObject("SELECT result_json FROM financial_operation_receipt", String.class));
    }

    @Test void concurrentDifferentKeysAccumulateBothChangesAndKeepSeparateReceipts() throws Exception {
        var results = concurrent(() -> create("independent_key_00001", 29), () -> create("independent_key_00002", 29));
        assertTrue(results.stream().allMatch(result -> Boolean.TRUE.equals(result.getSuccess())));
        assertEquals(2, executions.get());assertEquals(58, credited());assertEquals(2, receipts());
        verifyNoInteractions(permissionBridge);
    }

    @Test void changedPayloadCannotReuseAnExistingSuccessfulReceipt() {
        assertTrue(create("changed_payload_key_1", 29).getSuccess());
        assertThrows(IllegalArgumentException.class, () -> create("changed_payload_key_1", 30));
        assertEquals(1, executions.get());assertEquals(29, credited());assertEquals(1, receipts());
    }

    @Test void controllerFailureResultRollsBackBothEffectAndReceiptAndCanRetry() {
        doAnswer(call -> {
            executions.incrementAndGet();credit(29);throw new IllegalStateException("test storage failure");
        }).when(business).createLicenseKey(any(LicenseKeyDTO.class), anyLong());
        Result<LicenseKey> failed = create("failed_business_key_1", 29);
        assertFalse(failed.getSuccess());assertEquals(0, credited());assertEquals(0, receipts());
        doAnswer(call -> {
            executions.incrementAndGet();credit(29);return key(29);
        }).when(business).createLicenseKey(any(LicenseKeyDTO.class), anyLong());
        assertTrue(create("failed_business_key_1", 29).getSuccess());
        assertEquals(2, executions.get());assertEquals(29, credited());assertEquals(1, receipts());
    }

    @Test void escapingExceptionRollsBackTheMutationAndUnfinishedReceipt() {
        ThrowingBoundary boundary = advised(new ThrowingBoundary(jdbc));
        assertThrows(IllegalStateException.class, () -> request("/test/escaping-failure", "retry-operation-escaping-1", false, boundary::fail));
        assertEquals(0, credited());assertEquals(0, receipts());
    }

    @Test void nestedImportFailureItemsSurviveDatabaseReceiptSerializationAndReplay() throws Exception {
        when(business.importLicenseKeys(any(byte[].class), eq(APP), eq(ACTOR))).thenAnswer(call -> {
            executions.incrementAndGet();credit(1);
            var result = new LicenseImportResult();result.setTotalRows(2);result.setSuccessCount(1);result.setFailCount(1);
            result.setFailItems(List.of(new LicenseImportResult.FailItem(3, "TESTREJECTED", "invalid format")));return result;
        });
        var file = new MockMultipartFile("file", "test.xlsx", "application/octet-stream", new byte[]{1,2,3});
        var first = request("/api/licenses/import", "import_receipt_key_1", false, () -> controller.importLicenseKeys(file, APP));
        var retry = request("/api/licenses/import", "import_receipt_key_1", false, () -> controller.importLicenseKeys(file, APP));
        assertTrue(first.getSuccess());assertTrue(retry.getSuccess());assertEquals(1, executions.get());assertEquals(1, credited());
        assertEquals(3, retry.getData().getFailItems().get(0).getRowNumber());
        assertEquals("TESTREJECTED", retry.getData().getFailItems().get(0).getKeyCode());
        verify(permissionBridge).assertOperationReplayPermission(APP, List.of(), ACTOR, true);
    }

    @Test void changedMultipartContentCannotReplayTheOldImport() throws Exception {
        var result = new LicenseImportResult();result.setFailItems(List.of());
        when(business.importLicenseKeys(any(byte[].class), eq(APP), eq(ACTOR))).thenReturn(result);
        var first = new MockMultipartFile("file", "test.xlsx", "application/octet-stream", new byte[]{1,2,3});
        var changed = new MockMultipartFile("file", "test.xlsx", "application/octet-stream", new byte[]{1,2,4});
        assertTrue(request("/api/licenses/import", "import_changed_key_1", false, () -> controller.importLicenseKeys(first, APP)).getSuccess());
        assertThrows(IllegalArgumentException.class, () -> request("/api/licenses/import", "import_changed_key_1", false, () -> controller.importLicenseKeys(changed, APP)));
        verify(business, times(1)).importLicenseKeys(any(byte[].class), eq(APP), eq(ACTOR));assertEquals(1, receipts());
    }

    @Test void oauthPrincipalWithoutSessionUserResolvesThePersistentActorAndReplays() {
        var actor = new User();actor.setId(ACTOR);actor.setGithubId("github-710001");
        when(users.getUserByGithubId("github-710001")).thenReturn(actor);
        var first = request("/api/licenses", "oauth_actor_key_0001", true, () -> controller.createLicenseKey(payload(29)));
        var retry = request("/api/licenses", "oauth_actor_key_0001", true, () -> controller.createLicenseKey(payload(29)));
        assertTrue(first.getSuccess());assertTrue(retry.getSuccess());assertEquals(1, executions.get());assertEquals(29, credited());
        assertEquals(ACTOR, jdbc.queryForObject("SELECT actor_id FROM financial_operation_receipt", Long.class));
        verify(permissionBridge).assertOperationReplayPermission(APP, List.of(RECORD), ACTOR, true);
    }

    @Test void revokedRecordPermissionRejectsReplayWithoutReexecutingOrDeletingTheReceipt() {
        assertTrue(create("revoked_permission_key", 29).getSuccess());
        doThrow(new SecurityException("record permission revoked")).when(permissionBridge)
                .assertOperationReplayPermission(APP, List.of(RECORD), ACTOR, true);
        assertThrows(SecurityException.class, () -> create("revoked_permission_key", 29));
        assertEquals(1, executions.get());assertEquals(29, credited());assertEquals(1, receipts());
    }

    @Test void allFailedBatchHasNoSensitiveSuccessfulRecordsAndReplaysWithoutAnEmptyRecordCheck() {
        var result = new LicenseBatchAddTimeResultDTO();result.setSuccessCount(0);result.setFailCount(1);
        result.setFailures(List.of(new LicenseBatchAddTimeFailItem(RECORD, null, "record unavailable")));
        when(business.batchAddExpiryTime(any(), eq(ACTOR))).thenReturn(result);
        doThrow(new IllegalArgumentException("no successful records")).when(permissionBridge)
                .assertOperationReplayPermission(isNull(), eq(List.of()), eq(ACTOR), eq(false));
        var dto = new LicenseBatchAddTimeDTO();dto.setIds(List.of(RECORD));dto.setDurationValue(1);dto.setDurationUnit("DAY");
        var first = request("/api/licenses/batch-add-time", "all_failed_batch_key1", false, () -> controller.batchAddExpiryTime(dto));
        var retry = request("/api/licenses/batch-add-time", "all_failed_batch_key1", false, () -> controller.batchAddExpiryTime(dto));
        assertTrue(first.getSuccess());assertTrue(retry.getSuccess());assertEquals(0, retry.getData().getSuccessCount());
        verifyNoInteractions(permissionBridge);verify(business, times(1)).batchAddExpiryTime(any(), eq(ACTOR));
    }

    public static class ThrowingBoundary {
        private final JdbcTemplate jdbc;
        public ThrowingBoundary(JdbcTemplate jdbc) { this.jdbc = jdbc; }
        @IdempotentOperation public Result<Void> fail() {
            jdbc.update("INSERT INTO operation_test_effect(target_id,amount) VALUES (?,29)", RECORD);
            throw new IllegalStateException("test escaped failure");
        }
    }
}
