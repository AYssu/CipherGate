package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.dto.AppUserBatchExtendMemberDurationDTO;
import com.ayssu.ciphergate.dto.AppUserAppNotExpiredDurationDTO;
import com.ayssu.ciphergate.entity.AppAgent;
import com.ayssu.ciphergate.agent.AgentAuthorizationService;
import com.ayssu.ciphergate.agent.AgentPermissionCodes;
import com.ayssu.ciphergate.util.PermanentMembershipPolicy;
import com.ayssu.ciphergate.entity.AppUser;
import com.ayssu.ciphergate.mapper.AppUserMapper;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.service.impl.AppUserServiceImpl;
import com.ayssu.ciphergate.service.mail.SystemSmtpMailService;
import com.ayssu.ciphergate.util.SecurityUtils;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import org.apache.ibatis.mapping.Environment;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.mybatis.spring.transaction.SpringManagedTransactionFactory;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Real outbox commits, rollback/savepoints and delivery retry; isolated boot-test database only. */
@Tag("integration")
@EnabledIfEnvironmentVariable(named = "CIPHERGATE_BOOT_JDBC_URL", matches = ".+")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class AppUserAdminNotificationMysqlTest {
    JdbcTemplate jdbc;
    SqlSessionTemplate sessions;
    DataSourceTransactionManager transactions;
    TransactionTemplate transaction;
    SystemSmtpMailService mail;
    AppUserAdminNotificationService notices;
    long ownerId, appId, firstId, secondId;
    final LocalDateTime before = LocalDateTime.of(2035, 1, 1, 0, 0);

    @BeforeAll void database() {
        String url = System.getenv("CIPHERGATE_BOOT_JDBC_URL");
        if (!url.matches("jdbc:mysql://[^/]+/ciphergate_boot_test(?:\\?.*)?"))
            throw new IllegalArgumentException("Isolated ciphergate_boot_test database required");
        var dataSource = new DriverManagerDataSource(url,
                System.getenv().getOrDefault("CIPHERGATE_BOOT_JDBC_USER", "root"),
                System.getenv().getOrDefault("CIPHERGATE_BOOT_JDBC_PASSWORD", ""));
        jdbc = new JdbcTemplate(dataSource);
        // Share the boot test schema without dropping another suite's fixtures or migration history.
        Flyway.configure().dataSource(dataSource).locations("classpath:db/migration").load().migrate();
        var configuration = new MybatisConfiguration();
        configuration.setMapUnderscoreToCamelCase(true);
        configuration.setEnvironment(new Environment("admin-notifications", new SpringManagedTransactionFactory(), dataSource));
        configuration.addMapper(AppUserMapper.class); configuration.addMapper(ApplicationMapper.class);
        sessions = new SqlSessionTemplate(new MybatisSqlSessionFactoryBuilder().build(configuration));
        transactions = new DataSourceTransactionManager(dataSource);
        transaction = new TransactionTemplate(transactions);
    }

    @BeforeEach void fixture() {
        String name = "notice_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        ownerId = 2_000_000_000_000L + Math.floorMod(UUID.randomUUID().getMostSignificantBits(), 1_000_000_000_000L);
        appId = ownerId + 1; firstId = ownerId + 2; secondId = ownerId + 3;
        jdbc.update("INSERT INTO users(id,github_id,login) VALUES (?,?,?)", ownerId, name, name);
        jdbc.update("INSERT INTO application(id,owner_id,app_name,app_key,app_secret) VALUES (?,?,?,?,'test-only')",
                appId, ownerId, name, name);
        for (long id : List.of(firstId, secondId))
            jdbc.update("INSERT INTO app_user(id,app_id,username,email,member_expires_at) VALUES (?,?,?,?,?)",
                    id, appId, name + id, name + id + "@example.test", before);
        mail = mock(SystemSmtpMailService.class);
        when(mail.isMailEnabledAndConfigured()).thenReturn(true);
        notices = new AppUserAdminNotificationService(jdbc, mail, sessions.getMapper(ApplicationMapper.class));
    }

    @AfterEach void cleanup() {
        if (appId == 0) return;
        jdbc.update("DELETE FROM app_user_notification_outbox WHERE app_user_id IN (?,?)", firstId, secondId);
        jdbc.update("DELETE FROM app_user WHERE app_id=?", appId);
        jdbc.update("DELETE FROM application WHERE id=?", appId);
        jdbc.update("DELETE FROM users WHERE id=?", ownerId);
    }

    @Test void rollbackRemovesBothAccountMutationAndQueuedNoticeButCommitPreservesBoth() {
        transaction.executeWithoutResult(status -> {
            jdbc.update("UPDATE app_user SET member_expires_at=? WHERE id=?", before.plusDays(7), firstId);
            notices.enqueue(account(firstId), "MEMBERSHIP_EXTENDED", before, before.plusDays(7), true);
            assertEquals(1, queuedCount());
            status.setRollbackOnly();
        });
        assertEquals(before, expiry(firstId)); assertEquals(0, queuedCount());
        queue(firstId);
        assertEquals(before.plusDays(7), expiry(firstId)); assertEquals(1, queuedCount());
        verify(mail, never()).sendPlainText(anyString(), anyString(), anyString());
    }

    @Test void batchSavepointRollsBackFailedItemAndItsNoticeWhileLaterItemCommits() {
        var failFirst = spy(notices);
        doAnswer(invocation -> {
            invocation.callRealMethod();
            AppUser changed = invocation.getArgument(0);
            if (changed.getId().equals(firstId)) throw new IllegalStateException("Simulated queue failure after insert");
            return null;
        }).when(failFirst).enqueue(any(AppUser.class), anyString(), any(), any(), eq(true));
        AppUserServiceImpl users = adminService(failFirst);
        var request = new AppUserBatchExtendMemberDurationDTO();
        request.setIds(List.of(firstId, secondId)); request.setUnit("DAY"); request.setAmount(1); request.setNotifyEmail(true);
        var result = users.batchExtendMemberDuration(request, ownerId);
        assertEquals(1, result.getSuccessCount()); assertEquals(1, result.getFailCount());
        assertEquals(firstId, result.getFailures().get(0).getId());
        assertEquals(before, expiry(firstId)); assertEquals(before.plusDays(1), expiry(secondId));
        assertEquals(List.of(secondId), jdbc.queryForList("SELECT app_user_id FROM app_user_notification_outbox WHERE app_user_id IN (?,?)", Long.class, firstId, secondId));
        verify(mail, never()).sendPlainText(anyString(), anyString(), anyString());
    }

    @Test void smtpFailurePersistsRetryAndLaterSuccessMarksSentWithoutChangingMembershipAgain() {
        queue(firstId);
        doThrow(new IllegalStateException("SMTP temporarily unavailable"))
                .doNothing().when(mail).sendPlainText(anyString(), anyString(), anyString());
        notices.deliverPending();
        assertEquals("PENDING", status()); assertEquals(1, attempts());
        assertTrue(jdbc.queryForObject("SELECT next_attempt_at>NOW() FROM app_user_notification_outbox WHERE app_user_id=?", Boolean.class, firstId));
        assertNull(jdbc.queryForObject("SELECT locked_until FROM app_user_notification_outbox WHERE app_user_id=?", LocalDateTime.class, firstId));
        forceDue(); notices.deliverPending();
        assertEquals("SENT", status()); assertEquals(2, attempts());
        assertNotNull(jdbc.queryForObject("SELECT sent_at FROM app_user_notification_outbox WHERE app_user_id=?", LocalDateTime.class, firstId));
        assertEquals(before.plusDays(7), expiry(firstId));
        verify(mail, times(2)).sendPlainText(anyString(), anyString(), anyString());
    }

    @Test void expiredClaimIsRecoveredAndActiveClaimIsLeftForItsCurrentWorker() {
        queue(firstId);
        jdbc.update("UPDATE app_user_notification_outbox SET status='SENDING',locked_until=DATE_ADD(NOW(),INTERVAL 2 MINUTE) WHERE app_user_id=?", firstId);
        notices.deliverPending();
        verify(mail, never()).sendPlainText(anyString(), anyString(), anyString());
        jdbc.update("UPDATE app_user_notification_outbox SET locked_until=DATE_SUB(NOW(),INTERVAL 1 MINUTE) WHERE app_user_id=?", firstId);
        notices.deliverPending();
        assertEquals("SENT", status()); assertEquals(1, attempts());
        verify(mail).sendPlainText(anyString(), anyString(), anyString());
    }

    @Test void fiveDeliveryFailuresStopAutomaticRetriesWithoutUndoingTheAccountChange() {
        queue(firstId);
        doThrow(new IllegalStateException("SMTP unavailable")).when(mail).sendPlainText(anyString(), anyString(), anyString());
        for (int i = 0; i < 5; i++) { forceDue(); notices.deliverPending(); }
        assertEquals("FAILED", status()); assertEquals(5, attempts());
        forceDue(); notices.deliverPending();
        verify(mail, times(5)).sendPlainText(anyString(), anyString(), anyString());
        assertEquals(before.plusDays(7), expiry(firstId));
    }

    @Test void clearingMembershipWritesSqlNullAndQueuesAnUnopenedMembershipNotice() {
        AppUser updated = adminService(notices).setMemberExpiresAt(firstId, null, ownerId, true);
        assertNull(updated.getMemberExpiresAt());
        assertNull(expiry(firstId));
        assertEquals(1, queuedCount());
        String body = jdbc.queryForObject("SELECT body FROM app_user_notification_outbox WHERE app_user_id=?", String.class, firstId);
        assertTrue(body.contains("当前到期时间：未开通"));
        assertTrue(body.contains("原到期时间：2035-01-01 00:00:00"));
        verify(mail, never()).sendPlainText(anyString(), anyString(), anyString());
    }

    @Test void subtractingFromAnUnnormalizedLegacyExpiryUsesTheCanonicalPermanentExpiry() {
        LocalDateTime legacy = LocalDateTime.of(2126, 12, 12, 23, 59, 59);
        jdbc.update("UPDATE app_user SET member_expires_at=? WHERE id=?", legacy, firstId);
        var request = new AppUserBatchExtendMemberDurationDTO();
        request.setIds(List.of(firstId)); request.setUnit("DAY"); request.setAmount(1); request.setNotifyEmail(true);
        var result = adminService(notices).batchSubtractMemberDuration(request, ownerId);
        assertEquals(1, result.getSuccessCount()); assertEquals(0, result.getFailCount());
        assertEquals(PermanentMembershipPolicy.EXPIRES_AT.minusDays(1), expiry(firstId));
        assertEquals(1, queuedCount());
    }

    @Test void permissionDenialDoesNotValidateQueueOrSendAnyNotification() {
        var observed = spy(notices);
        assertThrows(RuntimeException.class,
                () -> adminService(observed).resetPassword(firstId, "ValidPassword123!", ownerId + 100, true));
        assertEquals(before, expiry(firstId)); assertEquals(0, queuedCount());
        assertNull(jdbc.queryForObject("SELECT password FROM app_user WHERE id=?", String.class, firstId));
        verify(observed, never()).validate(any(), anyBoolean());
        verify(observed, never()).enqueue(any(), anyString(), any(), any(), anyBoolean());
        verify(mail, never()).sendPlainText(anyString(), anyString(), anyString());
    }

    @Test void appWideAdjustmentExcludesPermanentMembershipsAndOnlyQueuesAffectedUsers() {
        jdbc.update("UPDATE app_user SET member_expires_at=? WHERE id=?", PermanentMembershipPolicy.EXPIRES_AT, secondId);
        var request = appWideRequest();
        var result = adminService(notices).extendNotExpiredInApp(request, ownerId);
        assertEquals(1, result.getSuccessCount()); assertEquals(0, result.getFailCount());
        assertEquals(before.plusDays(1), expiry(firstId));
        assertEquals(PermanentMembershipPolicy.EXPIRES_AT, expiry(secondId));
        assertEquals(List.of(firstId), queuedUsers());
    }

    @Test void appWideAdjustmentRestrictsAnOwnOnlyAgentToItsAssignedUsers() {
        long ownAgentId = ownerId + 100, otherAgentId = ownerId + 101;
        jdbc.update("UPDATE app_user SET agent_id=? WHERE id=?", ownAgentId, firstId);
        jdbc.update("UPDATE app_user SET agent_id=? WHERE id=?", otherAgentId, secondId);
        var agent = new AppAgent(); agent.setId(ownAgentId); agent.setAppId(appId); agent.setScopeMode("OWN_ONLY");
        var security = mock(SecurityUtils.class);
        var authorization = mock(AgentAuthorizationService.class);
        when(authorization.findEnabledAgentForUser(appId, ownerId)).thenReturn(agent);
        when(authorization.getAgentPermissions(ownAgentId)).thenReturn(Set.of(AgentPermissionCodes.APP_USER_UPDATE));
        var users = userService(notices, security, authorization);
        var result = users.extendNotExpiredInApp(appWideRequest(), ownerId);
        assertEquals(1, result.getSuccessCount()); assertEquals(0, result.getFailCount());
        assertEquals(before.plusDays(1), expiry(firstId)); assertEquals(before, expiry(secondId));
        assertEquals(List.of(firstId), queuedUsers());
    }

    private AppUserAppNotExpiredDurationDTO appWideRequest() {
        var request = new AppUserAppNotExpiredDurationDTO();
        request.setAppId(appId); request.setUnit("DAY"); request.setAmount(1); request.setNotifyEmail(true);
        return request;
    }

    private List<Long> queuedUsers() {
        return jdbc.queryForList("SELECT app_user_id FROM app_user_notification_outbox WHERE app_user_id IN (?,?) ORDER BY app_user_id", Long.class, firstId, secondId);
    }

    private AppUserServiceImpl adminService(AppUserAdminNotificationService notifications) {
        var security = mock(SecurityUtils.class); when(security.isAdmin(ownerId)).thenReturn(true);
        return userService(notifications, security, mock(AgentAuthorizationService.class));
    }

    private AppUserServiceImpl userService(AppUserAdminNotificationService notifications, SecurityUtils security,
                                          AgentAuthorizationService authorization) {
        var registry = mock(com.ayssu.ciphergate.thirdparty.ws.service.AppUserWsPresenceRegistry.class);
        when(registry.snapshot(anyLong())).thenReturn(
                com.ayssu.ciphergate.thirdparty.ws.service.AppUserWsPresenceRegistry.PresenceSnapshot.offline());
        var target = new AppUserServiceImpl(sessions.getMapper(AppUserMapper.class), notifications,
                mock(AppUserPresenceService.class), mock(com.ayssu.ciphergate.mapper.AppUserBindingMapper.class),
                mock(com.ayssu.ciphergate.mapper.AppUserTrialMapper.class), sessions.getMapper(ApplicationMapper.class),
                mock(com.ayssu.ciphergate.mapper.AppAgentMapper.class), mock(com.ayssu.ciphergate.mapper.UserMapper.class),
                security, authorization, mock(SystemMessageService.class),
                mock(GeoIpService.class), registry,
                mock(com.ayssu.ciphergate.thirdparty.ws.service.AppUserWsSessionKickService.class), mock(UserMembershipService.class));
        var factory = new ProxyFactory(target); factory.setProxyTargetClass(true);
        factory.addAdvice(new TransactionInterceptor(transactions, new AnnotationTransactionAttributeSource()));
        return (AppUserServiceImpl) factory.getProxy();
    }

    private void queue(long id) {
        transaction.executeWithoutResult(status -> {
            jdbc.update("UPDATE app_user SET member_expires_at=? WHERE id=?", before.plusDays(7), id);
            notices.enqueue(account(id), "MEMBERSHIP_EXTENDED", before, before.plusDays(7), true);
        });
    }
    private AppUser account(long id) { return sessions.getMapper(AppUserMapper.class).selectById(id); }
    private LocalDateTime expiry(long id) { return jdbc.queryForObject("SELECT member_expires_at FROM app_user WHERE id=?", LocalDateTime.class, id); }
    private int queuedCount() { return jdbc.queryForObject("SELECT COUNT(*) FROM app_user_notification_outbox WHERE app_user_id IN (?,?)", Integer.class, firstId, secondId); }
    private String status() { return jdbc.queryForObject("SELECT status FROM app_user_notification_outbox WHERE app_user_id=?", String.class, firstId); }
    private int attempts() { return jdbc.queryForObject("SELECT attempts FROM app_user_notification_outbox WHERE app_user_id=?", Integer.class, firstId); }
    private void forceDue() { jdbc.update("UPDATE app_user_notification_outbox SET next_attempt_at=DATE_SUB(NOW(),INTERVAL 1 MINUTE) WHERE app_user_id=?", firstId); }
}
