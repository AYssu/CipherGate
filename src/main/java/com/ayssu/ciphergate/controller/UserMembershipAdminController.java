package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.annotation.RequirePermission;
import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.entity.MembershipLevel;
import com.ayssu.ciphergate.entity.UserMembership;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import java.math.BigDecimal;
import com.ayssu.ciphergate.mapper.MembershipLevelMapper;
import com.ayssu.ciphergate.service.UserMembershipService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.bind.annotation.*;

import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@RestController
@RequestMapping("/api/membership/users")
@RequiredArgsConstructor
@Tag(name = "用户会员管理", description = "超级管理员管理用户会员信息")
public class UserMembershipAdminController {

    private final UserMembershipService userMembershipService;
    private final MembershipLevelMapper membershipLevelMapper;
    private final UserMapper userMapper;

    @GetMapping
    @RequirePermission("USER_MEMBERSHIP_DETAIL")
    @Operation(summary = "获取所有用户会员列表")
    public Result<List<Map<String, Object>>> listAll() {
        List<UserMembership> memberships = userMembershipService.list();
        List<MembershipLevel> levels = membershipLevelMapper.selectList(null);
        Map<Long, MembershipLevel> levelMap = levels.stream()
                .collect(Collectors.toMap(MembershipLevel::getId, l -> l));

        Set<Long> userIds = memberships.stream().map(UserMembership::getUserId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, User> usersById = userIds.isEmpty() ? Collections.emptyMap()
                : userMapper.selectList(new QueryWrapper<User>()
                        .select("id", "login", "name", "email", "status").in("id", userIds)).stream()
                        .collect(Collectors.toMap(User::getId, user -> user));

        List<Map<String, Object>> result = new ArrayList<>();
        for (UserMembership m : memberships) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("id", m.getId());
            item.put("userId", m.getUserId());
            User user = usersById.get(m.getUserId());
            item.put("identityAvailable", user != null);
            item.put("userLogin", user != null ? user.getLogin() : null);
            item.put("userName", user != null ? user.getName() : null);
            item.put("userEmail", user != null ? user.getEmail() : null);
            item.put("userStatus", user != null ? user.getStatus() : null);
            item.put("levelId", m.getLevelId());

            MembershipLevel level = levelMap.get(m.getLevelId());
            item.put("levelName", level != null ? level.getLevelName() : "未知");
            item.put("level", level != null && level.getLevel() != null ? level.getLevel() : 0);

            item.put("appUsed", m.getAppUsed());
            item.put("licenseUsed", m.getLicenseUsed());
            item.put("userRegisterUsed", m.getUserRegisterUsed());
            item.put("trafficUsed", m.getTrafficUsed());

            long extraApp = m.getExtraAppQuota() != null ? m.getExtraAppQuota() : 0;
            long extraLicense = m.getExtraLicenseQuota() != null ? m.getExtraLicenseQuota() : 0;
            long extraUserReg = m.getExtraUserRegisterQuota() != null ? m.getExtraUserRegisterQuota() : 0;
            long extraTraffic = m.getExtraTrafficQuota() != null ? m.getExtraTrafficQuota() : 0;

            item.put("extraAppQuota", extraApp);
            item.put("extraLicenseQuota", extraLicense);
            item.put("extraUserRegisterQuota", extraUserReg);
            item.put("extraTrafficQuota", extraTraffic);

            item.put("appTotal", totalQuota(level != null ? level.getAppQuota() : null, extraApp));
            item.put("licenseTotal", totalQuota(level != null ? level.getLicenseQuota() : null, extraLicense));
            item.put("userRegisterTotal", totalQuota(level != null ? level.getUserRegisterQuota() : null, extraUserReg));
            item.put("trafficTotal", totalQuota(level != null ? level.getTrafficQuota() : null, extraTraffic));

            item.put("balance", m.getBalance());
            item.put("inviteCode", m.getInviteCode());
            item.put("inviteCount", m.getInviteCount());
            item.put("invitedBy", m.getInvitedBy());
            item.put("consecutiveCheckinDays", m.getConsecutiveCheckinDays());
            item.put("totalCheckinDays", m.getTotalCheckinDays());
            item.put("lastCheckinDate", m.getLastCheckinDate());
            item.put("memberExpiresAt", m.getMemberExpiresAt());
            item.put("createdAt", m.getCreatedAt());
            result.add(item);
        }
        return Result.success(result);
    }

    @GetMapping("/{userId}")
    @RequirePermission("USER_MEMBERSHIP_DETAIL")
    @Operation(summary = "获取用户会员详情")
    public Result<UserMembership> getUserMembership(@PathVariable Long userId) {
        UserMembership membership = userMembershipService.getByUserId(userId);
        if (membership == null) {
            return Result.error("用户会员信息不存在");
        }
        return Result.success(membership);
    }

    @PutMapping("/{userId}")
    @RequirePermission("USER_MEMBERSHIP_UPDATE")
    @Operation(summary = "管理员修改用户会员等级")
    public Result<String> updateUserMembership(
            @PathVariable Long userId,
            @RequestBody Map<String, Object> body,
            jakarta.servlet.http.HttpSession session) {
        if (!userExists(userId)) return Result.notFound("用户不存在，请刷新列表");
        Long operatorId = getOperatorId(session);
        Long toLevelId = Long.valueOf(body.get("levelId").toString());
        String remark = (String) body.getOrDefault("remark", "管理员手动调整");
        userMembershipService.upgradeLevel(userId, toLevelId, operatorId, remark);
        return Result.success("更新成功");
    }

    @PutMapping("/{userId}/extra-quota")
    @RequirePermission("USER_MEMBERSHIP_UPDATE")
    @Operation(summary = "管理员修改用户额外额度")
    @org.springframework.transaction.annotation.Transactional
    public Result<String> updateExtraQuota(
            @PathVariable Long userId,
            @Valid @RequestBody ExtraQuotaRequest body) {
        if (body == null || !body.isValid()) return Result.badRequest("额外额度须为非负整数，且至少填写一项");
        if (!userExists(userId)) return Result.notFound("用户不存在，请刷新列表");
        UserMembership membership = userMembershipService.getByUserIdForUpdate(userId);
        if (membership == null) {
            return Result.error("用户会员信息不存在");
        }
        if (body.extraAppQuota() != null) membership.setExtraAppQuota(body.extraAppQuota().longValueExact());
        if (body.extraLicenseQuota() != null) membership.setExtraLicenseQuota(body.extraLicenseQuota().longValueExact());
        if (body.extraUserRegisterQuota() != null) membership.setExtraUserRegisterQuota(body.extraUserRegisterQuota().longValueExact());
        if (body.extraTrafficQuota() != null) membership.setExtraTrafficQuota(body.extraTrafficQuota().longValueExact());
        if (!userMembershipService.updateById(membership)) return Result.error("额度更新失败，请刷新后重试");
        return Result.success("额度更新成功");
    }

    @PutMapping("/{userId}/expires")
    @RequirePermission("USER_MEMBERSHIP_UPDATE")
    @Operation(summary = "管理员设置会员到期时间")
    @org.springframework.transaction.annotation.Transactional
    public Result<String> updateExpires(
            @PathVariable Long userId,
            @RequestBody Map<String, Object> body) {
        if (!userExists(userId)) return Result.notFound("用户不存在，请刷新列表");
        UserMembership membership = userMembershipService.getByUserIdForUpdate(userId);
        if (membership == null) {
            return Result.error("用户会员信息不存在");
        }
        String expiresStr = (String) body.get("memberExpiresAt");
        if (expiresStr == null || expiresStr.isEmpty()) {
            membership.setMemberExpiresAt(null);
        } else {
            membership.setMemberExpiresAt(java.time.LocalDateTime.parse(expiresStr));
        }
        boolean updated = userMembershipService.lambdaUpdate().eq(UserMembership::getId, membership.getId())
                .set(UserMembership::getMemberExpiresAt, membership.getMemberExpiresAt()).update();
        if (!updated) return Result.error("到期时间更新失败，请刷新后重试");
        return Result.success("到期时间更新成功");
    }

    @PostMapping("/{userId}/grant-balance")
    @RequirePermission("USER_MEMBERSHIP_GRANT_BALANCE")
    @Operation(summary = "管理员为用户充值余额")
    public Result<String> grantBalance(
            @PathVariable Long userId,
            @RequestBody Map<String, Object> body,
            jakarta.servlet.http.HttpSession session) {
        if (!userExists(userId)) return Result.notFound("用户不存在，请刷新列表");
        Long operatorId = getOperatorId(session);
        Long amount;
        try { amount = new BigDecimal(String.valueOf(body.get("amount"))).longValueExact(); }
        catch (ArithmeticException | NumberFormatException exception) { return Result.badRequest("充值金额须为整数分"); }
        if (amount <= 0 || amount > 9007199254740991L) return Result.badRequest("充值金额超出有效范围");
        String description = (String) body.getOrDefault("description", "管理员充值");
        if (operatorId == null) return Result.error(401, "未登录");
        String requestKey = null;
        var attributes = org.springframework.web.context.request.RequestContextHolder.getRequestAttributes();
        if (attributes instanceof org.springframework.web.context.request.ServletRequestAttributes servlet)
            requestKey = servlet.getRequest().getHeader("Idempotency-Key");
        userMembershipService.grantBalance(userId, amount, operatorId, description, requestKey);
        return Result.success("充值成功");
    }

    private boolean userExists(Long userId) {
        return userId != null && userMapper.selectCount(new QueryWrapper<User>().eq("id", userId)) > 0;
    }

    private static long totalQuota(Number base, long extra) {
        long quota = base == null ? 0 : base.longValue();
        if (quota == -1) return -1;
        quota = Math.max(0, quota);
        long additional = Math.max(0, extra);
        return quota > Long.MAX_VALUE - additional ? Long.MAX_VALUE : quota + additional;
    }

    // BigDecimal preserves fractional/overflow input until validation instead of silently truncating it to Long.
    public record ExtraQuotaRequest(BigDecimal extraAppQuota, BigDecimal extraLicenseQuota,
                                    BigDecimal extraUserRegisterQuota, BigDecimal extraTrafficQuota) {
        @AssertTrue(message = "额外额度须为非负整数，且至少填写一项")
        public boolean isValid() {
            boolean supplied = false;
            for (BigDecimal value : new BigDecimal[]{extraAppQuota, extraLicenseQuota, extraUserRegisterQuota, extraTrafficQuota}) {
                if (value == null) continue;
                supplied = true;
                try {
                    if (value.longValueExact() < 0) return false;
                } catch (ArithmeticException exception) {
                    return false;
                }
            }
            return supplied;
        }
    }

    private Long getOperatorId(jakarta.servlet.http.HttpSession session) {
        com.ayssu.ciphergate.entity.User user = (com.ayssu.ciphergate.entity.User) session.getAttribute("user");
        return user != null ? user.getId() : null;
    }
}
