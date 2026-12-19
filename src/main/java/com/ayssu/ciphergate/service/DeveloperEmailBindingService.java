package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.ayssu.ciphergate.portal.service.PortalOtpService;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class DeveloperEmailBindingService {
    private final UserMapper users;
    private final PortalOtpService otp;
    private final PublicAbuseGuard guard;
    private final DeveloperEmailIdentityService identities;

    public void sendCode(Long userId, String email, String ip) {
        requireGithubAccount(users.selectById(userId));
        String normalized = normalize(email);
        guard.check("developer-bind-user", String.valueOf(userId), 6, Duration.ofHours(1));
        guard.check("developer-bind-ip", ip, 12, Duration.ofHours(1));
        otp.claimSend(normalized, purpose(userId));
        otp.send(normalized, purpose(userId));
    }

    @Transactional(rollbackFor = Exception.class)
    public void bind(Long userId, String email, String code) {
        User user = users.selectOne(new LambdaQueryWrapper<User>().eq(User::getId, userId).last("FOR UPDATE"));
        requireGithubAccount(user);
        String normalized = normalize(email);
        otp.verify(normalized, purpose(userId), code, true);
        identities.claim(userId, normalized);
        LocalDateTime now = LocalDateTime.now();
        if (users.update(null, new LambdaUpdateWrapper<User>().eq(User::getId, userId)
                .set(User::getEmail, normalized).set(User::getEmailBoundAt, now).set(User::getUpdatedAt, now)) != 1)
            throw new IllegalStateException("邮箱绑定失败，请重试");
    }

    private static void requireGithubAccount(User user) {
        if (user == null || !Integer.valueOf(1).equals(user.getStatus())
                || user.getGithubId() == null || user.getGithubId().isBlank())
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "当前账号不能进行 GitHub 邮箱绑定");
    }

    private static String normalize(String email) {
        String normalized = email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
        if (!AppUserAdminNotificationService.validEmail(normalized)) throw new IllegalArgumentException("请输入有效邮箱");
        return normalized;
    }

    private static String purpose(Long id) { return "DEV_EMAIL_BIND:" + id; }
}
