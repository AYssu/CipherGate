package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.agent.AgentAuthorizationService;
import com.ayssu.ciphergate.config.MinioProperties;
import com.ayssu.ciphergate.dto.AppUserDTO;
import com.ayssu.ciphergate.dto.ApplicationDTO;
import com.ayssu.ciphergate.entity.AppUser;
import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.entity.ApplicationLog;
import com.ayssu.ciphergate.mapper.*;
import com.ayssu.ciphergate.service.impl.AppUserServiceImpl;
import com.ayssu.ciphergate.service.impl.ApplicationServiceImpl;
import com.ayssu.ciphergate.thirdparty.ws.service.AppUserWsPresenceRegistry;
import com.ayssu.ciphergate.thirdparty.ws.service.AppUserWsSessionKickService;
import com.ayssu.ciphergate.util.SecurityUtils;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.math.BigDecimal;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Service behavior independent of HTTP validation; SQL persistence is covered by the MySQL companion. */
class ManagementProfileUpdateTest {
    final AppUserMapper users = mock(AppUserMapper.class);
    final ApplicationMapper apps = mock(ApplicationMapper.class);
    final ApplicationLogMapper logs = mock(ApplicationLogMapper.class);
    final UserMapper developers = mock(UserMapper.class);
    final SecurityUtils security = mock(SecurityUtils.class);
    final AppUserServiceImpl accounts = accountService(users, apps, security);
    final ApplicationServiceImpl applications = applicationService(apps, logs, developers, security);
    AppUser user;
    Application app;

    @BeforeAll static void metadata() {
        for (Class<?> type : new Class<?>[]{AppUser.class, Application.class})
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "profile-update"), type);
    }

    @BeforeEach void fixture() {
        user = new AppUser(); user.setId(3L); user.setAppId(2L); user.setDeleted(0); user.setUsername("original");
        user.setEmail("old@example.test"); user.setPhone("12345"); user.setNickname("Original name");
        user.setAvatarUrl("https://example.test/avatar.png"); user.setSignature("Original signature");
        user.setPassword("unchanged-password-hash");
        app = new Application(); app.setId(2L); app.setOwnerId(1L); app.setAppName("Original application");
        app.setAppSecret("unchanged-secret"); app.setUnbindTimeDeductMode("HOURS");
        app.setUnbindTimeDeductValue(BigDecimal.ONE);
        when(security.isAdmin(1L)).thenReturn(true);
        when(users.selectForUpdate(3L)).thenReturn(user);
        when(users.updateById(any(AppUser.class))).thenReturn(1);
        when(users.update(isNull(), any())).thenReturn(1);
        when(apps.selectOne(any())).thenReturn(app);
        when(apps.selectById(2L)).thenReturn(app);
        when(apps.updateById(any(Application.class))).thenReturn(1);
        when(apps.update(isNull(), any())).thenReturn(1);
    }

    @Test void omittedOptionalFieldsAndCredentialsSurviveAnUnrelatedProfileEdit() {
        var dto = new AppUserDTO(); dto.setNickname("  New name  ");
        AppUser saved = accounts.updateAppUser(3L, dto, 1L);
        assertEquals("New name", saved.getNickname());
        assertEquals("old@example.test", saved.getEmail()); assertEquals("12345", saved.getPhone());
        assertEquals("https://example.test/avatar.png", saved.getAvatarUrl());
        assertEquals("Original signature", saved.getSignature()); assertEquals("original", saved.getUsername());
        assertEquals("unchanged-password-hash", saved.getPassword());
        verify(users, never()).update(isNull(), any());
    }

    @Test void normalizesChangedEmailBeforeCheckingUniquenessAndSaving() {
        var dto = new AppUserDTO(); dto.setEmail("  New@Example.Test  ");
        assertEquals("new@example.test", accounts.updateAppUser(3L, dto, 1L).getEmail());
        verify(users).selectCount(argThat(query -> {
            var wrapper = (LambdaQueryWrapper<AppUser>) query;
            wrapper.getSqlSegment();
            return wrapper.getParamNameValuePairs().containsValue("new@example.test");
        }));
    }

    @ParameterizedTest @ValueSource(strings = {"", " ", "x", "bad name", "账户", "bad@example", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"})
    void rejectsInvalidChangedUsernameBeforeAnyWrite(String username) {
        var dto = new AppUserDTO(); dto.setUsername(username);
        assertThrows(IllegalArgumentException.class, () -> accounts.updateAppUser(3L, dto, 1L));
        verify(users, never()).updateById(any(AppUser.class));
        verify(users, never()).update(isNull(), any());
    }

    @ParameterizedTest @ValueSource(strings = {"ab", "3636672835", "user_name-01", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"})
    void acceptsSharedRegistrationUsernameBoundaries(String username) {
        var dto = new AppUserDTO(); dto.setUsername("  " + username + "  ");
        assertEquals(username, accounts.updateAppUser(3L, dto, 1L).getUsername());
        verify(users).updateById(user);
    }

    @Test void duplicateIdentityOrInvalidEmailCannotPartiallySaveAnotherField() {
        var dto = new AppUserDTO(); dto.setEmail("taken@example.test"); dto.setNickname("New name");
        when(users.selectCount(any())).thenReturn(1L);
        assertThrows(RuntimeException.class, () -> accounts.updateAppUser(3L, dto, 1L));
        dto.setEmail("not-an-email");
        assertThrows(IllegalArgumentException.class, () -> accounts.updateAppUser(3L, dto, 1L));
        verify(users, never()).updateById(any(AppUser.class));
        assertEquals("Original name", user.getNickname());
    }

    @Test void lostUserWriteIsFailureAndDoesNotAttemptFollowupNullClearing() {
        var dto = new AppUserDTO(); dto.setEmail("");
        when(users.updateById(any(AppUser.class))).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> accounts.updateAppUser(3L, dto, 1L));
        verify(users, never()).update(isNull(), any());
    }

    @Test void failedExplicitNullWriteCannotReturnSuccess() {
        var dto = new AppUserDTO(); dto.setEmail("");
        when(users.update(isNull(), any())).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> accounts.updateAppUser(3L, dto, 1L));
    }

    @Test void locksApplicationAndSavesPluginConfigAndOtherSettingsTogetherBeforeAudit() {
        var dto = new ApplicationDTO(); dto.setEncryptionPlugin("new-plugin");
        dto.setEncryptionConfig(Map.of("algorithm", "new-algorithm")); dto.setFeatures(Map.of("trial", true));
        dto.setNotice("New notice");
        Application result = applications.updateApplication(2L, dto, 1L);
        assertEquals("new-plugin", result.getEncryptionPlugin()); assertEquals(dto.getEncryptionConfig(), result.getEncryptionConfig());
        assertEquals(dto.getFeatures(), result.getFeatures()); assertEquals("New notice", result.getNotice());
        assertEquals("unchanged-secret", result.getAppSecret());
        var order = inOrder(apps, logs);
        order.verify(apps).selectOne(argThat(query -> query.getSqlSegment().endsWith("FOR UPDATE")));
        order.verify(apps).selectById(2L);
        order.verify(apps).updateById(result);
        order.verify(logs).insert(any(ApplicationLog.class));
        verify(apps, times(1)).updateById(any(Application.class));
        verify(apps, never()).update(isNull(), any());
    }

    @Test void applicationWriteFailureProducesNeitherSuccessNorAudit() {
        when(apps.updateById(any(Application.class))).thenReturn(0);
        var dto = new ApplicationDTO(); dto.setAppName("Must not report success");
        assertThrows(IllegalStateException.class, () -> applications.updateApplication(2L, dto, 1L));
        verifyNoInteractions(logs, developers);
    }

    @Test void failedDeductionNullClearProducesNeitherSuccessNorAudit() {
        when(apps.update(isNull(), any())).thenReturn(0);
        var dto = new ApplicationDTO(); dto.setUnbindTimeDeductMode("NONE");
        assertThrows(IllegalStateException.class, () -> applications.updateApplication(2L, dto, 1L));
        verifyNoInteractions(logs, developers);
    }

    static AppUserServiceImpl accountService(AppUserMapper users, ApplicationMapper apps, SecurityUtils security) {
        return new AppUserServiceImpl(users, mock(AppUserAdminNotificationService.class), mock(AppUserPresenceService.class),
                mock(AppUserBindingMapper.class), mock(AppUserTrialMapper.class), apps, mock(AppAgentMapper.class), mock(UserMapper.class),
                security, mock(AgentAuthorizationService.class), mock(SystemMessageService.class), mock(GeoIpService.class),
                mock(AppUserWsPresenceRegistry.class), mock(AppUserWsSessionKickService.class), mock(UserMembershipService.class));
    }

    static ApplicationServiceImpl applicationService(ApplicationMapper apps, ApplicationLogMapper logs, UserMapper users, SecurityUtils security) {
        return new ApplicationServiceImpl(apps, logs, mock(PluginModuleMapper.class), users, security,
                mock(AgentAuthorizationService.class), mock(SystemMessageService.class), mock(MinioObjectService.class),
                new MinioProperties(), mock(UserMembershipService.class));
    }
}
