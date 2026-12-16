package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.config.*;
import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.entity.Role;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.portal.controller.PortalEpayConfigController;
import com.ayssu.ciphergate.portal.entity.ApplicationEpayConfig;
import com.ayssu.ciphergate.portal.mapper.ApplicationEpayConfigMapper;
import com.ayssu.ciphergate.service.*;
import com.ayssu.ciphergate.service.mail.SystemSmtpMailService;
import com.ayssu.ciphergate.util.SecurityUtils;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.springframework.core.env.Environment;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class PaymentConfigurationOperationsTest {
    private final ApplicationEpayConfigMapper configurations = mock(ApplicationEpayConfigMapper.class);
    private final ApplicationMapper applications = mock(ApplicationMapper.class);
    private final SecurityUtils security = mock(SecurityUtils.class);
    private final ApplicationEpayConfigController application = new ApplicationEpayConfigController(configurations, applications);
    private final PortalEpayConfigController portal = new PortalEpayConfigController(configurations, applications, security);
    private final SystemSmtpMailService mail = mock(SystemSmtpMailService.class);
    private final PublicAbuseGuard guard = mock(PublicAbuseGuard.class);
    private ConfigController config;

    @BeforeEach void setup() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "payment-config-operations"), ApplicationEpayConfig.class);
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "payment-config-applications"), Application.class);
        var owner = new User(); owner.setId(7L); owner.setLogin("owner");
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(owner, null, List.of()));
        var app = new Application(); app.setId(10L); app.setOwnerId(7L);
        when(applications.selectById(10L)).thenReturn(app);
        when(applications.selectOne(any(Wrapper.class))).thenReturn(app);
        when(applications.update(isNull(), any(Wrapper.class))).thenReturn(1);
        when(configurations.update(isNull(), any(Wrapper.class))).thenReturn(1);
        when(configurations.insert(any(ApplicationEpayConfig.class))).thenReturn(1);
        config = new ConfigController(mock(SystemConfigService.class), mock(GeoIpService.class), mock(MinioObjectService.class),
            mock(MinioProperties.class), mock(Environment.class), mock(UserService.class), security, mock(Ip2RegionService.class),
            mock(OAuth2ProxyConfig.class), mock(CustomOAuth2UserService.class));
        ReflectionTestUtils.setField(config, "smtpMailService", mail);
        ReflectionTestUtils.setField(config, "publicAbuseGuard", guard);
    }

    @AfterEach void cleanup() { SecurityContextHolder.clearContext(); }

    private ApplicationEpayConfig existing() {
        var saved = new ApplicationEpayConfig(); saved.setId(22L); saved.setAppId(10L); saved.setEnabled(true);
        saved.setEpayUrl("https://old-pay.example.test"); saved.setEpayPid("old-pid"); saved.setEpayKey("saved-secret");
        saved.setNotifyUrl("https://app.example.test/notify"); saved.setReturnUrl("https://app.example.test/return");
        when(configurations.selectOne(any(Wrapper.class))).thenReturn(saved);
        return saved;
    }

    private Result<Void> save(boolean usePortal, Map<String, String> body) {
        return usePortal ? portal.saveConfig(10L, body) : application.saveConfig(10L, body);
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private LambdaUpdateWrapper<ApplicationEpayConfig> capturedUpdate() {
        ArgumentCaptor<Wrapper> captor = ArgumentCaptor.forClass(Wrapper.class);
        verify(configurations).update(isNull(), captor.capture());
        return (LambdaUpdateWrapper<ApplicationEpayConfig>) captor.getValue();
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void blankSecretAndOmittedCallbacksKeepExistingConfiguration(boolean usePortal) {
        var saved = existing();
        assertTrue(save(usePortal, Map.of("epayPid", "new-pid", "epayKey", "   ")).getSuccess());
        assertEquals("saved-secret", saved.getEpayKey());
        assertEquals("https://app.example.test/notify", saved.getNotifyUrl());
        assertEquals("https://app.example.test/return", saved.getReturnUrl());
        String set = capturedUpdate().getSqlSet();
        assertTrue(set.contains("epay_pid"));
        assertFalse(set.contains("epay_key"));
        assertFalse(set.contains("notify_url"));
        assertFalse(set.contains("return_url"));
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void explicitBlankCallbacksGenerateActualNullUpdates(boolean usePortal) {
        existing();
        assertTrue(save(usePortal, Map.of("notifyUrl", "", "returnUrl", " \t ")).getSuccess());
        var update = capturedUpdate();
        String set = update.getSqlSet();
        assertTrue(set.contains("notify_url")); assertTrue(set.contains("return_url"));
        assertEquals(2, update.getParamNameValuePairs().values().stream().filter(java.util.Objects::isNull).count());
        assertFalse(set.contains("epay_key"));
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void unrecognizedPropertiesCannotChangeIdentityOrEnabledState(boolean usePortal) {
        var saved = existing();
        save(usePortal, Map.of("epayPid", "new-pid", "appId", "99", "id", "99", "enabled", "false", "ownerId", "99"));
        assertEquals(22L, saved.getId()); assertEquals(10L, saved.getAppId()); assertTrue(saved.getEnabled());
        String set = capturedUpdate().getSqlSet();
        assertTrue(set.startsWith("epay_pid="));
        assertFalse(set.contains("app_id=")); assertFalse(set.contains("enabled=")); assertFalse(set.contains("owner_id="));
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void newConfigurationUsesServerApplicationAndDisabledDefault(boolean usePortal) {
        save(usePortal, Map.of("epayUrl", "https://pay.example.test", "epayKey", "new-secret", "appId", "99", "enabled", "true"));
        var captor = ArgumentCaptor.forClass(ApplicationEpayConfig.class);
        verify(configurations).insert(captor.capture());
        assertEquals(10L, captor.getValue().getAppId()); assertFalse(captor.getValue().getEnabled());
        assertEquals("new-secret", captor.getValue().getEpayKey()); assertNull(captor.getValue().getId());
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void deletedOrUnwrittenConfigurationCannotReportSuccessfulSave(boolean usePortal) {
        existing(); when(configurations.update(isNull(), any(Wrapper.class))).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> save(usePortal, Map.of("epayPid", "new-pid")));
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void failedInsertCannotReportSuccessfulSave(boolean usePortal) {
        when(configurations.insert(any(ApplicationEpayConfig.class))).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> save(usePortal, Map.of("epayPid", "new-pid")));
    }

    private void superAdministrator() {
        var user = (User) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
        var role = new Role(); role.setRoleCode("SUPER_ADMIN"); user.setRoles(List.of(role));
        when(security.isSuperAdmin(7L)).thenReturn(true);
    }

    private Result<Void> toggle(boolean usePortal, Map<String, Boolean> body) {
        return usePortal ? portal.togglePayment(10L, body) : application.togglePayment(10L, body);
    }

    // Exercise Spring's actual annotation advice with a mock transaction manager. These are
    // transaction-boundary assertions, not a claim of real-database rollback verification.
    private Result<Void> transactionalToggle(boolean usePortal, boolean enabled, PlatformTransactionManager transactions) {
        var factory = new ProxyFactory(usePortal ? portal : application); factory.setProxyTargetClass(true);
        factory.addAdvice(new TransactionInterceptor(transactions, new AnnotationTransactionAttributeSource()));
        Object proxied = factory.getProxy();
        return usePortal
                ? ((PortalEpayConfigController) proxied).togglePayment(10L, Map.of("enabled", enabled))
                : ((ApplicationEpayConfigController) proxied).togglePayment(10L, Map.of("enabled", enabled));
    }

    @ParameterizedTest @CsvSource({"false,true", "false,false", "true,true", "true,false"})
    void bothEndpointsSynchronizeBothSwitchesWithoutOverwritingCredentials(boolean usePortal, boolean enabled) {
        superAdministrator(); existing();
        assertTrue(toggle(usePortal, Map.of("enabled", enabled)).getSuccess());
        var applicationUpdate = ArgumentCaptor.forClass(Wrapper.class);
        verify(applications).update(isNull(), applicationUpdate.capture());
        var update = (LambdaUpdateWrapper<?>) applicationUpdate.getValue();
        assertTrue(update.getSqlSet().startsWith("portal_payment_enabled="));
        assertEquals(List.of(enabled), List.copyOf(update.getParamNameValuePairs().values()));
        assertTrue(update.getSqlSegment().contains("id"));
        assertTrue(update.getParamNameValuePairs().containsValue(10L));
        var paymentUpdate = capturedUpdate();
        assertTrue(paymentUpdate.getSqlSet().startsWith("enabled="));
        assertTrue(paymentUpdate.getSqlSet().contains("updated_at="));
        assertFalse(paymentUpdate.getSqlSet().contains("epay_key="));
        assertFalse(paymentUpdate.getSqlSet().contains("epay_pid="));
        assertFalse(paymentUpdate.getSqlSet().contains("epay_url="));
        assertTrue(paymentUpdate.getParamNameValuePairs().containsValue(enabled));
        assertTrue(paymentUpdate.getSqlSegment().contains("app_id"));
        assertTrue(paymentUpdate.getParamNameValuePairs().containsValue(22L));
        assertTrue(paymentUpdate.getParamNameValuePairs().containsValue(10L));
        verify(applications).selectOne(argThat(query -> query.getSqlSegment().endsWith("FOR UPDATE")));
        verify(applications, never()).updateById(any(Application.class));
        verify(configurations, never()).updateById(any(ApplicationEpayConfig.class));
    }

    @ParameterizedTest @CsvSource({"false,url", "false,pid", "false,key", "true,url", "true,pid", "true,key"})
    void enablingRejectsEachMissingOrBlankRequiredCredential(boolean usePortal, String field) {
        superAdministrator();
        for (String missing : new String[]{null, "", "  "}) {
            var saved = existing();
            switch (field) {
                case "url" -> saved.setEpayUrl(missing);
                case "pid" -> saved.setEpayPid(missing);
                case "key" -> saved.setEpayKey(missing);
                default -> throw new AssertionError(field);
            }
            assertEquals(400, toggle(usePortal, Map.of("enabled", true)).getCode());
        }
        verify(applications, never()).update(isNull(), any(Wrapper.class));
        verify(configurations, never()).update(isNull(), any(Wrapper.class));
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void noConfigurationCanBeDisabledButCannotBeEnabled(boolean usePortal) {
        superAdministrator();
        assertEquals(400, toggle(usePortal, Map.of("enabled", true)).getCode());
        verify(applications, never()).update(isNull(), any(Wrapper.class));
        assertTrue(toggle(usePortal, Map.of("enabled", false)).getSuccess());
        verify(applications).update(isNull(), any(Wrapper.class));
        verify(configurations, never()).update(isNull(), any(Wrapper.class));
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void unspecifiedToggleDoesNotReachEitherWriteOrLoad(boolean usePortal) {
        superAdministrator();
        assertEquals(400, toggle(usePortal, null).getCode());
        assertEquals(400, toggle(usePortal, Map.of()).getCode());
        verify(applications, never()).selectOne(any(Wrapper.class));
        verifyNoInteractions(configurations);
        verify(applications, never()).update(isNull(), any(Wrapper.class));
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void failedApplicationSwitchPropagatesAndRollsBackThroughTransactionalAdvice(boolean usePortal) {
        superAdministrator(); existing();
        when(applications.update(isNull(), any(Wrapper.class))).thenReturn(0);
        var transactions = mock(PlatformTransactionManager.class);
        var status = new SimpleTransactionStatus(); when(transactions.getTransaction(any())).thenReturn(status);
        assertThrows(IllegalStateException.class, () -> transactionalToggle(usePortal, true, transactions));
        verify(transactions).rollback(status); verify(transactions, never()).commit(any());
        verify(configurations, never()).update(isNull(), any(Wrapper.class));
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void failedConfigurationSwitchPropagatesAndRequestsRollbackOfBothWrites(boolean usePortal) {
        superAdministrator(); existing();
        when(configurations.update(isNull(), any(Wrapper.class))).thenReturn(0);
        var transactions = mock(PlatformTransactionManager.class);
        var status = new SimpleTransactionStatus(); when(transactions.getTransaction(any())).thenReturn(status);
        assertThrows(IllegalStateException.class, () -> transactionalToggle(usePortal, false, transactions));
        verify(applications).update(isNull(), any(Wrapper.class));
        verify(configurations).update(isNull(), any(Wrapper.class));
        verify(transactions).rollback(status); verify(transactions, never()).commit(any());
    }

    @ParameterizedTest @ValueSource(booleans = {false, true})
    void successfulSwitchCommitsThroughTransactionalAdvice(boolean usePortal) {
        superAdministrator(); existing();
        var transactions = mock(PlatformTransactionManager.class);
        var status = new SimpleTransactionStatus(); when(transactions.getTransaction(any())).thenReturn(status);
        assertTrue(transactionalToggle(usePortal, true, transactions).getSuccess());
        verify(transactions).commit(status); verify(transactions, never()).rollback(any());
    }

    @Test void smtpTestRequiresSuperAdministratorBeforeSending() {
        assertThrows(SecurityException.class, () -> config.testEmail(new ConfigController.TestEmailRequest("owner@example.test")));
        verifyNoInteractions(mail, guard);
        SecurityContextHolder.clearContext();
        assertThrows(SecurityException.class, () -> config.testEmail(new ConfigController.TestEmailRequest("owner@example.test")));
        verifyNoInteractions(mail, guard);
    }

    @Test void smtpTestRejectsInvalidOrMultipleRecipientsWithoutConsumingRateLimit() {
        when(security.isSuperAdmin(7L)).thenReturn(true);
        for (String recipient : List.of("", "bad", "one@example.test,two@example.test", "one@example.test\r\nBcc: two@example.test")) {
            assertFalse(config.testEmail(new ConfigController.TestEmailRequest(recipient)).getSuccess());
        }
        assertFalse(config.testEmail(null).getSuccess());
        verifyNoInteractions(mail, guard);
    }

    @Test void smtpTestUsesSavedConfigurationAndPerActorRateLimit() {
        when(security.isSuperAdmin(7L)).thenReturn(true);
        assertTrue(config.testEmail(new ConfigController.TestEmailRequest("owner@example.test")).getSuccess());
        verify(guard).check("smtp-test", "7", 1, Duration.ofMinutes(1));
        verify(mail).sendPlainText(eq("owner@example.test"), eq("CipherGate 邮箱配置测试"), contains("管理员主动发起"));
        doThrow(new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS)).when(guard).check("smtp-test", "7", 1, Duration.ofMinutes(1));
        assertThrows(ResponseStatusException.class, () -> config.testEmail(new ConfigController.TestEmailRequest("owner@example.test")));
        verify(mail, times(1)).sendPlainText(anyString(), anyString(), anyString());
    }

    @Test void smtpFailureDoesNotLeakHostCredentialsOrTransportException() {
        when(security.isSuperAdmin(7L)).thenReturn(true);
        doThrow(new IllegalStateException("smtp.private:465 user=owner password=secret-token")).when(mail).sendPlainText(anyString(), anyString(), anyString());
        var result = config.testEmail(new ConfigController.TestEmailRequest("owner@example.test"));
        assertFalse(result.getSuccess()); assertNull(result.getData());
        assertEquals("测试邮件发送失败，请检查已保存的 SMTP 配置或稍后重试", result.getMessage());
        assertFalse(result.getMessage().contains("secret-token")); assertFalse(result.getMessage().contains("smtp.private"));
    }
}
