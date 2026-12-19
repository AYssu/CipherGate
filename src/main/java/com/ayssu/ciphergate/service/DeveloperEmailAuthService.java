package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.ayssu.ciphergate.portal.service.PortalOtpService;
import com.ayssu.ciphergate.service.mail.SystemSmtpMailService;
import com.ayssu.ciphergate.util.PasswordPolicy;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class DeveloperEmailAuthService {
    private final UserMapper users;
    private final UserService userService;
    private final UserMembershipService memberships;
    private final DeveloperEmailIdentityService identities;
    private final PortalOtpService otp;
    private final PublicAbuseGuard guard;
    private final SystemSmtpMailService mail;
    private final SystemConfigService config;
    private final DeveloperEmailDispatcher dispatcher;
    private static final BCryptPasswordEncoder PASSWORDS = new BCryptPasswordEncoder();
    private static final String REGISTER = "DEV_REGISTER";
    private static final String RECOVER = "DEV_PASSWORD_RECOVER";

    public Map<String, Object> options() { return Map.of("mailReady", mail.isMailEnabledAndConfigured(),
            "registrationReady", users.countActivePlatformAdministrators() > 0,
            "allowedEmailDomains", com.ayssu.ciphergate.util.RegistrationEmailPolicy.domains(domainPolicy())); }
    private String domainPolicy() { return config.getConfigValueStrict("developer.registration.emailDomains"); }
    private void requireRegistrationReady() {
        if (users.countActivePlatformAdministrators() == 0)
            throw new IllegalStateException("平台尚未完成管理员初始化，请联系管理员");
    }

    public void sendCode(String value, String action, String ip) {
        String email = DeveloperEmailIdentityService.normalize(value);
        String purpose = purpose(action);
        if (!mail.isMailEnabledAndConfigured()) throw new IllegalStateException("邮件服务暂不可用");
        if (REGISTER.equals(purpose)) {
            requireRegistrationReady();
            com.ayssu.ciphergate.util.RegistrationEmailPolicy.requireAllowed(email, domainPolicy());
        }
        guard.check("developer-email-send-ip", ip, 12, Duration.ofHours(1));
        guard.check("all-mail", "global", 1000, Duration.ofHours(1));
        otp.claimSend(email, purpose);
        dispatcher.dispatch(email, purpose, REGISTER.equals(purpose));
    }

    @Transactional(rollbackFor = Exception.class)
    public Long register(String value, String code, String password) {
        String email = DeveloperEmailIdentityService.normalize(value);
        PasswordPolicy.validate(password);
        guard.check("developer-register-submit", email, 10, Duration.ofMinutes(15));
        requireRegistrationReady();
        com.ayssu.ciphergate.util.RegistrationEmailPolicy.requireAllowed(email, domainPolicy());
        otp.verify(email, REGISTER, code, true);
        if (!identities.available(email, null)) throw new IllegalArgumentException("该邮箱无法注册，请登录原账号或找回密码");
        User user = new User();
        user.setLogin("email_" + UUID.randomUUID().toString().replace("-", ""));
        user.setName(email.substring(0, email.indexOf('@')));
        user.setEmail(email); user.setEmailBoundAt(LocalDateTime.now());
        user.setPassword(PASSWORDS.encode(password)); user.setStatus(1);
        user.setCreatedAt(LocalDateTime.now()); user.setUpdatedAt(LocalDateTime.now());
        if (users.insert(user) != 1) throw new IllegalStateException("注册失败，请重试");
        identities.claim(user.getId(), email);
        // Public email registration never grants administrator privileges.
        if (users.assignDeveloperRole(user.getId()) != 1) throw new IllegalStateException("默认角色未配置，请联系管理员");
        memberships.initMembershipForUser(user.getId());
        return user.getId();
    }

    @Transactional(rollbackFor = Exception.class)
    public void recover(String value, String code, String password) {
        String email = DeveloperEmailIdentityService.normalize(value);
        guard.check("developer-recover-submit", email, 10, Duration.ofMinutes(15));
        PasswordPolicy.validate(password);
        User candidate = identities.find(email);
        if (candidate == null) throw new IllegalArgumentException("验证码无效或已过期");
        User user = lock(candidate.getId());
        if (user.getEmailBoundAt() == null || user.getEmail() == null || !email.equalsIgnoreCase(user.getEmail().trim())
                || !email.equals(identities.email(user.getId()))) throw new IllegalArgumentException("邮箱已变更，请重新获取验证码");
        otp.verify(email, RECOVER, code, true);
        updatePassword(user.getId(), password);
    }

    public void sendPasswordCode(Long userId, String ip) {
        User user = userService.getById(userId);
        requireActive(user);
        if (user.getEmailBoundAt() == null) throw new IllegalArgumentException("请先验证并绑定邮箱");
        String email = DeveloperEmailIdentityService.normalize(user.getEmail());
        guard.check("developer-password-code", String.valueOf(userId), 6, Duration.ofHours(1));
        guard.check("developer-email-send-ip", ip, 12, Duration.ofHours(1));
        guard.check("all-mail", "global", 1000, Duration.ofHours(1));
        otp.claimSend(email, "DEV_PASSWORD_SET:" + userId);
        otp.send(email, "DEV_PASSWORD_SET:" + userId);
    }

    @Transactional(rollbackFor = Exception.class)
    public void setPassword(Long userId, String password, String code) {
        User user = lock(userId);
        PasswordPolicy.validate(password);
        if (user.getEmailBoundAt() == null) throw new IllegalArgumentException("请先验证并绑定邮箱");
        String email = DeveloperEmailIdentityService.normalize(user.getEmail());
        otp.verify(email, "DEV_PASSWORD_SET:" + userId, code, true);
        identities.claim(userId, email);
        updatePassword(userId, password);
    }

    private User lock(Long id) {
        User user = users.selectOne(new LambdaQueryWrapper<User>().eq(User::getId, id).last("FOR UPDATE"));
        requireActive(user); return user;
    }
    private static void requireActive(User user) {
        if (user == null || !Integer.valueOf(1).equals(user.getStatus())) throw new IllegalArgumentException("账号不可用");
    }
    private void updatePassword(Long id, String password) {
        if (users.update(null, new LambdaUpdateWrapper<User>().eq(User::getId, id)
                .set(User::getPassword, PASSWORDS.encode(password)).set(User::getUpdatedAt, LocalDateTime.now())) != 1)
            throw new IllegalStateException("密码更新失败，请重试");
    }
    private static String purpose(String action) {
        return switch (action) { case "register" -> REGISTER; case "recover" -> RECOVER;
            default -> throw new IllegalArgumentException("验证用途无效"); };
    }
}
