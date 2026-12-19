package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.dto.PublicChallengeRequest;
import com.ayssu.ciphergate.service.DeveloperEmailAuthService;
import com.ayssu.ciphergate.service.PublicChallengeService;
import com.ayssu.ciphergate.util.IpUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth/email")
@RequiredArgsConstructor
public class DeveloperEmailAuthController {
    private final DeveloperEmailAuthService auth;
    private final PublicChallengeService challenges;
    private final com.ayssu.ciphergate.service.PublicAbuseGuard guard;
    public record CodeRequest(@NotBlank @Email @Size(max=254) String email,
                              @NotBlank @Pattern(regexp="register|recover") String action,
                              @NotNull @Valid PublicChallengeRequest challenge) { }
    public record CredentialRequest(@NotBlank @Email @Size(max=254) String email,
                                    @NotBlank @Pattern(regexp="[0-9]{6}") String code,
                                    @NotBlank @Size(min=6,max=50) String password) { }

    @GetMapping("/options")
    public Result<java.util.Map<String,Object>> options() { return Result.success(auth.options()); }

    @PostMapping("/send-code")
    public Result<Void> send(@Valid @RequestBody CodeRequest body, HttpServletRequest request) {
        String ip = IpUtil.getIpAddr(request);
        challenges.verify("developer-" + body.action(), ip, body.email().trim().toLowerCase(java.util.Locale.ROOT), body.challenge());
        auth.sendCode(body.email(), body.action(), ip);
        return Result.success("如该邮箱可用于此操作，验证码将发送至邮箱，有效期五分钟", null);
    }

    @PostMapping("/register")
    public Result<Void> register(@Valid @RequestBody CredentialRequest body, HttpServletRequest request) {
        guard.check("developer-register-submit-ip", IpUtil.getIpAddr(request), 30, java.time.Duration.ofMinutes(15));
        auth.register(body.email(), body.code(), body.password());
        return Result.success("注册成功，请使用邮箱和密码登录", null);
    }

    @PostMapping("/recover")
    public Result<Void> recover(@Valid @RequestBody CredentialRequest body, HttpServletRequest request) {
        guard.check("developer-recover-submit-ip", IpUtil.getIpAddr(request), 30, java.time.Duration.ofMinutes(15));
        auth.recover(body.email(), body.code(), body.password());
        return Result.success("密码已更新，请重新登录", null);
    }

    @ExceptionHandler({IllegalArgumentException.class, IllegalStateException.class})
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public Result<Void> invalid(RuntimeException ex) { return Result.badRequest(ex.getMessage()); }
}
