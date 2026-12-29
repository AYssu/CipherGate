package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.dto.AgentCardActivity;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;

import com.ayssu.ciphergate.util.AuthUtils;
import com.ayssu.ciphergate.annotation.RequirePermission;
import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.dto.AppAgentDTO;
import com.ayssu.ciphergate.dto.AgentBindUserDTO;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.service.AppAgentService;
import com.ayssu.ciphergate.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/applications/{appId}/agents")
@Tag(name = "应用代理", description = "应用代理配置管理")
public class AppAgentController {
    private final AppAgentService appAgentService;
    private final UserService userService;

    private Long currentUserId() {
        User user = AuthUtils.getCurrentUser();
        if (user != null) return user.getId();
        // 兜底：从 OAuth2 获取
        Authentication authentication = AuthUtils.getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof OAuth2User oauth2User) {
            String githubId = oauth2User.getAttribute("id").toString();
            User oauthUser = userService.getUserByGithubId(githubId);
            if (oauthUser != null) return oauthUser.getId();
        }
        throw new RuntimeException("用户不存在");
    }

    @GetMapping
    @RequirePermission("APP_DETAIL")
    @Operation(summary = "代理列表")
    public Result<List<AppAgentDTO>> list(@PathVariable Long appId) {
        return Result.success(appAgentService.listByAppId(appId, currentUserId()));
    }

    @GetMapping("/{agentId}/card-activity")
    @RequirePermission("APP_DETAIL")
    @Operation(summary = "代理开卡记录")
    public Result<Page<AgentCardActivity>> cardActivity(
            @PathVariable Long appId, @PathVariable Long agentId, @RequestParam(defaultValue = "1") int page) {
        return Result.success(appAgentService.cardActivity(appId, agentId, page, currentUserId()));
    }

    @GetMapping("/{agentId}/ledger")
    @RequirePermission("APP_DETAIL")
    public Result<Page<Map<String,Object>>> ledger(@PathVariable Long appId, @PathVariable Long agentId,
            @RequestParam(defaultValue="1") int page, @RequestParam(required=false) String action,
            @RequestParam(required=false) String type) {
        return Result.success(appAgentService.ledger(appId, agentId, currentUserId(), page, action, type));
    }

    @GetMapping("/history")
    @RequirePermission("APP_DETAIL")
    public Result<List<AppAgentDTO>> history(@PathVariable Long appId) {
        return Result.success(appAgentService.history(appId, currentUserId()));
    }

    @DeleteMapping("/{agentId}")
    @RequirePermission("APP_UPDATE")
    @com.ayssu.ciphergate.annotation.ActivityLog(actionType = "DELETE", actionTarget = "APPLICATION", description = "删除代理")
    public Result<Void> delete(@PathVariable Long appId, @PathVariable Long agentId) {
        appAgentService.delete(appId, agentId, currentUserId());
        return Result.success("代理已删除", null);
    }

    @PostMapping
    @RequirePermission("APP_UPDATE")
    @Operation(summary = "创建代理")
    public Result<AppAgentDTO> create(@PathVariable Long appId, @RequestBody AppAgentDTO dto) {
        return Result.success(appAgentService.create(appId, dto, currentUserId()));
    }

    @PutMapping("/{agentId}")
    @RequirePermission("APP_UPDATE")
    @Operation(summary = "更新代理")
    public Result<AppAgentDTO> update(@PathVariable Long appId, @PathVariable Long agentId, @RequestBody AppAgentDTO dto) {
        return Result.success(appAgentService.update(appId, agentId, dto, currentUserId()));
    }

    @PutMapping("/{agentId}/permissions")
    @RequirePermission("APP_UPDATE")
    @Operation(summary = "更新代理权限")
    public Result<String> updatePermissions(@PathVariable Long appId, @PathVariable Long agentId, @RequestBody List<String> permissions) {
        appAgentService.updatePermissions(appId, agentId, permissions, currentUserId());
        return Result.success("OK");
    }

    @PutMapping("/{agentId}/quotas")
    @RequirePermission("APP_UPDATE")
    @Operation(summary = "更新代理额度")
    public Result<String> updateQuotas(@PathVariable Long appId, @PathVariable Long agentId, @RequestBody Map<String, java.math.BigDecimal> quotas) {
        var exact = new java.util.LinkedHashMap<String,Long>();
        for (var entry : quotas.entrySet()) {
            try { exact.put(entry.getKey(),entry.getValue().longValueExact()); }
            catch (ArithmeticException | NullPointerException invalid) { throw new IllegalArgumentException("代理额度须为非负整数"); }
        }
        appAgentService.updateQuotas(appId, agentId, exact, currentUserId());
        return Result.success("OK");
    }

    @GetMapping("/lookup-user")
    @RequirePermission("APP_UPDATE")
    @Operation(summary = "按已验证邮箱或 GitHub ID 查询可绑定用户")
    public Result<AgentBindUserDTO> lookupUser(@PathVariable Long appId, @RequestParam(required = false) String identity,
                                             @RequestParam(required = false) String githubId) {
        AgentBindUserDTO user = appAgentService.findBindUser(appId, identity != null ? identity : githubId, currentUserId());
        if (user == null) {
            return Result.error("用户不存在");
        }
        return Result.success(user);
    }
}

