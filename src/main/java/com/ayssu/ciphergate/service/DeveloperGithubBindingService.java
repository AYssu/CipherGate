package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.Serializable;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.UUID;

/** Explicit account linking is distinct from logging in or merging two existing accounts. */
@Service
@RequiredArgsConstructor
public class DeveloperGithubBindingService {
    public static final String TICKET = "developer.github.ticket";
    public static final String INTENT = "developer.github.intent";
    public static final String RESULT = "developer.github.result";
    private final UserMapper users;
    private final PublicAbuseGuard guard;
    private static final BCryptPasswordEncoder PASSWORDS = new BCryptPasswordEncoder();
    public record Intent(Long userId, String passwordHash, String token, Instant expiresAt) implements Serializable {
        @Override public String toString() { return "GithubBindingIntent[userId=" + userId + "]"; }
    }

    public String begin(User current, String password, String ip, HttpSession session) {
        guard.check("developer-github-bind", String.valueOf(current.getId()), 8, Duration.ofMinutes(15));
        guard.check("developer-github-bind-ip", ip, 20, Duration.ofMinutes(15));
        User user = users.selectById(current.getId());
        if (user == null || !Integer.valueOf(1).equals(user.getStatus()) || user.isEmailBindingRequired()
                || user.getPassword() == null || user.getPassword().isBlank()
                || password == null || password.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 72
                || !PASSWORDS.matches(password, user.getPassword())) throw new IllegalArgumentException("当前密码不正确");
        if (user.getGithubId() != null) throw new IllegalArgumentException("账号已绑定 GitHub");
        String token = UUID.randomUUID().toString();
        session.removeAttribute(INTENT); session.removeAttribute(RESULT);
        session.setAttribute(TICKET, new Intent(user.getId(), user.getPassword(), token, Instant.now().plusSeconds(300)));
        return "/api/oauth2/authorization/github?binding=" + token;
    }

    public void authorize(HttpServletRequest request, String token, String state) {
        HttpSession session = request.getSession(false);
        Object saved = session == null ? null : session.getAttribute(TICKET);
        if (!(saved instanceof Intent intent) || !intent.token().equals(token)) throw new IllegalArgumentException("绑定请求已失效，请重新操作");
        validateSession(request, intent);
        session.removeAttribute(TICKET);
        session.setAttribute(INTENT, new Intent(intent.userId(), intent.passwordHash(), state, intent.expiresAt()));
    }

    /** Called only after Spring Security validated the saved OAuth authorization request/state. */
    @Transactional(rollbackFor = Exception.class)
    public User complete(HttpServletRequest request, OAuth2User github) {
        HttpSession session = request.getSession(false);
        Object saved = session == null ? null : session.getAttribute(INTENT);
        if (!(saved instanceof Intent intent) || !intent.token().equals(request.getParameter("state"))) return null;
        session.removeAttribute(INTENT);
        session.setAttribute(RESULT, "failed");
        validateSession(request, intent);
        Object id = github.getAttribute("id");
        String githubId = id == null ? "" : id.toString();
        if (!githubId.matches("[0-9]{1,50}")) throw new IllegalArgumentException("无法验证 GitHub 账号");
        Object login = github.getAttribute("login");
        String githubLogin = login == null ? "" : login.toString();
        if (!githubLogin.matches("[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?"))
            throw new IllegalArgumentException("无法验证 GitHub 账号名");
        User user = users.selectOne(new LambdaQueryWrapper<User>().eq(User::getId, intent.userId()).last("FOR UPDATE"));
        if (user == null || !Integer.valueOf(1).equals(user.getStatus()) || user.getGithubId() != null
                || !java.util.Objects.equals(user.getPassword(), intent.passwordHash()))
            throw new IllegalArgumentException("账号状态已变化，请重新操作");
        try {
            if (users.update(null, new LambdaUpdateWrapper<User>().eq(User::getId, user.getId()).isNull(User::getGithubId)
                    .set(User::getGithubId, githubId).set(User::getLogin, githubLogin).set(User::getUpdatedAt, LocalDateTime.now())) != 1)
                throw new IllegalArgumentException("绑定失败，请重试");
        } catch (DuplicateKeyException ex) {
            throw new IllegalArgumentException("此 GitHub 已关联其他账号，不能自动合并");
        }
        session.setAttribute(RESULT, "linked");
        return users.selectById(user.getId());
    }

    private void validateSession(HttpServletRequest request, Intent intent) {
        HttpSession session = request.getSession(false);
        if (Instant.now().isAfter(intent.expiresAt()) || session == null
                || !(session.getAttribute("user") instanceof User user) || !user.getId().equals(intent.userId()))
            throw new IllegalArgumentException("绑定请求已失效，请重新登录后操作");
    }
}
