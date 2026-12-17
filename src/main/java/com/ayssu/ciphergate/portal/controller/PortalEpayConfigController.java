package com.ayssu.ciphergate.portal.controller;

import com.ayssu.ciphergate.annotation.RequirePermission;
import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.portal.entity.ApplicationEpayConfig;
import com.ayssu.ciphergate.portal.mapper.ApplicationEpayConfigMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import com.ayssu.ciphergate.util.AuthUtils;
import com.ayssu.ciphergate.util.SecurityUtils;

@Slf4j
@RestController
@RequestMapping("/api/portal/epay-config")
@Tag(name = "门户支付配置", description = "应用创建者配置易支付 / 超管开启购买")
@RequiredArgsConstructor
public class PortalEpayConfigController {

    private final ApplicationEpayConfigMapper epayConfigMapper;
    private final ApplicationMapper applicationMapper;
    private final SecurityUtils securityUtils;

    @GetMapping("/{appId}")
    @RequirePermission("APP_DETAIL")
    @Operation(summary = "获取应用易支付配置")
    public Result<ApplicationEpayConfig> getConfig(@PathVariable Long appId) {
        requireApplicationOwnerOrAdmin(appId);
        ApplicationEpayConfig config = epayConfigMapper.selectOne(
            new LambdaQueryWrapper<ApplicationEpayConfig>()
                .eq(ApplicationEpayConfig::getAppId, appId)
        );
        return Result.success(config);
    }

    @PostMapping("/{appId}")
    @RequirePermission("APP_UPDATE")
    @Operation(summary = "保存应用易支付配置")
    public Result<Void> saveConfig(@PathVariable Long appId, @RequestBody Map<String, String> body) {
        requireApplicationOwnerOrAdmin(appId);
        if (body == null) throw new IllegalArgumentException("请提供支付配置");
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

    private static String nonBlank(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    @PostMapping("/{appId}/toggle-payment")
    @RequirePermission("CONFIG_UPDATE")
    @Operation(summary = "超级管理员开启/关闭应用购买功能")
    @org.springframework.transaction.annotation.Transactional
    public Result<Void> togglePayment(@PathVariable Long appId, @RequestBody Map<String, Boolean> body) {
        var operator = AuthUtils.getCurrentUser();
        if (operator == null || !securityUtils.isSuperAdmin(operator.getId())) {
            throw new SecurityException("仅超级管理员可开启或关闭应用购买功能");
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

        log.info("应用购买功能状态变更: appId={}, enabled={}", appId, enabled);
        return Result.success(enabled ? "已开启" : "已关闭", null);
    }

    private void requireApplicationOwnerOrAdmin(Long appId) {
        var operator = AuthUtils.getCurrentUser();
        if (operator == null) throw new SecurityException("用户未登录");
        Application app = applicationMapper.selectById(appId);
        if (app == null) throw new IllegalArgumentException("应用不存在");
        if (!operator.getId().equals(app.getOwnerId()) && !securityUtils.isAdmin(operator.getId())) {
            throw new SecurityException("无权限访问此应用支付配置");
        }
    }
}
