package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.ayssu.ciphergate.portal.service.PortalOtpService;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DeveloperEmailBindingServiceTest {
    UserMapper users = mock(UserMapper.class);
    PortalOtpService otp = mock(PortalOtpService.class);
    PublicAbuseGuard guard = mock(PublicAbuseGuard.class);
    DeveloperEmailBindingService service = new DeveloperEmailBindingService(users, otp, guard, mock(DeveloperEmailIdentityService.class));
    User user;

    @BeforeEach void setup() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "binding-tests"), User.class);
        user = new User(); user.setId(7L); user.setGithubId("42"); user.setStatus(1);
        when(users.selectById(7L)).thenReturn(user);
        when(users.selectOne(any())).thenReturn(user);
        when(users.update(isNull(), any())).thenReturn(1);
    }

    @Test void sendsPurposeAndAccountScopedOtpWithAbuseLimits() {
        service.sendCode(7L, " User@Example.test ", "127.0.0.1");
        verify(guard).check(eq("developer-bind-user"), eq("7"), eq(6L), any());
        verify(guard).check(eq("developer-bind-ip"), eq("127.0.0.1"), eq(12L), any());
        verify(otp).claimSend("user@example.test", "DEV_EMAIL_BIND:7");
        verify(otp).send("user@example.test", "DEV_EMAIL_BIND:7");
    }

    @Test void verifiesOtpBeforeUpdatingEmailAndVerificationMarker() {
        service.bind(7L, "User@Example.test", "123456");
        var order = inOrder(users, otp);
        order.verify(users).selectOne(any());
        order.verify(otp).verify("user@example.test", "DEV_EMAIL_BIND:7", "123456", true);
        order.verify(users).update(isNull(), argThat(wrapper -> {
            var update = (com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<User>) wrapper;
            assertTrue(update.getSqlSet().contains("email_bound_at"));
            assertTrue(update.getParamNameValuePairs().containsValue("user@example.test"));
            return true;
        }));
    }

    @Test void invalidOrAnotherAccountsCodeCannotBind() {
        doThrow(new IllegalArgumentException("验证码无效或已过期")).when(otp).verify(any(), any(), any(), eq(true));
        assertThrows(IllegalArgumentException.class, () -> service.bind(7L, "user@example.test", "000000"));
        verify(users, never()).update(isNull(), any());
    }

    @Test void disabledAndLocalAccountsCannotSendOrBind() {
        user.setStatus(0);
        assertThrows(ResponseStatusException.class, () -> service.sendCode(7L, "a@example.test", "ip"));
        user.setStatus(1); user.setGithubId(null);
        assertThrows(ResponseStatusException.class, () -> service.bind(7L, "a@example.test", "123456"));
        verifyNoInteractions(otp, guard);
    }

    @Test void databaseFailureDoesNotReportBindingSuccess() {
        when(users.update(isNull(), any())).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> service.bind(7L, "a@example.test", "123456"));
    }

    @Test void verifiedMarkerRequiredOnlyForGithubDevelopers() {
        user.setEmail("a@example.test");
        assertTrue(user.isEmailBindingRequired());
        user.setEmailBoundAt(java.time.LocalDateTime.now());
        assertFalse(user.isEmailBindingRequired());
        user.setEmail("");
        assertTrue(user.isEmailBindingRequired());
        user.setGithubId(null);
        assertFalse(user.isEmailBindingRequired());
    }
}
