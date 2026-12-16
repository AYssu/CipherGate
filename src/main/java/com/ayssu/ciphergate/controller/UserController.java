package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.annotation.ActivityLog;
import com.ayssu.ciphergate.annotation.RequirePermission;
import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.entity.Role;
import com.ayssu.ciphergate.service.UserService;
import com.ayssu.ciphergate.service.RoleService;
import com.ayssu.ciphergate.util.AuthUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.math.BigDecimal;

/**
 * 用户管理控制器
 */
@Slf4j
@RestController
@RequestMapping("/api/users")
@RequiredArgsConstructor
@Tag(name = "用户管理", description = "系统用户维护接口")
public class UserController {
    
    private final UserService userService;
    private final RoleService roleService;
    private static final BCryptPasswordEncoder ENCODER = new BCryptPasswordEncoder();
    
    /**
     * 获取用户列表
     */
    @GetMapping
    @RequirePermission("USER_LIST")
    @ActivityLog(actionType = "VIEW", actionTarget = "USER_MANAGEMENT", description = "查看用户列表")
    @Operation(summary = "获取用户列表")
    public Result<List<User>> getUsers() {
        try {
            List<User> users = userService.getAllUsersWithRoles();
            return Result.success(users);
        } catch (Exception e) {
            log.error("获取用户列表失败", e);
            return Result.error("获取用户列表失败");
        }
    }
    
    /**
     * 根据ID获取用户详情
     */
    @GetMapping("/{id}")
    @RequirePermission("USER_DETAIL")
    @Operation(summary = "获取用户详情")
    public Result<User> getUserById(@PathVariable Long id) {
        try {
            User user = userService.getUserWithRolesPermissionsAndMenus(id);
            if (user == null) {
                return Result.error("用户不存在");
            }
            // 清除敏感信息
            user.setAccessToken(null);
            return Result.success(user);
        } catch (Exception e) {
            log.error("获取用户详情失败", e);
            return Result.error("获取用户详情失败");
        }
    }
    
    /**
     * 更新用户状态和角色
     */
    @PutMapping("/{id}")
    @RequirePermission("USER_UPDATE")
    @ActivityLog(actionType = "UPDATE", actionTarget = "USER_MANAGEMENT", description = "更新用户信息")
    @Operation(summary = "更新用户状态与角色")
    @Transactional
    public Result<String> updateUser(@PathVariable Long id, @RequestBody Map<String, Object> updateData) {
        User user = userService.getById(id);
        if (user == null) return Result.error("用户不存在");

        Integer status = null;
        List<Long> roleIds = null;
        // Validate the complete request before the first write. Unexpected write failures
        // must escape the transactional method, so neither half can be committed alone.
        if (updateData.containsKey("status")) {
            Object supplied = updateData.get("status");
            if (!(supplied instanceof Integer value) || (value != 0 && value != 1)) {
                return Result.badRequest("用户状态只能为启用或禁用");
            }
            status = value;
            if (status == 0 && userService.hasRole(id, "SUPER_ADMIN")) {
                return Result.badRequest("不能禁用超级管理员");
            }
        }
        if (updateData.containsKey("roleIds")) {
            try {
                roleIds = parseRoleIds(updateData.get("roleIds"));
            } catch (IllegalArgumentException e) {
                return Result.badRequest(e.getMessage());
            }
            String error = validateRoleAssignment(userService, roleService, id, roleIds);
            if (error != null) return Result.badRequest(error);
        }
        if (status != null) {
            User changes = new User();
            changes.setId(id);
            changes.setStatus(status);
            if (!userService.updateById(changes)) throw new IllegalStateException("用户状态更新失败");
        }
        if (roleIds != null && !roleService.assignRolesToUser(id, roleIds)) {
            throw new IllegalStateException("用户角色更新失败");
        }
        return Result.success("用户更新成功");
    }

    private static List<Long> parseRoleIds(Object supplied) {
        if (!(supplied instanceof List<?> values)) throw new IllegalArgumentException("请选择有效的用户角色");
        var ids = new LinkedHashSet<Long>();
        for (Object value : values) {
            if (!(value instanceof Number)) throw new IllegalArgumentException("角色ID必须为正整数");
            try {
                long id = new BigDecimal(value.toString()).longValueExact();
                if (id <= 0) throw new ArithmeticException();
                ids.add(id);
            } catch (NumberFormatException | ArithmeticException e) {
                throw new IllegalArgumentException("角色ID必须为正整数");
            }
        }
        return new ArrayList<>(ids);
    }

    // Shared with /api/roles/assign so the alternate endpoint cannot bypass the
    // same system-role protection used by the user editor.
    static String validateRoleAssignment(UserService users, RoleService roles, Long userId, List<Long> roleIds) {
        if (roleIds == null || roleIds.isEmpty()) return "请至少保留一个启用的用户角色";
        boolean grantsSuperAdmin = false;
        for (Long roleId : roleIds) {
            if (roleId == null || roleId <= 0) return "角色ID必须为正整数";
            Role role = roles.getById(roleId);
            if (role == null || !Integer.valueOf(1).equals(role.getStatus())) return "所选角色不存在或已禁用，请刷新后重试";
            grantsSuperAdmin |= "SUPER_ADMIN".equals(role.getRoleCode());
        }
        boolean wasSuperAdmin = users.hasRole(userId, "SUPER_ADMIN");
        if (wasSuperAdmin && !grantsSuperAdmin) return "不能移除超级管理员角色";
        if (!wasSuperAdmin && grantsSuperAdmin) {
            User actor = AuthUtils.getCurrentUser();
            if (actor == null || !users.hasRole(actor.getId(), "SUPER_ADMIN")) return "仅超级管理员可授予超级管理员角色";
        }
        return null;
    }
    
    /**
     * 删除用户
     */
    @DeleteMapping("/{id}")
    @RequirePermission("USER_DELETE")
    @ActivityLog(actionType = "DELETE", actionTarget = "USER_MANAGEMENT", description = "删除用户")
    @Operation(summary = "删除用户")
    public Result<String> deleteUser(@PathVariable Long id) {
        try {
            User user = userService.getById(id);
            if (user == null) {
                return Result.error("用户不存在");
            }
            
            // 检查是否是超级管理员
            if (userService.hasRole(id, "SUPER_ADMIN")) {
                return Result.error("不能删除超级管理员");
            }
            
            boolean success = userService.removeById(id);
            if (success) {
                return Result.success("用户删除成功");
            } else {
                return Result.error("用户删除失败");
            }
        } catch (Exception e) {
            log.error("删除用户失败", e);
            return Result.error("删除用户失败: " + e.getMessage());
        }
    }
    
    /**
     * 启用/禁用用户
     */
    @PutMapping("/{id}/status")
    @RequirePermission("USER_UPDATE")
    @Operation(summary = "启用或禁用用户")
    public Result<String> updateUserStatus(@PathVariable Long id, @RequestParam Integer status) {
        try {
            if (status == null || (status != 0 && status != 1)) return Result.badRequest("用户状态只能为启用或禁用");
            User user = userService.getById(id);
            if (user == null) {
                return Result.error("用户不存在");
            }
            
            // 检查是否是超级管理员
            if (userService.hasRole(id, "SUPER_ADMIN") && status == 0) {
                return Result.error("不能禁用超级管理员");
            }
            
            user.setStatus(status);
            boolean success = userService.updateById(user);
            if (success) {
                return Result.success(status == 1 ? "用户已启用" : "用户已禁用");
            } else {
                return Result.error("更新用户状态失败");
            }
        } catch (Exception e) {
            log.error("更新用户状态失败", e);
            return Result.error("更新用户状态失败: " + e.getMessage());
        }
    }

    /**
     * 重置用户密码（超级管理员）
     */
    @PutMapping("/{id}/password")
    @RequirePermission("USER_UPDATE")
    @ActivityLog(actionType = "UPDATE", actionTarget = "USER_MANAGEMENT", description = "重置用户密码")
    @Operation(summary = "重置用户密码")
    public Result<String> resetPassword(@PathVariable Long id, @RequestBody Map<String, String> request) {
        try {
            User currentUser = AuthUtils.getCurrentUser();
            if (currentUser == null) {
                return Result.error(401, "未登录");
            }

            // 检查是否是超级管理员
            if (!userService.hasRole(currentUser.getId(), "SUPER_ADMIN")) {
                return Result.error("仅超级管理员可重置密码");
            }

            User user = userService.getById(id);
            if (user == null) {
                return Result.error("用户不存在");
            }

            String newPassword = request.get("password");
            try { com.ayssu.ciphergate.util.PasswordPolicy.validate(newPassword); }
            catch (IllegalArgumentException invalid) { return Result.badRequest(invalid.getMessage()); }

            user.setPassword(ENCODER.encode(newPassword));
            user.setUpdatedAt(java.time.LocalDateTime.now());
            if (!userService.updateById(user)) throw new IllegalStateException("密码保存失败");

            log.info("超级管理员 {} 重置了用户 {} 的密码", currentUser.getLogin(), user.getLogin());
            return Result.success("密码重置成功");
        } catch (Exception e) {
            log.error("重置用户密码失败", e);
            return Result.error("重置密码失败: " + e.getMessage());
        }
    }
}
