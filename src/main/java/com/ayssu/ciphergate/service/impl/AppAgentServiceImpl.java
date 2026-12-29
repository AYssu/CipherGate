package com.ayssu.ciphergate.service.impl;

import com.ayssu.ciphergate.dto.AgentCardActivity;
import com.ayssu.ciphergate.dto.MyAgentSummary;
import com.ayssu.ciphergate.agent.AgentPermissionCodes;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;

import com.ayssu.ciphergate.dto.AppAgentDTO;
import com.ayssu.ciphergate.dto.AgentBindUserDTO;
import com.ayssu.ciphergate.entity.AppAgent;
import com.ayssu.ciphergate.entity.AppAgentPermission;
import com.ayssu.ciphergate.entity.AppAgentQuota;
import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.AppAgentMapper;
import com.ayssu.ciphergate.mapper.AppAgentPermissionMapper;
import com.ayssu.ciphergate.mapper.AppAgentQuotaMapper;
import com.ayssu.ciphergate.mapper.LicenseKeyMapper;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.ayssu.ciphergate.service.AppAgentService;
import com.ayssu.ciphergate.util.SecurityUtils;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
public class AppAgentServiceImpl implements AppAgentService {
    private final AppAgentMapper appAgentMapper;
    private final AppAgentPermissionMapper appAgentPermissionMapper;
    private final AppAgentQuotaMapper appAgentQuotaMapper;

    private final LicenseKeyMapper licenseKeyMapper;
    private final ApplicationMapper applicationMapper;
    private final UserMapper userMapper;
    private final SecurityUtils securityUtils;
    private final com.ayssu.ciphergate.service.DeveloperEmailIdentityService emailIdentities;

    @Override
    @Transactional(readOnly = true)
    public List<MyAgentSummary> listMine(Long userId) {
        List<AppAgent> agents = appAgentMapper.selectList(new LambdaQueryWrapper<AppAgent>()
                .eq(AppAgent::getUserId, Objects.requireNonNull(userId))
                .eq(AppAgent::getEnabled, true)
                .orderByAsc(AppAgent::getAppId));
        List<MyAgentSummary> summaries = new ArrayList<>();
        for (AppAgent agent : agents) {
            Application app = applicationMapper.selectById(agent.getAppId());
            if (app == null) continue;
            AppAgentDTO details = toDto(agent, true);
            Map<String, Long> remaining = new LinkedHashMap<>();
            details.getQuotas().forEach((type, total) ->
                    remaining.put(type, total - details.getQuotaUsed().getOrDefault(type, 0L)));
            summaries.add(new MyAgentSummary(app.getId(), app.getAppName(), details.getCardBalance(),
                    remaining, details.getPrices(), details.getPermissions().contains(AgentPermissionCodes.LICENSE_CREATE)));
        }
        return summaries;
    }

    @Override
    public Page<Map<String, Object>> myLedger(Long appId, Long userId, int page) {
        AppAgent agent = appAgentMapper.selectOne(new LambdaQueryWrapper<AppAgent>()
                .eq(AppAgent::getAppId, appId)
                .eq(AppAgent::getUserId, Objects.requireNonNull(userId))
                .eq(AppAgent::getEnabled, true));
        if (agent == null || applicationMapper.selectById(appId) == null) {
            throw new IllegalArgumentException("无权查看该应用的代理流水");
        }
        return appAgentMapper.ledger(new Page<>(Math.max(1, page), 10), appId, agent.getId(), null, null);
    }

    @Override
    public Page<AgentCardActivity> cardActivity(
            Long appId, Long agentId, int page, Long operatorId) {
        checkAppPermission(appId, operatorId);
        return licenseKeyMapper.listAgentCardActivity(
                new Page<>(Math.max(1, page), 10), appId, agentId);
    }

    @Override
    public List<AppAgentDTO> history(Long appId, Long operatorId) {
        checkAppPermission(appId, operatorId);
        return appAgentMapper.history(appId).stream().map(agent -> toDto(agent, true)).toList();
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void delete(Long appId, Long agentId, Long operatorId) {
        checkAppPermission(appId, operatorId);
        requireAgentForUpdate(appId, agentId);
        if (appAgentMapper.deleteById(agentId) != 1) throw new IllegalStateException("代理删除失败");
    }

    private void checkAppPermission(Long appId, Long operatorId) {
        Application app = applicationMapper.selectById(appId);
        if (app == null) {
            throw new RuntimeException("应用不存在");
        }
        if (!securityUtils.isAdmin(operatorId) && !operatorId.equals(app.getOwnerId())) {
            throw new RuntimeException("无权限操作该应用代理");
        }
    }

    @Override
    public List<AppAgentDTO> listByAppId(Long appId, Long operatorId) {
        checkAppPermission(appId, operatorId);
        List<AppAgent> rows = appAgentMapper.selectList(new LambdaQueryWrapper<AppAgent>()
                .eq(AppAgent::getAppId, appId)
                .eq(AppAgent::getDeleted, 0)
                .orderByDesc(AppAgent::getUpdatedAt));
        List<AppAgentDTO> out = new ArrayList<>();
        for (AppAgent a : rows) {
            out.add(toDto(a, true));
        }
        return out;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AppAgentDTO create(Long appId, AppAgentDTO dto, Long operatorId) {
        checkAppPermission(appId, operatorId);
        AppAgent row = new AppAgent();
        row.setAppId(appId);
        row.setAgentCode(StringUtils.hasText(dto.getAgentCode()) ? dto.getAgentCode().trim() : ("AGENT-" + System.currentTimeMillis()));
        row.setUserId(dto.getUserId());
        row.setScopeMode(StringUtils.hasText(dto.getScopeMode()) ? dto.getScopeMode().trim().toUpperCase() : "OWN_ONLY");
        row.setEnabled(dto.getEnabled() == null || dto.getEnabled());
        row.setRemark(dto.getRemark());
        row.setCreatedAt(LocalDateTime.now());
        row.setUpdatedAt(LocalDateTime.now());
        row.setDeleted(0);
        if (appAgentMapper.insert(row) != 1) throw new IllegalStateException("代理创建失败");
        if (dto.getPermissions() != null) {
            updatePermissions(appId, row.getId(), dto.getPermissions(), operatorId);
        }
        if (dto.getQuotas() != null) {
            updateQuotas(appId, row.getId(), dto.getQuotas(), operatorId);
        }
        configureCost(row, dto, operatorId);
        return toDto(appAgentMapper.selectById(row.getId()), true);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public AppAgentDTO update(Long appId, Long agentId, AppAgentDTO dto, Long operatorId) {
        checkAppPermission(appId, operatorId);
        AppAgent row = requireAgentForUpdate(appId, agentId);
        if (StringUtils.hasText(dto.getAgentCode())) {
            row.setAgentCode(dto.getAgentCode().trim());
        }
        if (dto.getUserId() != null) {
            row.setUserId(dto.getUserId());
        }
        if (StringUtils.hasText(dto.getScopeMode())) {
            row.setScopeMode(dto.getScopeMode().trim().toUpperCase());
        }
        if (dto.getEnabled() != null) {
            row.setEnabled(dto.getEnabled());
        }
        if (dto.getRemark() != null) {
            row.setRemark(dto.getRemark());
        }
        row.setUpdatedAt(LocalDateTime.now());
        if (appAgentMapper.updateById(row) != 1) throw new IllegalStateException("代理更新失败");
        if (dto.getPermissions() != null) {
            updatePermissions(appId, agentId, dto.getPermissions(), operatorId);
        }
        if (dto.getQuotas() != null) {
            updateQuotas(appId, agentId, dto.getQuotas(), operatorId);
        }
        configureCost(row, dto, operatorId);
        return toDto(appAgentMapper.selectById(agentId), true);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void updatePermissions(Long appId, Long agentId, List<String> permissions, Long operatorId) {
        checkAppPermission(appId, operatorId);
        requireAgent(appId, agentId);
        appAgentPermissionMapper.delete(new LambdaQueryWrapper<AppAgentPermission>().eq(AppAgentPermission::getAgentId, agentId));
        if (permissions == null) {
            return;
        }
        for (String p : permissions) {
            if (!StringUtils.hasText(p)) {
                continue;
            }
            AppAgentPermission row = new AppAgentPermission();
            row.setAgentId(agentId);
            row.setPermissionCode(p.trim().toUpperCase());
            row.setCreatedAt(LocalDateTime.now());
            if (appAgentPermissionMapper.insert(row) != 1) throw new IllegalStateException("代理权限保存失败");
        }
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public void updateQuotas(Long appId, Long agentId, Map<String, Long> quotas, Long operatorId) {
        checkAppPermission(appId, operatorId);
        Map<String, Long> requested = normalizeQuotas(quotas);
        requireAgentForUpdate(appId, agentId);
        List<AppAgentQuota> rows = appAgentQuotaMapper.selectList(new LambdaQueryWrapper<AppAgentQuota>()
                .eq(AppAgentQuota::getAgentId, agentId)
                .orderByAsc(AppAgentQuota::getId)
                .last("FOR UPDATE"));
        Map<String, AppAgentQuota> existing = new LinkedHashMap<>();
        for (AppAgentQuota row : rows) {
            String keyType = row.getKeyType().trim().toUpperCase(Locale.ROOT);
            long used = row.getQuotaUsed() == null ? 0L : row.getQuotaUsed();
            if (used < 0) {
                throw new IllegalStateException("代理已用额度异常: " + keyType);
            }
            if (requested.containsKey(keyType) && requested.get(keyType) < used) {
                throw new IllegalArgumentException("额度总量不能小于已用额度: " + keyType + "（已用 " + used + "）");
            }
            existing.put(keyType, row);
        }
        LocalDateTime now = LocalDateTime.now();
        for (Map.Entry<String, AppAgentQuota> entry : existing.entrySet()) {
            AppAgentQuota row = entry.getValue();
            // 移除类型只关闭剩余额度，保留消费记录；重新添加时不能重新获得已消耗的额度。
            long used = row.getQuotaUsed() == null ? 0L : row.getQuotaUsed();
            long total = requested.getOrDefault(entry.getKey(), used);
            int affected = appAgentQuotaMapper.update(null, new LambdaUpdateWrapper<AppAgentQuota>()
                    .eq(AppAgentQuota::getId, row.getId())
                    .eq(AppAgentQuota::getAgentId, agentId)
                    .set(AppAgentQuota::getQuotaTotal, total)
                    .set(AppAgentQuota::getUpdatedAt, now));
            if (affected != 1) {
                throw new IllegalStateException("代理额度更新失败，请刷新后重试");
            }
        }
        for (Map.Entry<String, Long> entry : requested.entrySet()) {
            if (existing.containsKey(entry.getKey())) continue;
            AppAgentQuota row = new AppAgentQuota();
            row.setAgentId(agentId);
            row.setKeyType(entry.getKey());
            row.setQuotaTotal(entry.getValue());
            row.setQuotaUsed(0L);
            row.setCreatedAt(now);
            row.setUpdatedAt(now);
            if (appAgentQuotaMapper.insert(row) != 1) throw new IllegalStateException("代理额度保存失败");
        }
    }

    private java.math.BigDecimal money(java.math.BigDecimal value) {
        if (value == null || value.signum() < 0 || value.scale() > 2 || value.compareTo(new java.math.BigDecimal("1000000000000")) > 0) {
            throw new IllegalArgumentException("金额须为非负数，最多两位小数");
        }
        return value;
    }

    private void configureCost(AppAgent agent, AppAgentDTO dto, Long actor) {
        if (dto.getPrices() != null) {
            for (var entry : dto.getPrices().entrySet()) {
                var price = money(entry.getValue());
                int count = appAgentQuotaMapper.update(null, new LambdaUpdateWrapper<AppAgentQuota>()
                        .eq(AppAgentQuota::getAgentId, agent.getId())
                        .eq(AppAgentQuota::getKeyType, entry.getKey())
                        .set(AppAgentQuota::getUnitPrice, price));
                if (count != 1) throw new IllegalArgumentException("未配置该卡种额度");
            }
        }
        var balance = java.util.Objects.requireNonNullElse(agent.getCardBalance(), java.math.BigDecimal.ZERO);
        var target = dto.getTargetBalance();
        if (target == null && dto.getCredit() == null) return;
        if (target != null && dto.getCredit() != null) {
            throw new IllegalArgumentException("请仅提交一种余额调整方式");
        }
        if (target != null && dto.getExpectedBalance() != null && balance.compareTo(dto.getExpectedBalance()) != 0) {
            throw new IllegalStateException("余额已变化，请刷新后重新设置");
        }
        var next = target == null ? money(balance.add(money(dto.getCredit()))) : money(target);
        var delta = next.subtract(balance);
        if (delta.signum() == 0) return;
        agent.setCardBalance(next);
        if (appAgentMapper.updateById(agent) != 1 || appAgentMapper.recordCost(agent.getId(), actor,
                delta.signum() > 0 ? "CREDIT" : "DEBIT", null, null, null, delta, next) != 1) {
            throw new IllegalStateException("分配金额失败");
        }
    }

    @Override
    public Page<Map<String,Object>> ledger(Long appId, Long agentId, Long operatorId, int page, String action, String type) {
        checkAppPermission(appId, operatorId);
        return appAgentMapper.ledger(new Page<>(Math.max(1, page), 10), appId, agentId, action, type);
    }

    private Map<String, Long> normalizeQuotas(Map<String, Long> quotas) {
        if (quotas == null) {
            throw new IllegalArgumentException("请提供代理额度配置");
        }
        Map<String, Long> normalized = new LinkedHashMap<>();
        for (Map.Entry<?, ?> entry : quotas.entrySet()) {
            if (!(entry.getKey() instanceof String rawType) || !StringUtils.hasText(rawType)) {
                throw new IllegalArgumentException("卡密类型不能为空");
            }
            String keyType = rawType.trim().toUpperCase(Locale.ROOT);
            if (!keyType.matches("[A-Z][A-Z0-9_]{0,19}")) {
                throw new IllegalArgumentException("卡密类型格式不正确: " + keyType);
            }
            if (!(entry.getValue() instanceof Long total) || total < 0) {
                throw new IllegalArgumentException("代理额度必须为非负整数: " + keyType);
            }
            if (normalized.putIfAbsent(keyType, total) != null) {
                throw new IllegalArgumentException("卡密类型重复: " + keyType);
            }
        }
        return normalized;
    }

    @Override
    public AgentBindUserDTO findBindUserByGithubId(Long appId, String githubId, Long operatorId) {
        return findBindUser(appId, githubId, operatorId);
    }

    @Override
    public AgentBindUserDTO findBindUser(Long appId, String identity, Long operatorId) {
        checkAppPermission(appId, operatorId);
        if (!StringUtils.hasText(identity) || identity.length() > 254) {
            return null;
        }
        User u = identity.contains("@") ? emailIdentities.find(identity) : userMapper.selectOne(new LambdaQueryWrapper<User>()
                .eq(User::getGithubId, identity.trim()));
        if (u == null) {
            return null;
        }
        AgentBindUserDTO dto = new AgentBindUserDTO();
        dto.setId(u.getId());
        dto.setGithubId(u.getGithubId());
        dto.setLogin(u.getLogin());
        dto.setName(u.getName());
        dto.setStatus(u.getStatus());
        return dto;
    }

    private AppAgent requireAgent(Long appId, Long agentId) {
        AppAgent row = appAgentMapper.selectById(agentId);
        if (row == null || !appId.equals(row.getAppId()) || (row.getDeleted() != null && row.getDeleted() == 1)) {
            throw new RuntimeException("代理不存在");
        }
        return row;
    }

    private AppAgent requireAgentForUpdate(Long appId, Long agentId) {
        AppAgent row = appAgentMapper.selectOne(new LambdaQueryWrapper<AppAgent>()
                .eq(AppAgent::getId, agentId)
                .eq(AppAgent::getAppId, appId)
                .eq(AppAgent::getDeleted, 0)
                .last("FOR UPDATE"));
        if (row == null) {
            throw new RuntimeException("代理不存在");
        }
        return row;
    }

    private AppAgentDTO toDto(AppAgent a, boolean withChildren) {
        AppAgentDTO dto = new AppAgentDTO();
        dto.setId(a.getId());
        dto.setAppId(a.getAppId());
        dto.setAgentCode(a.getAgentCode());
        dto.setUserId(a.getUserId());
        dto.setScopeMode(a.getScopeMode());
        dto.setEnabled(a.getEnabled());
        dto.setRemark(a.getRemark());
        if (!withChildren) {
            return dto;
        }
        List<AppAgentPermission> ps = appAgentPermissionMapper.selectList(new LambdaQueryWrapper<AppAgentPermission>()
                .eq(AppAgentPermission::getAgentId, a.getId()));
        dto.setPermissions(ps.stream().map(AppAgentPermission::getPermissionCode).toList());
        List<AppAgentQuota> qs = appAgentQuotaMapper.selectList(new LambdaQueryWrapper<AppAgentQuota>()
                .eq(AppAgentQuota::getAgentId, a.getId()));
        Map<String, Long> quotas = new LinkedHashMap<>();
        for (AppAgentQuota q : qs) {
            quotas.put(q.getKeyType(), q.getQuotaTotal());
        }
        dto.setQuotas(quotas);
        dto.setCardBalance(a.getCardBalance());
        Map<String, java.math.BigDecimal> prices = new LinkedHashMap<>();
        for (AppAgentQuota quota : qs) prices.put(quota.getKeyType(), quota.getUnitPrice());
        dto.setPrices(prices);
        Map<String, Long> used = new LinkedHashMap<>();
        for (AppAgentQuota quota : qs) {
            used.put(quota.getKeyType(), quota.getQuotaUsed() == null ? 0L : quota.getQuotaUsed());
        }
        dto.setQuotaUsed(used);
        return dto;
    }
}

