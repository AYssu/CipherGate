package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.annotation.ActivityLog;
import com.ayssu.ciphergate.annotation.RequirePermission;
import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.entity.Role;
import com.ayssu.ciphergate.service.RoleService;
import com.ayssu.ciphergate.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.LinkedHashSet;

/**
 * 角色管理控制器
 */
@RestController
@RequestMapping("/api/roles")
@Tag(name = "角色管理", description = "系统角色与授权关系维护接口")
public class RoleController {
    
    @Autowired
    private RoleService roleService;

    @Autowired
    private UserService userService;
    
    /**
     * 获取角色列表
     */
    @GetMapping
    @RequirePermission(value = "ROLE_LIST", description = "查看角色列表")
    @Operation(summary = "获取角色列表")
    public Result<List<Role>> getRoles() {
        List<Role> roles = roleService.getRolesWithPermissions();
        return Result.success(roles);
    }
    
    /**
     * 创建角色
     */
    @PostMapping
    @RequirePermission(value = "ROLE_CREATE", description = "创建角色")
    @ActivityLog(actionType = "CREATE", actionTarget = "ROLE_MANAGEMENT", description = "创建角色")
    @Operation(summary = "创建角色")
    public Result<Role> createRole(@RequestBody Role role) {
        if ("SUPER_ADMIN".equals(role.getRoleCode())) return Result.badRequest("超级管理员是内建角色，不能重复创建");
        if (role.getStatus() != null && role.getStatus() != 0 && role.getStatus() != 1) {
            return Result.badRequest("角色状态只能为启用或禁用");
        }
        boolean success = roleService.save(role);
        if (success) {
            return Result.success(role);
        } else {
            return Result.error("创建角色失败");
        }
    }
    
    /**
     * 更新角色
     */
    @PutMapping("/{id}")
    @RequirePermission(value = "ROLE_UPDATE", description = "更新角色")
    @ActivityLog(actionType = "UPDATE", actionTarget = "ROLE_MANAGEMENT", description = "更新角色")
    @Operation(summary = "更新角色")
    public Result<Role> updateRole(@PathVariable Long id, @RequestBody Role role) {
        Role existing = roleService.getById(id);
        if (existing == null) return Result.badRequest("角色不存在，请刷新后重试");
        if (role.getStatus() != null && role.getStatus() != 0 && role.getStatus() != 1) {
            return Result.badRequest("角色状态只能为启用或禁用");
        }
        if ("SUPER_ADMIN".equals(existing.getRoleCode())) {
            if (role.getRoleCode() != null && !"SUPER_ADMIN".equals(role.getRoleCode())) {
                return Result.badRequest("不能修改超级管理员角色编码");
            }
            if (Integer.valueOf(0).equals(role.getStatus())) return Result.badRequest("不能禁用超级管理员角色");
        } else if ("SUPER_ADMIN".equals(role.getRoleCode())) {
            return Result.badRequest("不能将其他角色修改为内建超级管理员角色");
        }
        role.setId(id);
        boolean success = roleService.updateById(role);
        if (success) {
            return Result.success(role);
        } else {
            return Result.error("更新角色失败");
        }
    }
    
    /**
     * 删除角色
     */
    @DeleteMapping("/{id}")
    @RequirePermission(value = "ROLE_DELETE", description = "删除角色")
    @ActivityLog(actionType = "DELETE", actionTarget = "ROLE_MANAGEMENT", description = "删除角色")
    @Operation(summary = "删除角色")
    public Result<String> deleteRole(@PathVariable Long id) {
        Role role = roleService.getById(id);
        if (role == null) return Result.badRequest("角色不存在，请刷新后重试");
        if ("SUPER_ADMIN".equals(role.getRoleCode())) return Result.badRequest("不能删除超级管理员角色");
        boolean success = roleService.removeById(id);
        if (success) {
            return Result.success("删除成功");
        } else {
            return Result.error("删除角色失败");
        }
    }
    
    /**
     * 为用户分配角色
     */
    @PostMapping("/assign")
    @RequirePermission(value = "ROLE_UPDATE", description = "分配角色")
    @Operation(summary = "为用户分配角色")
    @Transactional
    public Result<String> assignRoles(@RequestParam Long userId, @RequestParam List<Long> roleIds) {
        if (userService.getById(userId) == null) return Result.badRequest("用户不存在，请刷新后重试");
        String error = UserController.validateRoleAssignment(userService, roleService, userId, roleIds);
        if (error != null) return Result.badRequest(error);
        if (!roleService.assignRolesToUser(userId, List.copyOf(new LinkedHashSet<>(roleIds)))) {
            throw new IllegalStateException("角色分配失败");
        }
        return Result.success("角色分配成功");
    }
    
    /**
     * 获取角色的菜单权限
     */
    @GetMapping("/{id}/menus")
    @RequirePermission(value = "ROLE_LIST", description = "查看角色菜单权限")
    @Operation(summary = "获取角色菜单权限")
    public Result<List<Long>> getRoleMenus(@PathVariable Long id) {
        List<Long> menuIds = roleService.getRoleMenuIds(id);
        return Result.success(menuIds);
    }
    
    /**
     * 为角色分配菜单权限
     */
    @PostMapping("/{id}/menus")
    @RequirePermission(value = "ROLE_UPDATE", description = "分配角色菜单权限")
    @Operation(summary = "为角色分配菜单权限")
    public Result<String> assignMenusToRole(@PathVariable Long id, @RequestBody List<Long> menuIds) {
        Role role = roleService.getById(id);
        if (role == null) return Result.badRequest("角色不存在，请刷新后重试");
        if (menuIds == null || menuIds.stream().anyMatch(value -> value == null || value <= 0)) {
            return Result.badRequest("菜单ID必须为正整数");
        }
        if ("SUPER_ADMIN".equals(role.getRoleCode()) && !menuIds.containsAll(roleService.getRoleMenuIds(id))) {
            return Result.badRequest("不能移除内建超级管理员已有的菜单权限");
        }
        menuIds = List.copyOf(new LinkedHashSet<>(menuIds));
        boolean success = roleService.assignMenusToRole(id, menuIds);
        if (success) {
            return Result.success("菜单权限分配成功");
        } else {
            return Result.error("菜单权限分配失败");
        }
    }
    
    /**
     * 获取角色的API权限
     */
    @GetMapping("/{id}/permissions")
    @RequirePermission(value = "ROLE_LIST", description = "查看角色API权限")
    @Operation(summary = "获取角色API权限")
    public Result<List<Long>> getRolePermissions(@PathVariable Long id) {
        List<Long> permissionIds = roleService.getRolePermissionIds(id);
        return Result.success(permissionIds);
    }
    
    /**
     * 为角色分配API权限
     */
    @PostMapping("/{id}/permissions")
    @RequirePermission(value = "ROLE_UPDATE", description = "分配角色API权限")
    @Operation(summary = "为角色分配API权限")
    public Result<String> assignPermissionsToRole(@PathVariable Long id, @RequestBody List<Long> permissionIds) {
        Role role = roleService.getById(id);
        if (role == null) return Result.badRequest("角色不存在，请刷新后重试");
        if (permissionIds == null || permissionIds.stream().anyMatch(value -> value == null || value <= 0)) {
            return Result.badRequest("权限ID必须为正整数");
        }
        if ("SUPER_ADMIN".equals(role.getRoleCode()) && !permissionIds.containsAll(roleService.getRolePermissionIds(id))) {
            return Result.badRequest("不能移除内建超级管理员已有的API权限");
        }
        permissionIds = List.copyOf(new LinkedHashSet<>(permissionIds));
        boolean success = roleService.assignPermissionsToRole(id, permissionIds);
        if (success) {
            return Result.success("API权限分配成功");
        } else {
            return Result.error("API权限分配失败");
        }
    }
}
