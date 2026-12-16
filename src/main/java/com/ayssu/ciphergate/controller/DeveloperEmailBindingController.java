package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.service.DeveloperEmailBindingService;
import com.ayssu.ciphergate.service.UserService;
import com.ayssu.ciphergate.service.SystemConfigService;
import com.ayssu.ciphergate.service.mail.SystemSmtpMailService;
import com.ayssu.ciphergate.util.IpUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Max;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Binding is available without business permissions, but requires an authenticated developer session and CSRF. */
@RestController
@RequestMapping("/api/user/email-binding")
@RequiredArgsConstructor
public class DeveloperEmailBindingController {
    private final DeveloperEmailBindingService binding;
    private final UserService users;
    private final SystemSmtpMailService mail;
    private final SystemConfigService config;

    public record SendCodeRequest(@NotBlank @Email @Size(max = 254) String email) { }
    public record BindRequest(@NotBlank @Email @Size(max = 254) String email,
                              @NotBlank @Pattern(regexp = "[0-9]{6}") String code) { }

    public record MailSetupRequest(@NotBlank @Size(max = 254) String smtpHost,
                                   @Min(1) @Max(65535) int smtpPort,
                                   @NotBlank @Size(max = 254) String smtpUsername,
                                   @NotBlank @Size(max = 1024) String smtpPassword,
                                   @NotBlank @Email @Size(max = 254) String fromEmail) { }

    @GetMapping("/options")
    public Result<java.util.Map<String, Boolean>> options(HttpSession session) {
        User user = current(session);
        return Result.success(java.util.Map.of("mailReady", mail.isMailEnabledAndConfigured(),
                "canConfigureMail", users.hasRole(user.getId(), "SUPER_ADMIN")));
    }

    /** Only SMTP setup is available here, so a fresh installation can complete email verification. */
    @PostMapping("/mail-setup")
    @org.springframework.transaction.annotation.Transactional
    public Result<Void> setupMail(@Valid @RequestBody MailSetupRequest body, HttpSession session) {
        if (!users.hasRole(current(session).getId(), "SUPER_ADMIN"))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "仅超级管理员可以设置邮件服务");
        config.setConfigValue("email.smtp.host", body.smtpHost().trim(), "SMTP 主机", false);
        config.setConfigValue("email.smtp.port", String.valueOf(body.smtpPort()), "SMTP 端口", false);
        config.setConfigValue("email.smtp.username", body.smtpUsername().trim(), "SMTP 用户名", false);
        config.setConfigValue("email.smtp.password", body.smtpPassword(), "SMTP 密码", true);
        config.setConfigValue("email.from", body.fromEmail().trim(), "发件人邮箱", false);
        config.setConfigValue("email.enabled", "true", "邮箱通知开关", false);
        return Result.success("邮件服务设置已保存，请获取验证码验证邮箱", null);
    }

    @PostMapping("/send-code")
    public Result<Void> sendCode(@Valid @RequestBody SendCodeRequest body, HttpServletRequest request) {
        binding.sendCode(current(request.getSession(false)).getId(), body.email(), IpUtil.getIpAddr(request));
        return Result.success("验证码已发送，有效期五分钟", null);
    }

    @PostMapping("/confirm")
    public Result<Void> confirm(@Valid @RequestBody BindRequest body, HttpSession session) {
        binding.bind(current(session).getId(), body.email(), body.code());
        return Result.success("邮箱已绑定", null);
    }

    @ExceptionHandler({IllegalArgumentException.class, IllegalStateException.class})
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public Result<Void> invalidBinding(RuntimeException error) {
        return Result.badRequest(error.getMessage());
    }

    private static User current(HttpSession session) {
        if (session == null || !(session.getAttribute("user") instanceof User user))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "请先登录");
        return user;
    }
}
