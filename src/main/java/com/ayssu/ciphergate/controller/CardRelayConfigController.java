package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.annotation.RequirePermission;
import com.ayssu.ciphergate.annotation.ActivityLog;
import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.util.AuthUtils;
import com.ayssu.ciphergate.util.CardRelayIps;
import com.ayssu.ciphergate.util.SecurityUtils;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/config/card-relay/{appId}")
@RequiredArgsConstructor
public class CardRelayConfigController {
    private final ApplicationMapper applications;
    private final SecurityUtils security;

    public record Policy(@NotNull @Size(max = 1024) String ips) {}

    @GetMapping
    @RequirePermission("CONFIG_LIST")
    public Result<Policy> get(@PathVariable Long appId) {
        requireAdmin();
        Application app = applications.selectById(appId);
        if (app == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "应用不存在");
        return Result.success(new Policy(java.util.Objects.requireNonNullElse(app.getCardRelayIps(), "")));
    }

    @PutMapping
    @RequirePermission("CONFIG_UPDATE")
    @ActivityLog(actionType = "UPDATE", actionTarget = "APPLICATION", description = "更新应用接口调用白名单")
    public Result<Policy> update(@PathVariable Long appId, @Valid @RequestBody Policy policy) {
        requireAdmin();
        String normalized;
        try {
            normalized = CardRelayIps.normalize(policy.ips());
        } catch (IllegalArgumentException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, invalid.getMessage());
        }
        int updated = applications.update(null, new LambdaUpdateWrapper<Application>()
                .eq(Application::getId, appId)
                .set(Application::getCardRelayIps, normalized));
        if (updated == 0 && applications.selectById(appId) == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "应用不存在");
        }
        return Result.success(new Policy(normalized));
    }

    private void requireAdmin() {
        var user = AuthUtils.getCurrentUser();
        if (user == null || !security.isAdmin(user.getId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "仅管理员可配置应用接口调用白名单");
        }
    }
}
