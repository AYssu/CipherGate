package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.util.AuthUtils;
import com.ayssu.ciphergate.annotation.ActivityLog;
import com.ayssu.ciphergate.annotation.RequirePermission;
import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.dto.ApplicationDTO;
import com.ayssu.ciphergate.dto.ApplicationQueryDTO;
import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.service.ApplicationService;
import com.ayssu.ciphergate.service.UserService;
import com.ayssu.ciphergate.util.SecurityUtils;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;
import java.util.LinkedHashMap;

/**
 * 应用管理控制器
 */
@Slf4j
@RestController
@RequestMapping("/api/applications")
@RequiredArgsConstructor
@Tag(name = "应用管理", description = "应用的增删改查、密钥与加密配置管理接口")
public class ApplicationController {
    
    private final ApplicationService applicationService;
    private final SecurityUtils securityUtils;
    private final UserService userService;
    
    /**
     * 获取当前登录用户（兼容 OAuth2 和密码登录）
     */
    private User getCurrentUser() {
        // 优先从密码登录的 principal 获取
        User user = AuthUtils.getCurrentUser();
        if (user != null) return user;

        // OAuth2 登录
        Authentication authentication = AuthUtils.getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof OAuth2User oauth2User) {
            String githubId = oauth2User.getAttribute("id").toString();
            user = userService.getUserByGithubId(githubId);
            if (user != null) return user;
        }

        throw new SecurityException("用户未登录");
    }
    
    /**
     * 分页查询应用列表
     */
    @GetMapping
    @RequirePermission("APP_LIST")
    @ActivityLog(actionType = "VIEW", actionTarget = "APPLICATION", description = "查看应用列表")
    @Operation(summary = "分页查询应用列表")
    public Result<Page<Application>> getApplications(ApplicationQueryDTO queryDTO) {
        try {
            User currentUser = getCurrentUser();
            
            Page<Application> page = applicationService.getApplicationPage(queryDTO, currentUser.getId());
            return Result.success(page);
        } catch (Exception e) {
            log.error("获取应用列表失败", e);
            return Result.error("获取应用列表失败: " + e.getMessage());
        }
    }
    
    /**
     * 获取应用详情
     */
    @GetMapping("/{id}")
    @RequirePermission("APP_DETAIL")
    @ActivityLog(actionType = "VIEW", actionTarget = "APPLICATION", description = "查看应用详情")
    @Operation(summary = "查询应用详情")
    public Result<Application> getApplicationById(@PathVariable Long id) {
        try {
            User currentUser = getCurrentUser();
            Application application = applicationService.getApplicationById(id, currentUser.getId());
            return Result.success(application);
        } catch (Exception e) {
            log.error("获取应用详情失败", e);
            return Result.error("获取应用详情失败: " + e.getMessage());
        }
    }
    
    /**
     * 创建应用
     */
    @PostMapping
    @RequirePermission("APP_CREATE")
    @ActivityLog(actionType = "CREATE", actionTarget = "APPLICATION", description = "创建应用")
    @Operation(summary = "创建应用")
    public Result<Application> createApplication(@RequestBody ApplicationDTO dto) {
        try {
            User currentUser = getCurrentUser();
            Application application = applicationService.createApplication(dto, currentUser.getId());
            return Result.success("应用创建成功", application);
        } catch (IllegalArgumentException e) {
            return Result.badRequest(e.getMessage());
        } catch (Exception e) {
            log.error("创建应用失败", e);
            return Result.error("创建应用失败: " + e.getMessage());
        }
    }
    
    /**
     * 更新应用
     */
    @PutMapping("/{id}")
    @RequirePermission("APP_UPDATE")
    @ActivityLog(actionType = "UPDATE", actionTarget = "APPLICATION", description = "更新应用")
    @Operation(summary = "更新应用")
    public Result<Application> updateApplication(
            @PathVariable Long id,
            @RequestBody ApplicationDTO dto) {
        try {
            User currentUser = getCurrentUser();
            Application application = applicationService.updateApplication(id, dto, currentUser.getId());
            return Result.success("应用更新成功", application);
        } catch (IllegalArgumentException e) {
            return Result.badRequest(e.getMessage());
        } catch (Exception e) {
            log.error("更新应用失败", e);
            return Result.error("更新应用失败: " + e.getMessage());
        }
    }
    
    /**
     * 删除应用
     */
    @DeleteMapping("/{id}")
    @RequirePermission("APP_DELETE")
    @ActivityLog(actionType = "DELETE", actionTarget = "APPLICATION", description = "删除应用")
    @Operation(summary = "删除应用")
    public Result<String> deleteApplication(@PathVariable Long id) {
        try {
            User currentUser = getCurrentUser();
            applicationService.deleteApplication(id, currentUser.getId());
            return Result.success("应用删除成功");
        } catch (Exception e) {
            log.error("删除应用失败", e);
            return Result.error("删除应用失败: " + e.getMessage());
        }
    }
    
    /**
     * 生成应用密钥
     */
    @PostMapping("/generate-keys")
    @RequirePermission("APP_CREATE")
    @Operation(summary = "生成应用密钥")
    public Result<Map<String, String>> generateAppKeys() {
        try {
            Map<String, String> keys = applicationService.generateAppKeys();
            return Result.success(keys);
        } catch (Exception e) {
            log.error("生成应用密钥失败", e);
            return Result.error("生成应用密钥失败: " + e.getMessage());
        }
    }
    
    /**
     * 重置应用密钥
     */
    @PostMapping("/{id}/reset-keys")
    @RequirePermission("APP_UPDATE")
    @ActivityLog(actionType = "UPDATE", actionTarget = "APPLICATION", description = "重置应用密钥")
    @Operation(summary = "重置应用密钥")
    public Result<Map<String, String>> resetAppKeys(@PathVariable Long id) {
        try {
            User currentUser = getCurrentUser();
            Map<String, String> keys = applicationService.resetAppKeys(id, currentUser.getId());
            return Result.success("应用密钥重置成功", keys);
        } catch (Exception e) {
            log.error("重置应用密钥失败", e);
            return Result.error("重置应用密钥失败: " + e.getMessage());
        }
    }
    
    /**
     * 更新应用状态
    */
    @PutMapping("/{id}/status")
    @RequirePermission("APP_UPDATE")
    @ActivityLog(actionType = "UPDATE", actionTarget = "APPLICATION", description = "更新应用状态")
    @Operation(summary = "更新应用状态")
    public Result<String> updateStatus(
            @PathVariable Long id,
            @RequestParam Integer status) {
        try {
            User currentUser = getCurrentUser();
            applicationService.updateStatus(id, status, currentUser.getId());
            String statusDesc = status == 1 ? "正常" : (status == 2 ? "维护" : "停用");
            return Result.success("应用状态已更新为: " + statusDesc);
        } catch (Exception e) {
            log.error("更新应用状态失败", e);
            return Result.error("更新应用状态失败: " + e.getMessage());
        }
    }
    
    /**
     * 获取应用统计信息
     */
    @GetMapping("/{id}/stats")
    @RequirePermission("APP_DETAIL")
    @Operation(summary = "获取应用统计信息")
    public Result<Map<String, Object>> getApplicationStats(@PathVariable Long id) {
        try {
            User currentUser = getCurrentUser();
            Map<String, Object> stats = applicationService.getApplicationStats(id, currentUser.getId());
            return Result.success(stats);
        } catch (Exception e) {
            log.error("获取应用统计信息失败", e);
            return Result.error("获取应用统计信息失败: " + e.getMessage());
        }
    }

    @GetMapping("/{id}/encryption-config")
    @RequirePermission("APP_DETAIL")
    @Operation(summary = "获取应用加密配置")
    public Result<Map<String, Object>> getEncryptionConfig(@PathVariable Long id) {
        try {
            User currentUser = getCurrentUser();
            Map<String, Object> cfg = applicationService.getEncryptionConfig(id, currentUser.getId());
            return Result.success(cfg == null ? new LinkedHashMap<>() : cfg);
        } catch (Exception e) {
            log.error("获取加密配置失败", e);
            return Result.error("获取加密配置失败: " + e.getMessage());
        }
    }

    @PutMapping("/{id}/encryption-config")
    @RequirePermission("APP_UPDATE")
    @Operation(summary = "更新应用加密配置")
    public Result<String> updateEncryptionConfig(@PathVariable Long id, @RequestBody Map<String, Object> encryptionConfig) {
        try {
            User currentUser = getCurrentUser();
            applicationService.updateEncryptionConfig(id, encryptionConfig, currentUser.getId());
            return Result.success("加密配置更新成功", "OK");
        } catch (Exception e) {
            log.error("更新加密配置失败", e);
            return Result.error("更新加密配置失败: " + e.getMessage());
        }
    }

    @GetMapping("/encryption-plugins")
    @Operation(summary = "列出所有可用加密插件", description = "返回本地默认 + PF4J 插件列表，含各自的配置模板")
    public Result<List<Map<String, Object>>> listEncryptionPlugins() {
        return Result.success(applicationService.listEncryptionPlugins());
    }

    @GetMapping("/encryption-template")
    @Operation(summary = "获取加密配置模板", description = "返回指定插件或当前默认插件的配置 key 结构")
    public Result<Map<String, Object>> getEncryptionTemplate(@RequestParam(required = false) String pluginId) {
        return Result.success(applicationService.getEncryptionTemplate(pluginId));
    }

    @GetMapping("/{id}/update-package/download")
    @RequirePermission("APP_DETAIL")
    @Operation(summary = "下载应用更新包")
    public org.springframework.http.ResponseEntity<org.springframework.core.io.InputStreamResource> downloadUpdatePackage(
            @PathVariable Long id) {
        var download = applicationService.downloadUpdatePackage(id, getCurrentUser().getId());
        return org.springframework.http.ResponseEntity.ok()
                .contentType(org.springframework.http.MediaType.APPLICATION_OCTET_STREAM)
                .header(org.springframework.http.HttpHeaders.CACHE_CONTROL, "no-store")
                .header(org.springframework.http.HttpHeaders.CONTENT_DISPOSITION,
                        org.springframework.http.ContentDisposition.attachment()
                                .filename(download.filename(), java.nio.charset.StandardCharsets.UTF_8).build().toString())
                .body(new org.springframework.core.io.InputStreamResource(download.stream()));
    }

    @PostMapping(value = "/{id}/update-package", consumes = org.springframework.http.MediaType.MULTIPART_FORM_DATA_VALUE)
    @RequirePermission("APP_UPDATE")
    @ActivityLog(actionType = "UPDATE", actionTarget = "APPLICATION", description = "上传应用更新包到 MinIO")
    @Operation(summary = "上传应用更新包", description = "写入 MinIO 默认桶，路径 app-updates/{appId}/...，并更新 update_file_storage_key")
    public Result<Application> uploadUpdatePackage(@PathVariable Long id, @RequestPart("file") MultipartFile file) {
        try {
            User currentUser = getCurrentUser();
            Application app = applicationService.uploadUpdatePackage(id, file, currentUser.getId());
            return Result.success("更新包上传成功", app);
        } catch (Exception e) {
            log.error("上传应用更新包失败", e);
            return Result.error("上传更新包失败: " + e.getMessage());
        }
    }
    @DeleteMapping("/{id}/update-package")
    @RequirePermission("APP_UPDATE")
    @Operation(summary = "删除应用更新包")
    public Result<Void> deleteUpdatePackage(@PathVariable Long id) {
        try {
            applicationService.deleteUpdatePackage(id, getCurrentUser().getId());
            return Result.success("更新包已删除", null);
        } catch (Exception e) {
            return Result.error("删除更新包失败: " + e.getMessage());
        }
    }
}
