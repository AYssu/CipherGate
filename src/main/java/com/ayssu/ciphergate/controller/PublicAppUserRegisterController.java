package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.dto.AppUserRegisterSendCodeRequest;
import com.ayssu.ciphergate.dto.AppUserRegisterSubmitRequest;
import com.ayssu.ciphergate.service.AppUserRegisterVerificationService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.util.StringUtils;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.ayssu.ciphergate.util.IpUtil;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
/**
 * 应用终端用户自助注册（公开接口，无需登录）。
 */
@Slf4j
@RestController
@RequestMapping("/api/public/app-user/register")
@RequiredArgsConstructor
@Validated
@Tag(name = "公开-应用用户注册", description = "自助注册发送验证码与提交")
public class PublicAppUserRegisterController {

    private final AppUserRegisterVerificationService registerVerificationService;
    private final com.ayssu.ciphergate.service.PublicChallengeService challenges;
    private final com.ayssu.ciphergate.service.PublicAbuseGuard abuseGuard;
    private final ApplicationMapper applicationMapper;

    @GetMapping("/options/{appId}")
    @Operation(summary = "获取应用注册选项", description = "返回应用名称和注册邮箱后缀提示，不返回内部配置")
    public Result<java.util.Map<String, Object>> options(@org.springframework.web.bind.annotation.PathVariable Long appId) {
        if (appId == null || appId <= 0) return Result.notFound("应用不存在");
        var app = applicationMapper.selectById(appId);
        if (app == null || !Integer.valueOf(1).equals(app.getStatus())) return Result.notFound("应用不存在或未启用");
        var data = new java.util.LinkedHashMap<String, Object>();
        data.put("id", app.getId());
        data.put("appName", app.getAppName());
        data.put("allowedEmailDomains", com.ayssu.ciphergate.util.RegistrationEmailPolicy.domains(app.getRegistrationEmailDomains()));
        return Result.success(data);
    }

    @PostMapping("/send-email-code")
    @Operation(summary = "发送注册邮箱验证码", description = "验证码写入 Redis，3 分钟有效，仅用于注册；60 秒内不可重复发送同一邮箱")
    public Result<Void> sendEmailCode(@Valid @RequestBody AppUserRegisterSendCodeRequest body, HttpServletRequest request) {
        challenges.verify("register-email", resolveClientIp(request), body.getAppId() + ":" + body.getEmail().trim().toLowerCase(java.util.Locale.ROOT), body);
        try {
            registerVerificationService.sendRegisterEmailVerificationCode(
                    body.getAppId(), body.getEmail(), resolveClientIp(request));
            return Result.success("验证码已发送，请查收邮件（3 分钟内有效）", null);
        } catch (IllegalArgumentException e) {
            return Result.badRequest(e.getMessage());
        } catch (IllegalStateException e) {
            if (e.getMessage() != null && e.getMessage().startsWith("邮件")) {
                return Result.error(e.getMessage());
            }
            return Result.badRequest(e.getMessage());
        } catch (org.springframework.web.server.ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("发送注册验证码异常: errorType={}", e.getClass().getSimpleName());
            return Result.error("发送失败，请稍后重试");
        }
    }

    @PostMapping("/submit")
    @Operation(summary = "提交注册", description = "校验邮箱验证码（一次性）后创建终端用户；用户名用于登录")
    public Result<Void> submit(@Valid @RequestBody AppUserRegisterSubmitRequest body, HttpServletRequest http) {
        abuseGuard.check("register-submit-ip", resolveClientIp(http), 30, java.time.Duration.ofMinutes(15));
        abuseGuard.check("register-submit-email", body.getAppId() + ":" + body.getEmail().trim().toLowerCase(java.util.Locale.ROOT), 10, java.time.Duration.ofMinutes(15));
        try {
            registerVerificationService.completeSelfRegister(
                    body.getAppId(), body.getUsername(), body.getEmail(), body.getEmailCode(), body.getPassword());
            return Result.success("注册成功", null);
        } catch (IllegalArgumentException | IllegalStateException e) {
            return Result.badRequest(e.getMessage());
        } catch (org.springframework.web.server.ResponseStatusException e) {
            throw e;
        } catch (Exception e) {
            log.error("自助注册提交异常: errorType={}", e.getClass().getSimpleName());
            return Result.error("注册失败，请稍后重试");
        }
    }

    private static String resolveClientIp(HttpServletRequest request) {
        return IpUtil.getIpAddr(request);
    }
}
