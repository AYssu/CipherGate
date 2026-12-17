package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.portal.entity.ApplicationEpayConfig;
import com.ayssu.ciphergate.portal.mapper.ApplicationEpayConfigMapper;
import com.ayssu.ciphergate.util.AuthUtils;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@Slf4j
@RestController
@RequestMapping("/api/applications")
@Tag(name = "应用支付配置", description = "应用创建者配置易支付 / 超管开启购买")
@RequiredArgsConstructor
public class ApplicationEpayConfigController {

    private final ApplicationEpayConfigMapper epayConfigMapper;
    private final ApplicationMapper applicationMapper;

    @GetMapping("/{appId}/epay-config")
    @Operation(summary = "获取应用易支付配置")
    public Result<ApplicationEpayConfig> getConfig(@PathVariable Long appId) {
        Result<Void> access = checkAccess(appId);
        if (access != null) return Result.error(access.getCode(), access.getMessage());
        ApplicationEpayConfig config = epayConfigMapper.selectOne(
            new LambdaQueryWrapper<ApplicationEpayConfig>()
                .eq(ApplicationEpayConfig::getAppId, appId)
        );
        return Result.success(config);
    }

    @PostMapping("/{appId}/epay-config")
    @Operation(summary = "保存应用易支付配置")
    public Result<Void> saveConfig(@PathVariable Long appId, @RequestBody Map<String, String> body) {
        Result<Void> access = checkAccess(appId);
        if (access != null) return Result.error(access.getCode(), access.getMessage());
        if (body == null) return Result.badRequest("请提供支付配置");

        ApplicationEpayConfig config = epayConfigMapper.selectOne(
            new LambdaQueryWrapper<ApplicationEpayConfig>()
                .eq(ApplicationEpayConfig::getAppId, appId)
        );

        if (config == null) {
            config = new ApplicationEpayConfig();
            config.setAppId(appId);
            config.setEnabled(false);
        }

        // Only explicitly supplied settings may change; a blank secret keeps the saved key.
        String epayUrl = nonBlank(body.get("epayUrl"));
        String epayPid = nonBlank(body.get("epayPid"));
        String epayKey = body.get("epayKey");
        if (epayUrl != null) config.setEpayUrl(epayUrl);
        if (epayPid != null) config.setEpayPid(epayPid);
        if (epayKey != null && !epayKey.isBlank()) config.setEpayKey(epayKey);
        if (body.containsKey("notifyUrl")) config.setNotifyUrl(nonBlank(body.get("notifyUrl")));
        if (body.containsKey("returnUrl")) config.setReturnUrl(nonBlank(body.get("returnUrl")));

        if (config.getId() == null) {
            if (epayConfigMapper.insert(config) != 1) throw new IllegalStateException("支付配置保存失败");
        } else {
            // Explicit SET also clears nullable callbacks; updateById skips null properties.
            // Updating only supplied fields preserves concurrent changes to other settings.
            LambdaUpdateWrapper<ApplicationEpayConfig> update = new LambdaUpdateWrapper<ApplicationEpayConfig>()
                .eq(ApplicationEpayConfig::getId, config.getId())
                .eq(ApplicationEpayConfig::getAppId, appId);
            boolean changed = false;
            if (epayUrl != null) { update.set(ApplicationEpayConfig::getEpayUrl, epayUrl); changed = true; }
            if (epayPid != null) { update.set(ApplicationEpayConfig::getEpayPid, epayPid); changed = true; }
            if (epayKey != null && !epayKey.isBlank()) { update.set(ApplicationEpayConfig::getEpayKey, epayKey); changed = true; }
            if (body.containsKey("notifyUrl")) { update.set(ApplicationEpayConfig::getNotifyUrl, config.getNotifyUrl()); changed = true; }
            if (body.containsKey("returnUrl")) { update.set(ApplicationEpayConfig::getReturnUrl, config.getReturnUrl()); changed = true; }
            if (changed && epayConfigMapper.update(null, update) != 1) throw new IllegalStateException("支付配置保存失败");
        }

        log.info("保存应用易支付配置: appId={}", appId);
        return Result.success("保存成功", null);
    }

    private static String nonBlank(String value) { return value == null || value.isBlank() ? null : value.trim(); }

    @PostMapping("/{appId}/toggle-payment")
    @Operation(summary = "开启/关闭应用购买功能（仅超管）")
    @org.springframework.transaction.annotation.Transactional
    public Result<Void> togglePayment(@PathVariable Long appId, @RequestBody Map<String, Boolean> body) {
        User user = AuthUtils.getCurrentUser();
        if (user == null) {
            return Result.error(401, "未登录");
        }

        // 仅超管可操作
        if (user.getRoles() == null || user.getRoles().stream()
                .noneMatch(r -> "SUPER_ADMIN".equals(r.getRoleCode()))) {
            return Result.error(403, "仅超级管理员可操作");
        }

        Boolean enabled = body == null ? null : body.get("enabled");
        if (enabled == null) return Result.badRequest("请选择是否开启支付");
        // Serialize the two switches without rewriting unrelated application/config fields.
        Application app = applicationMapper.selectOne(new LambdaQueryWrapper<Application>()
                .eq(Application::getId, appId).last("FOR UPDATE"));
        if (app == null) return Result.badRequest("应用不存在");
        ApplicationEpayConfig config = epayConfigMapper.selectOne(
                new LambdaQueryWrapper<ApplicationEpayConfig>().eq(ApplicationEpayConfig::getAppId, appId));
        if (enabled && (config == null || nonBlank(config.getEpayUrl()) == null
                || nonBlank(config.getEpayPid()) == null || nonBlank(config.getEpayKey()) == null)) {
            return Result.badRequest("请先配置易支付参数后再开启");
        }
        if (applicationMapper.update(null, new LambdaUpdateWrapper<Application>()
                .eq(Application::getId, appId).set(Application::getPortalPaymentEnabled, enabled)) != 1) {
            throw new IllegalStateException("应用支付状态保存失败");
        }
        if (config != null && epayConfigMapper.update(null, new LambdaUpdateWrapper<ApplicationEpayConfig>()
                .eq(ApplicationEpayConfig::getId, config.getId()).eq(ApplicationEpayConfig::getAppId, appId)
                .set(ApplicationEpayConfig::getEnabled, enabled)
                .set(ApplicationEpayConfig::getUpdatedAt, java.time.LocalDateTime.now())) != 1) {
            throw new IllegalStateException("支付配置状态保存失败");
        }

        log.info("应用购买功能状态变更: appId={}, enabled={}, operator={}", appId, enabled, user.getLogin());
        return Result.success(enabled ? "已开启" : "已关闭", null);
    }

    /**
     * 检查访问权限：超管可操作所有应用，普通用户只能操作自己的应用
     */
    private Result<Void> checkAccess(Long appId) {
        User user = AuthUtils.getCurrentUser();
        if (user == null) {
            return Result.error(401, "未登录");
        }

        // 超管可以操作所有应用
        if (user.getRoles() != null && user.getRoles().stream()
                .anyMatch(r -> "SUPER_ADMIN".equals(r.getRoleCode()))) {
            return null;
        }

        // 普通用户只能操作自己的应用
        Application app = applicationMapper.selectById(appId);
        if (app == null) {
            return Result.badRequest("应用不存在");
        }
        if (!app.getOwnerId().equals(user.getId())) {
            return Result.error(403, "无权操作此应用");
        }

        return null;
    }
}
