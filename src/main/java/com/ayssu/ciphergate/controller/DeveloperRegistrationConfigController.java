package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.annotation.RequirePermission;
import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.service.SystemConfigService;
import com.ayssu.ciphergate.service.UserService;
import com.ayssu.ciphergate.util.AuthUtils;
import com.ayssu.ciphergate.util.RegistrationEmailPolicy;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/config/developer-registration")
@RequiredArgsConstructor
public class DeveloperRegistrationConfigController {
    private final SystemConfigService config;
    private final UserService users;
    public record Policy(@NotNull @Size(max=4000) String allowedEmailDomains) { }
    @GetMapping
    @RequirePermission("CONFIG_LIST")
    public Result<Policy> get() {
        requireAdmin();
        String value = config.getConfigValueStrict("developer.registration.emailDomains");
        return Result.success(new Policy(value == null ? "" : value));
    }
    @PutMapping
    @RequirePermission("CONFIG_UPDATE")
    public Result<Void> update(@Valid @RequestBody Policy policy) {
        requireAdmin();
        config.setConfigValue("developer.registration.emailDomains", RegistrationEmailPolicy.normalize(policy.allowedEmailDomains()), "开发者注册允许的邮箱后缀", false);
        return Result.success("开发者注册设置已保存", null);
    }
    private void requireAdmin() {
        var user = AuthUtils.getCurrentUser();
        if (user == null || !users.hasRole(user.getId(), "SUPER_ADMIN"))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "仅超级管理员可设置开发者注册规则");
    }
    @ExceptionHandler(IllegalArgumentException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public Result<Void> invalid(IllegalArgumentException ex) { return Result.badRequest(ex.getMessage()); }
}
