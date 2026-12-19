package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.ayssu.ciphergate.portal.service.PortalOtpService;
import com.ayssu.ciphergate.service.mail.SystemSmtpMailService;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class DeveloperEmailAuthServiceTest {
    UserMapper users = mock(UserMapper.class);
    UserService userService = mock(UserService.class);
    UserMembershipService memberships = mock(UserMembershipService.class);
    DeveloperEmailIdentityService identities = mock(DeveloperEmailIdentityService.class);
    PortalOtpService otp = mock(PortalOtpService.class);
    PublicAbuseGuard guard = mock(PublicAbuseGuard.class);
    SystemSmtpMailService mail = mock(SystemSmtpMailService.class);
    SystemConfigService config = mock(SystemConfigService.class);
    DeveloperEmailDispatcher dispatcher=mock(DeveloperEmailDispatcher.class);
    DeveloperEmailAuthService service = new DeveloperEmailAuthService(users,userService,memberships,identities,otp,guard,mail,config,dispatcher);
    @BeforeEach void metadata() {
        when(users.countActivePlatformAdministrators()).thenReturn(1L);
        when(mail.isMailEnabledAndConfigured()).thenReturn(true);
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(),"developer-auth"),User.class);
        when(config.getConfigValueStrict("developer.registration.emailDomains")).thenReturn("qq.com");
    }
    @Test void restrictedRegistrationRejectsBothSendAndSubmitBeforeOtpOrDatabaseWrites() {
        assertThrows(IllegalArgumentException.class, () -> service.sendCode("u@other.test","register","ip"));
        assertThrows(IllegalArgumentException.class, () -> service.register("u@other.test","123456","secret123"));
        verifyNoInteractions(otp,memberships);
        verify(users,never()).insert(any(User.class));
    }
    @Test void publicEmailSignupCannotConsumeTheFirstAdministratorBootstrapSlot() {
        when(users.countActivePlatformAdministrators()).thenReturn(0L);
        assertThrows(IllegalStateException.class, () -> service.sendCode("u@qq.com","register","ip"));
        assertThrows(IllegalStateException.class, () -> service.register("u@qq.com","123456","secret123"));
        verifyNoInteractions(otp,identities,memberships);
        verify(users,never()).insert(any(User.class));
    }
    @Test void unreadablePolicyNeverFallsBackToUnrestrictedRegistration() {
        when(config.getConfigValueStrict(anyString())).thenThrow(new IllegalStateException("storage failure"));
        assertThrows(IllegalStateException.class, () -> service.sendCode("u@qq.com","register","ip"));
        assertThrows(IllegalStateException.class, () -> service.register("u@qq.com","123456","secret123"));
        verifyNoInteractions(otp,identities,memberships);
        verify(users,never()).insert(any(User.class));
    }
    @Test void registrationUsesVerifiedMailboxOrdinaryRoleAndNoGithubIdentity() {
        when(identities.available("u@qq.com",null)).thenReturn(true);
        when(users.insert(any(User.class))).thenAnswer(invocation -> { User row=invocation.getArgument(0); row.setId(7L); return 1; });
        when(users.assignDeveloperRole(7L)).thenReturn(1);
        assertEquals(7L,service.register(" U@QQ.COM ","123456","secret123"));
        var order=inOrder(otp,users,identities,memberships);
        order.verify(otp).verify("u@qq.com","DEV_REGISTER","123456",true);
        order.verify(identities).available("u@qq.com",null);
        order.verify(users).insert(argThat((User row) -> row.getGithubId()==null && row.getEmailBoundAt()!=null && row.getEmail().equals("u@qq.com")
            && new BCryptPasswordEncoder().matches("secret123",row.getPassword())));
        order.verify(identities).claim(7L,"u@qq.com");
        order.verify(users).assignDeveloperRole(7L);
        order.verify(memberships).initMembershipForUser(7L);
    }
    @Test void invalidOtpNeverCreatesUser() {
        doThrow(new IllegalArgumentException("验证码错误")).when(otp).verify(any(),any(),any(),eq(true));
        assertThrows(IllegalArgumentException.class, () -> service.register("u@qq.com","000000","secret123"));
        verifyNoInteractions(memberships,identities);
        verify(users,never()).insert(any(User.class));
    }
    @Test void absentRoleFailsRegistrationInsteadOfGrantingAdmin() {
        when(identities.available(anyString(),isNull())).thenReturn(true);
        when(users.insert(any(User.class))).thenAnswer(invocation -> { ((User)invocation.getArgument(0)).setId(7L); return 1; });
        assertThrows(IllegalStateException.class, () -> service.register("u@qq.com","123456","secret123"));
        verifyNoInteractions(memberships);
    }
    @Test void recoveryIgnoresNewRegistrationDomainPolicyAndNeverSendsToUnknownIdentity() {
        service.sendCode("old@other.test","recover","ip");
        verify(otp).claimSend("old@other.test","DEV_PASSWORD_RECOVER");
        verify(otp,never()).send(anyString(),anyString());
        verify(dispatcher).dispatch("old@other.test","DEV_PASSWORD_RECOVER",false);
    }
    @Test void recoveryRechecksLockedEmailBeforeConsumingCode() {
        User candidate=new User(); candidate.setId(7L);
        User locked=new User(); locked.setId(7L); locked.setStatus(1); locked.setEmail("changed@qq.com"); locked.setEmailBoundAt(java.time.LocalDateTime.now());
        when(identities.find("old@qq.com")).thenReturn(candidate);
        when(users.selectOne(any())).thenReturn(locked);
        when(identities.email(7L)).thenReturn("old@qq.com");
        assertThrows(IllegalArgumentException.class, () -> service.recover("old@qq.com","123456","secret123"));
        verifyNoInteractions(otp);
        verify(users,never()).update(isNull(),any());
    }
}
