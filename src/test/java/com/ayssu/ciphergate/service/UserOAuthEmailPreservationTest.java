package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.ayssu.ciphergate.service.impl.UserServiceImpl;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** An OAuth refresh racing with mailbox verification must never restore its stale email snapshot. */
@ExtendWith(MockitoExtension.class)
@SuppressWarnings("unchecked")
class UserOAuthEmailPreservationTest {
    @Mock UserMapper mapper;
    UserServiceImpl service;
    User stale, verified;
    final LocalDateTime boundAt = LocalDateTime.of(2026, 12, 16, 12, 0);

    @BeforeEach void fixture() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "oauth-mail-test"), User.class);
        service = new UserServiceImpl(mapper);
        stale = new User(); stale.setId(7L); stale.setGithubId("1234"); stale.setLogin("alice");
        stale.setEmail("old-unverified@example.test");
        verified = new User(); verified.setId(7L); verified.setGithubId("1234"); verified.setLogin("alice");
        verified.setEmail("verified@example.test"); verified.setEmailBoundAt(boundAt);
    }

    @Test void explicitOauthRefreshUpdatesOnlyOwnedFieldsAndReturnsTheFreshVerifiedMailbox() {
        when(mapper.selectOne(any(QueryWrapper.class))).thenReturn(stale);
        when(mapper.selectById(7L)).thenReturn(verified);
        User result = service.createOrUpdateUser("1234", "alice-new", "Alice", "provider@example.test", "https://example.test/avatar", "test-only-token");
        assertSame(verified, result);
        assertVerifiedMailbox(result);
        var update = capturedUpdate();
        String sql = update.getSqlSet();
        assertTrue(sql.contains("login=")); assertTrue(sql.contains("name=")); assertTrue(sql.contains("avatar_url="));
        assertTrue(sql.contains("access_token="));
        assertNoMailboxWrite(update);
        assertEquals("old-unverified@example.test", stale.getEmail()); assertNull(stale.getEmailBoundAt());
    }

    @Test void oauthLoginWithAStaleEntityCannotOverwriteANewlyVerifiedEmailOrMarker() {
        when(mapper.selectOne(any(QueryWrapper.class))).thenReturn(stale);
        when(mapper.selectById(7L)).thenReturn(verified);
        var principal = new DefaultOAuth2User(List.of(new SimpleGrantedAuthority("ROLE_USER")),
                Map.of("id", 1234, "login", "alice", "name", "Alice", "email", "provider@example.test", "avatar_url", "https://example.test/avatar"), "login");
        User result = service.findOrCreateUser(principal);
        assertSame(verified, result);
        assertVerifiedMailbox(result);
        var update = capturedUpdate();
        assertTrue(update.getSqlSet().contains("last_login_at="));
        assertNoMailboxWrite(update);
        assertEquals("old-unverified@example.test", stale.getEmail()); assertNull(stale.getEmailBoundAt());
    }

    @Test void updatingLastLoginNeverRewritesTheMailboxOrItsVerificationMarker() {
        service.updateLastLoginTime(7L);
        var update = capturedUpdate();
        assertTrue(update.getSqlSet().startsWith("last_login_at="));
        assertNoMailboxWrite(update);
        verify(mapper, never()).selectById(anyLong());
        verify(mapper, never()).selectOne(any(QueryWrapper.class));
    }

    private LambdaUpdateWrapper<User> capturedUpdate() {
        var captured = ArgumentCaptor.forClass(LambdaUpdateWrapper.class);
        verify(mapper).update(isNull(), captured.capture());
        verify(mapper, never()).updateById(any(User.class));
        return captured.getValue();
    }

    private void assertNoMailboxWrite(LambdaUpdateWrapper<User> update) {
        assertFalse(update.getSqlSet().contains("email"));
        assertFalse(update.getSqlSet().contains("email_bound_at"));
        assertTrue(update.getSqlSegment().contains("id ="));
        assertTrue(update.getParamNameValuePairs().containsValue(7L));
        assertFalse(update.getParamNameValuePairs().containsValue(stale.getEmail()));
        assertFalse(update.getParamNameValuePairs().containsValue("provider@example.test"));
    }

    private void assertVerifiedMailbox(User result) {
        assertEquals("verified@example.test", result.getEmail());
        assertEquals(boundAt, result.getEmailBoundAt());
        assertFalse(result.isEmailBindingRequired());
    }
}
