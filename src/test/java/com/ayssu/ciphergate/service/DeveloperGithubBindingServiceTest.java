package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.core.user.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DeveloperGithubBindingServiceTest {
    UserMapper users=mock(UserMapper.class);
    DeveloperGithubBindingService service=new DeveloperGithubBindingService(users,mock(PublicAbuseGuard.class));
    User user;
    MockHttpServletRequest request;
    OAuth2User github=new DefaultOAuth2User(List.of(new org.springframework.security.core.authority.SimpleGrantedAuthority("ROLE_USER")),Map.of("id",42L,"login","github-user"),"login");
    @BeforeEach void fixture() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(),"github-link"),User.class);
        user=new User(); user.setId(7L);user.setEmail("u@example.test");user.setEmailBoundAt(java.time.LocalDateTime.now());user.setStatus(1);
        user.setPassword(new BCryptPasswordEncoder().encode("secret123"));
        when(users.selectById(7L)).thenReturn(user);when(users.selectOne(any())).thenReturn(user);when(users.update(isNull(),any())).thenReturn(1);
        request=new MockHttpServletRequest(); request.getSession().setAttribute("user",user);
    }
    void authorize() {
        String url=service.begin(user,"secret123","ip",request.getSession());
        service.authorize(request,url.substring(url.indexOf("binding=")+8),"oauth-state");
        request.setParameter("state","oauth-state");
    }
    @Test void bindingPreservesUserIdAndSingleUseStateInsteadOfCreatingAnotherAccount() {
        authorize();
        assertEquals(7L,service.complete(request,github).getId());
        assertEquals("linked",request.getSession().getAttribute(DeveloperGithubBindingService.RESULT));
        assertNull(service.complete(request,github));
        verify(users,never()).insert(any(User.class));
        verify(users).update(isNull(),argThat(w -> {
            var update=(com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<User>)w;
            assertFalse(update.getSqlSet().contains("password")); assertFalse(update.getSqlSet().contains("email"));
            return update.getParamNameValuePairs().containsValue("42");
        }));
    }
    @Test void wrongPasswordCannotIssueTicket() {
        assertThrows(IllegalArgumentException.class,()->service.begin(user,"wrong","ip",request.getSession()));
        assertNull(request.getSession().getAttribute(DeveloperGithubBindingService.TICKET));
    }
    @Test void mismatchedStateDoesNotWriteAndSwitchedSessionCannotLink() {
        authorize();request.setParameter("state","wrong");assertNull(service.complete(request,github));
        verify(users,never()).update(isNull(),any());
        request.setParameter("state","oauth-state"); User other=new User();other.setId(8L);request.getSession().setAttribute("user",other);
        assertThrows(IllegalArgumentException.class,()->service.complete(request,github));
        verify(users,never()).update(isNull(),any());
    }
    @Test void passwordChangeOrDisabledAccountCancelsPendingBinding() {
        authorize(); user.setPassword("changed");
        assertThrows(IllegalArgumentException.class,()->service.complete(request,github));
        verify(users,never()).update(isNull(),any());
    }
    @Test void existingGithubIdentityIsNeverMergedOrMoved() {
        authorize();
        when(users.update(isNull(),any())).thenThrow(new org.springframework.dao.DuplicateKeyException("private database details"));
        var error=assertThrows(IllegalArgumentException.class,()->service.complete(request,github));
        assertTrue(error.getMessage().contains("其他账号")); assertFalse(error.getMessage().contains("database"));
        assertEquals("failed",request.getSession().getAttribute(DeveloperGithubBindingService.RESULT));
    }
}
