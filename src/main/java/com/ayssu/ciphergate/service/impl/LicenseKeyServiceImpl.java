package com.ayssu.ciphergate.service.impl;

import com.ayssu.ciphergate.dto.LicenseBatchAddTimeDTO;
import com.ayssu.ciphergate.dto.LicenseBatchAddTimeFailItem;
import com.ayssu.ciphergate.dto.LicenseBatchAddTimeResultDTO;
import com.ayssu.ciphergate.dto.LicenseBatchCreateDTO;
import com.ayssu.ciphergate.dto.LicenseBatchDeleteDTO;
import com.ayssu.ciphergate.dto.LicenseBatchOperateFailItem;
import com.ayssu.ciphergate.dto.LicenseBatchOperateResultDTO;
import com.ayssu.ciphergate.dto.LicenseImportResult;
import com.ayssu.ciphergate.dto.LicenseBatchSetUnbindLimitDTO;
import com.ayssu.ciphergate.dto.LicenseBatchSetUseLimitDTO;
import com.ayssu.ciphergate.dto.LicenseBatchSetUseTimeDTO;
import com.ayssu.ciphergate.dto.LicenseBatchStatusDTO;
import com.ayssu.ciphergate.dto.LicenseBatchUnbindDTO;
import com.ayssu.ciphergate.dto.LicenseKeyDTO;
import com.ayssu.ciphergate.dto.LicenseKeyQueryDTO;
import com.ayssu.ciphergate.agent.AgentAuthorizationService;
import com.ayssu.ciphergate.agent.AgentPermissionCodes;
import com.ayssu.ciphergate.entity.AppAgent;
import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.entity.LicenseBatch;
import com.ayssu.ciphergate.entity.LicenseKey;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.mapper.AppAgentMapper;
import com.ayssu.ciphergate.mapper.LicenseBatchMapper;
import com.ayssu.ciphergate.mapper.LicenseKeyMapper;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.ayssu.ciphergate.service.GeoIpService;
import com.ayssu.ciphergate.service.LicenseKeyService;
import com.ayssu.ciphergate.service.UserMembershipService;
import com.ayssu.ciphergate.util.SecurityUtils;
import com.ayssu.ciphergate.util.LicenseKeyCodePolicy;
import cn.hutool.poi.excel.ExcelUtil;
import cn.hutool.poi.excel.ExcelWriter;
import org.apache.poi.ss.usermodel.Sheet;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.ayssu.ciphergate.util.IdPageQuery;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.io.ByteArrayOutputStream;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.function.BiConsumer;
import java.util.stream.Collectors;

/**
 * 卡密服务实现类
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class LicenseKeyServiceImpl implements LicenseKeyService {
    
    private final LicenseKeyMapper licenseKeyMapper;
    private final LicenseBatchMapper licenseBatchMapper;
    private final ApplicationMapper applicationMapper;
    private final AppAgentMapper appAgentMapper;
    private final UserMapper userMapper;
    private final SecurityUtils securityUtils;
    private final AgentAuthorizationService agentAuthorizationService;
    private final GeoIpService geoIpService;
    @Lazy
    private final UserMembershipService userMembershipService;
    
    @Override
    public Page<LicenseKey> getLicenseKeyPage(LicenseKeyQueryDTO queryDTO, Long operatorId) {
        Page<LicenseKey> page = IdPageQuery.page(queryDTO.getCurrent(), queryDTO.getSize());
        LocalDateTime onlineCutoff = LocalDateTime.now().minusMinutes(5);
        log.info("卡密列表查询开始: operatorId={}, appId={}, keyType={}, status={}, batchId={}",
                operatorId, queryDTO.getAppId(), queryDTO.getKeyType(), queryDTO.getStatus(), queryDTO.getBatchId());
        
        LambdaQueryWrapper<LicenseKey> wrapper = new LambdaQueryWrapper<>();
        applyApplicationScopeForLicenseQuery(wrapper, queryDTO, operatorId);
        applyRemarkAndBatchNameFilter(wrapper, queryDTO);
        applyGlobalKeywordFilter(wrapper, queryDTO);
        wrapper.like(StringUtils.hasText(queryDTO.getKeyCode()), LicenseKey::getKeyCode, queryDTO.getKeyCode())
               .eq(StringUtils.hasText(queryDTO.getKeyType()), LicenseKey::getKeyType, queryDTO.getKeyType())
               .eq(queryDTO.getBatchId() != null, LicenseKey::getBatchId, queryDTO.getBatchId())
               .orderByDesc(LicenseKey::getCreatedAt, LicenseKey::getId);

        // 状态筛选：过期(3)直接比较 expires_at，其他状态用 status 字段
        if (queryDTO.getStatus() != null) {
            if (queryDTO.getStatus() == 3) {
                // 已到期：expires_at <= 当前时间 且 status != 4(已禁用)
                wrapper.le(LicenseKey::getExpiresAt, LocalDateTime.now())
                       .ne(LicenseKey::getStatus, 4);
            } else {
                wrapper.eq(LicenseKey::getStatus, queryDTO.getStatus());
            }
        }
        if (queryDTO.getIsOnline() != null) {
            if (Boolean.TRUE.equals(queryDTO.getIsOnline())) {
                wrapper.ge(LicenseKey::getLastUsedAt, onlineCutoff);
            } else {
                wrapper.and(w -> w.isNull(LicenseKey::getLastUsedAt)
                        .or()
                        .lt(LicenseKey::getLastUsedAt, onlineCutoff));
            }
        }
        
        Page<LicenseKey> result = IdPageQuery.select(licenseKeyMapper, page, wrapper,
                LicenseKey::getId, LicenseKey::getCreatedAt);
        log.info("卡密列表查询完成: operatorId={}, total={}, records={}",
                operatorId, result.getTotal(), result.getRecords() == null ? 0 : result.getRecords().size());
        
        // 填充关联信息（含到期自动更正状态）
        result.getRecords().forEach(this::fillRelatedInfo);
        
        return result;
    }
    
    @Override
    public LicenseKey getLicenseKeyById(Long id, Long operatorId) {
        LicenseKey licenseKey = licenseKeyMapper.selectById(id);
        if (licenseKey == null) {
            throw new RuntimeException("卡密不存在");
        }
        ensureLicenseRecordPermission(licenseKey, operatorId, AgentPermissionCodes.LICENSE_LIST, "无权限查看此卡密");
        
        fillRelatedInfo(licenseKey);
        return licenseKey;
    }
    
    @Override
    public LicenseKey getByKeyCode(String keyCode) {
        LambdaQueryWrapper<LicenseKey> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(LicenseKey::getKeyCode, keyCode);
        return licenseKeyMapper.selectOne(wrapper);
    }
    
    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseKey createLicenseKey(LicenseKeyDTO dto, Long userId) {
        // 验证应用是否存在
        Application application = applicationMapper.selectById(dto.getAppId());
        if (application == null) {
            throw new RuntimeException("应用不存在");
        }
        
        AppAgent agent = ensureLicensePermission(dto.getAppId(), userId, AgentPermissionCodes.LICENSE_CREATE, "无权限操作此应用的卡密");
        
        // 检查卡密额度（代理操作时检查应用创建者的额度）
        Long quotaOwnerId = agent != null ? application.getOwnerId() : userId;
        if (!userMembershipService.checkLicenseQuota(quotaOwnerId, 1)) {
            throw new RuntimeException("卡密额度不足，请升级会员或购买额度");
        }
        
        LicenseKey licenseKey = new LicenseKey();
        BeanUtils.copyProperties(dto, licenseKey);
        
        // 生成或验证卡密
        String keyCode;
        if (StringUtils.hasText(dto.getKeyCode())) {
            String input = LicenseKeyCodePolicy.normalize(dto.getKeyCode());
            
            LicenseKeyCodePolicy.require(input, 1, LicenseKeyCodePolicy.MAX_LENGTH);
            if (LicenseKeyCodePolicy.length(input) >= 6) {
                keyCode = input;
                
                // 检查在当前应用下是否重复
                if (isKeyCodeExistsInApp(keyCode, dto.getAppId())) {
                    throw new RuntimeException("该卡密在当前应用下已存在");
                }
            } else {
                // 长度<6，作为前缀，后面自动生成
                String prefix = input;
                int remainingLength = 16 - LicenseKeyCodePolicy.length(prefix); // 总长度16位
                
                // 生成唯一卡密（带前缀）
                do {
                    keyCode = prefix + generateRandomSuffix(remainingLength);
                } while (isKeyCodeExistsInApp(keyCode, dto.getAppId()));
            }
        } else {
            // 自动生成卡密，并确保在当前应用下唯一
            do {
                keyCode = generateKeyCode();
            } while (isKeyCodeExistsInApp(keyCode, dto.getAppId()));
        }
        
        licenseKey.setKeyCode(keyCode);
        licenseKey.setOwnerId(userId);
        if (agent != null) {
            licenseKey.setAgentId(agent.getId());
            agentAuthorizationService.consumeQuotaOrThrow(agent.getId(), licenseKey.getKeyType(), 1);
        }
        licenseKey.setSource("MANUAL");
        licenseKey.setStatus(1); // 未使用
        licenseKey.setUseCount(0);
        licenseKey.setUnbindCount(0);
        licenseKey.setIsOnline(false);
        licenseKey.setHeartbeatInterval(60);
        
        // 设置时长信息
        if (dto.getDurationValue() != null) {
            licenseKey.setDurationValue(dto.getDurationValue());
        }
        if (StringUtils.hasText(dto.getDurationUnit())) {
            licenseKey.setDurationUnit(dto.getDurationUnit());
        }
        ensurePresetDurationUnitStored(licenseKey);
        
        // 设置默认值
        if (licenseKey.getUseLimit() == null) {
            licenseKey.setUseLimit(0);
        }
        if (licenseKey.getUnbindLimit() == null) {
            licenseKey.setUnbindLimit(0);
        }
        if (licenseKey.getDeviceCheckEnabled() == null) {
            licenseKey.setDeviceCheckEnabled(true);
        }
        if (licenseKey.getIpCheckEnabled() == null) {
            licenseKey.setIpCheckEnabled(false);
        }
        
        LocalDateTime now = LocalDateTime.now();
        licenseKey.setCreatedAt(now);
        licenseKey.setUpdatedAt(now);
        
        if (licenseKeyMapper.insert(licenseKey) != 1) throw new IllegalStateException("卡密创建失败");
        userMembershipService.consumeLicenseQuota(quotaOwnerId, 1);
        
        log.info("创建卡密成功: keyId={}, appId={}, userId={}",
                licenseKey.getId(), dto.getAppId(), userId);
        
        return licenseKey;
    }
    
    @Override
    @Transactional(rollbackFor = Exception.class)
    public List<LicenseKey> batchCreateLicenseKeys(LicenseBatchCreateDTO dto, Long userId) {
        // 验证应用是否存在
        Application application = applicationMapper.selectById(dto.getAppId());
        if (application == null) {
            throw new RuntimeException("应用不存在");
        }
        
        AppAgent agent = ensureLicensePermission(dto.getAppId(), userId, AgentPermissionCodes.LICENSE_CREATE, "无权限操作此应用的卡密");
        
        // 检查卡密额度（代理操作时检查应用创建者的额度）
        int count = dto.getTotalCount() != null ? dto.getTotalCount() : 0;
        Long quotaOwnerId = agent != null ? application.getOwnerId() : userId;
        if (count > 0 && !userMembershipService.checkLicenseQuota(quotaOwnerId, count)) {
            throw new RuntimeException("卡密额度不足，本次需要 " + count + " 张，请升级会员或购买额度");
        }
        
        if (agent != null) {
            long total = dto.getTotalCount() == null ? 0 : dto.getTotalCount();
            agentAuthorizationService.consumeQuotaOrThrow(agent.getId(), dto.getKeyType(), total);
        }
        
        // 创建批次
        LicenseBatch batch = new LicenseBatch();
        batch.setAppId(dto.getAppId());
        batch.setCreatorId(userId);
        batch.setBatchName(dto.getBatchName() == null ? "" : dto.getBatchName());
        batch.setBatchCode(generateBatchCode());
        batch.setKeyType(dto.getKeyType());
        batch.setDurationValue(dto.getDurationValue());
        batch.setDurationUnit(dto.getDurationUnit());
        batch.setTotalCount(dto.getTotalCount());
        batch.setUsedCount(0);
        batch.setUseLimit(dto.getUseLimit() != null ? dto.getUseLimit() : 0);
        batch.setUnbindLimit(dto.getUnbindLimit() != null ? dto.getUnbindLimit() : 0);
        batch.setDeviceCheckEnabled(dto.getDeviceCheckEnabled() != null ? dto.getDeviceCheckEnabled() : true);
        batch.setIpCheckEnabled(dto.getIpCheckEnabled() != null ? dto.getIpCheckEnabled() : false);
        batch.setRemark(dto.getRemark());
        batch.setCreatedAt(LocalDateTime.now());
        
        if (licenseBatchMapper.insert(batch) != 1) throw new IllegalStateException("卡密批次创建失败");
        
        // 批量生成仅支持设置前缀（不支持指定整条卡密）
        final int totalLength = 16;
        String prefix = null;
        if (StringUtils.hasText(dto.getKeyPrefix())) {
            prefix = LicenseKeyCodePolicy.normalize(dto.getKeyPrefix());
            LicenseKeyCodePolicy.require(prefix, 1, totalLength - 1);
        }

        // 批量生成卡密
        List<LicenseKey> licenseKeys = new ArrayList<>();
        for (int i = 0; i < dto.getTotalCount(); i++) {
            LicenseKey licenseKey = new LicenseKey();
            licenseKey.setAppId(dto.getAppId());
            licenseKey.setOwnerId(userId);
            if (agent != null) {
                licenseKey.setAgentId(agent.getId());
            }
            
            // 生成唯一卡密（在当前应用下唯一）
            String keyCode;
            do {
                if (StringUtils.hasText(prefix)) {
                    keyCode = prefix + generateRandomSuffix(totalLength - LicenseKeyCodePolicy.length(prefix));
                } else {
                    keyCode = generateKeyCode();
                }
            } while (isKeyCodeExistsInApp(keyCode, dto.getAppId()));
            
            licenseKey.setKeyCode(keyCode);
            licenseKey.setKeyType(dto.getKeyType());
            licenseKey.setDurationValue(dto.getDurationValue());
            licenseKey.setDurationUnit(dto.getDurationUnit());
            licenseKey.setBatchId(batch.getId());
            licenseKey.setSource("BATCH");
            licenseKey.setStatus(1);
            licenseKey.setUseCount(0);
            licenseKey.setUnbindCount(0);
            licenseKey.setUseLimit(batch.getUseLimit());
            licenseKey.setUnbindLimit(batch.getUnbindLimit());
            licenseKey.setDeviceCheckEnabled(batch.getDeviceCheckEnabled());
            licenseKey.setIpCheckEnabled(batch.getIpCheckEnabled());
            licenseKey.setIsOnline(false);
            licenseKey.setHeartbeatInterval(60);
            licenseKey.setRemark(dto.getRemark());
            ensurePresetDurationUnitStored(licenseKey);
            
            LocalDateTime now = LocalDateTime.now();
            licenseKey.setCreatedAt(now);
            licenseKey.setUpdatedAt(now);
            
            if (licenseKeyMapper.insert(licenseKey) != 1) throw new IllegalStateException("卡密创建失败，已回滚本次生成");
            licenseKeys.add(licenseKey);
        }
        
        if (count > 0) {
            userMembershipService.consumeLicenseQuota(quotaOwnerId, count);
        }
        
        log.info("批量生成卡密成功: batchId={}, count={}, appId={}, userId={}",
                batch.getId(), dto.getTotalCount(), dto.getAppId(), userId);
        
        return licenseKeys;
    }
    
    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseKey updateLicenseKey(Long id, LicenseKeyDTO dto, Long userId) {
        LicenseKey licenseKey = lockLicenseKey(id);
        if (licenseKey == null) {
            throw new RuntimeException("卡密不存在");
        }
        
        // 检查权限
        ensureLicenseRecordPermission(licenseKey, userId, AgentPermissionCodes.LICENSE_UPDATE, "无权限操作此卡密");
        
        boolean clearBindDeviceId = false;
        boolean clearBindIp = false;

        // 更新字段
        if (dto.getUseLimit() != null) {
            licenseKey.setUseLimit(dto.getUseLimit());
        }
        if (dto.getUnbindLimit() != null) {
            licenseKey.setUnbindLimit(dto.getUnbindLimit());
        }
        if (dto.getUseTimeStart() != null) {
            licenseKey.setUseTimeStart(dto.getUseTimeStart());
        }
        if (dto.getUseTimeEnd() != null) {
            licenseKey.setUseTimeEnd(dto.getUseTimeEnd());
        }
        if (dto.getDeviceCheckEnabled() != null) {
            licenseKey.setDeviceCheckEnabled(dto.getDeviceCheckEnabled());
        }
        if (dto.getIpCheckEnabled() != null) {
            licenseKey.setIpCheckEnabled(dto.getIpCheckEnabled());
        }
        if (dto.getRemark() != null) {
            licenseKey.setRemark(dto.getRemark());
        }
        if (dto.getCoreData() != null) {
            licenseKey.setCoreData(dto.getCoreData());
        }
        if (dto.getMetadata() != null) {
            licenseKey.setMetadata(dto.getMetadata());
        }
        // 绑定设备/绑定IP：允许修改或清空（空字符串视为清空）
        if (dto.getBindDeviceId() != null) {
            String v = dto.getBindDeviceId();
            if (!StringUtils.hasText(v)) {
                clearBindDeviceId = true;
                licenseKey.setBindDeviceId(null);
            } else {
                String trimmed = v.trim();
                licenseKey.setBindDeviceId(trimmed);
            }
        }
        if (dto.getBindIp() != null) {
            String v = dto.getBindIp();
            if (!StringUtils.hasText(v)) {
                clearBindIp = true;
                licenseKey.setBindIp(null);
            } else {
                String trimmed = v.trim();
                licenseKey.setBindIp(trimmed);
            }
        }
        if (dto.getExpiresAt() != null) {
            LocalDateTime now = LocalDateTime.now();
            licenseKey.setExpiresAt(com.ayssu.ciphergate.util.PermanentMembershipPolicy.cap(dto.getExpiresAt()));
            if (licenseKey.getStatus() != null && licenseKey.getStatus() != 4) {
                licenseKey.setStatus(dto.getExpiresAt().isAfter(now) ? 2 : 3);
            }
        }
        
        licenseKey.setUpdatedAt(LocalDateTime.now());
        // 先更新常规字段（含绑定字段的非空更新）
        if (licenseKeyMapper.updateById(licenseKey) != 1) throw new IllegalStateException("卡密保存失败");
        // 再处理需要显式置空的绑定字段（updateById 会忽略 null 字段）
        if (clearBindDeviceId || clearBindIp || Boolean.TRUE.equals(dto.getClearUseTimeRange())) {
            LambdaUpdateWrapper<LicenseKey> clearWrapper = new LambdaUpdateWrapper<LicenseKey>()
                    .eq(LicenseKey::getId, licenseKey.getId())
                    .set(LicenseKey::getUpdatedAt, licenseKey.getUpdatedAt());
            if (clearBindDeviceId) {
                clearWrapper.set(LicenseKey::getBindDeviceId, null);
            }
            if (clearBindIp) {
                clearWrapper.set(LicenseKey::getBindIp, null);
            }
            if (Boolean.TRUE.equals(dto.getClearUseTimeRange())) {
                clearWrapper.set(LicenseKey::getUseTimeStart, null).set(LicenseKey::getUseTimeEnd, null);
                licenseKey.setUseTimeStart(null); licenseKey.setUseTimeEnd(null);
            }
            if (licenseKeyMapper.update(null, clearWrapper) != 1) throw new IllegalStateException("卡密限制保存失败");
        }
        
        log.info("更新卡密成功: id={}, userId={}", id, userId);
        
        fillRelatedInfo(licenseKey);
        return licenseKey;
    }
    
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void deleteLicenseKey(Long id, Long userId) {
        LicenseKey licenseKey = licenseKeyMapper.selectById(id);
        if (licenseKey == null) {
            throw new RuntimeException("卡密不存在");
        }
        
        // 检查权限
        ensureLicenseRecordPermission(licenseKey, userId, AgentPermissionCodes.LICENSE_DELETE, "无权限操作此卡密");
        
        // 软删除
        licenseKeyMapper.deleteById(id);
        
        log.info("删除卡密成功: id={}, userId={}",
                id, userId);
    }

    @Override
    public int deleteExpiredByApplication(Long appId, Long operatorId) {
        Long agentId = scopedAgentId(appId, operatorId, AgentPermissionCodes.LICENSE_DELETE);
        return licenseKeyMapper.delete(new LambdaQueryWrapper<LicenseKey>()
                .eq(LicenseKey::getAppId, appId)
                .eq(agentId != null, LicenseKey::getAgentId, agentId)
                .le(LicenseKey::getExpiresAt, LocalDateTime.now())
                .ne(LicenseKey::getStatus, 4));
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseBatchAddTimeResultDTO adjustExpiryByApplication(
            Long appId, int durationValue, String durationUnit, boolean subtract, Long operatorId) {
        Long agentId = scopedAgentId(appId, operatorId, AgentPermissionCodes.LICENSE_UPDATE);
        List<Long> ids = licenseKeyMapper.selectList(new LambdaQueryWrapper<LicenseKey>()
                .select(LicenseKey::getId)
                .eq(LicenseKey::getAppId, appId)
                .eq(agentId != null, LicenseKey::getAgentId, agentId)
                .isNotNull(LicenseKey::getFirstUsedAt)
                .isNotNull(LicenseKey::getExpiresAt)
                .ne(LicenseKey::getStatus, 4))
                .stream().map(LicenseKey::getId).toList();
        if (ids.isEmpty()) {
            LicenseBatchAddTimeResultDTO result = new LicenseBatchAddTimeResultDTO();
            result.setSuccessCount(0);
            result.setFailCount(0);
            result.setFailures(List.of());
            return result;
        }
        LicenseBatchAddTimeDTO dto = new LicenseBatchAddTimeDTO();
        dto.setIds(ids);
        dto.setDurationValue(durationValue);
        dto.setDurationUnit(durationUnit);
        return subtract ? batchSubtractExpiryTime(dto, operatorId) : batchAddExpiryTime(dto, operatorId);
    }

    private Long scopedAgentId(Long appId, Long operatorId, String permissionCode) {
        if (appId == null || appId <= 0) {
            throw new IllegalArgumentException("请选择应用");
        }
        AppAgent agent = ensureLicensePermission(appId, operatorId, permissionCode, "无权限操作此应用的卡密");
        if (agent == null || agentAuthorizationService.isScopeAllInApp(agent)
                || hasAgentPermission(agent, AgentPermissionCodes.LICENSE_VIEW_ALL)) {
            return null;
        }
        return java.util.Objects.requireNonNull(agent.getId());
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseBatchOperateResultDTO batchDelete(LicenseBatchDeleteDTO dto, Long operatorId) {
        if (dto.getIds() == null || dto.getIds().isEmpty()) {
            throw new RuntimeException("请至少选择一条卡密");
        }
        LicenseBatchOperateResultDTO result = new LicenseBatchOperateResultDTO();
        LinkedHashSet<Long> idSet = new LinkedHashSet<>(dto.getIds());
        int success = 0;
        for (Long id : idSet) {
            if (id == null) {
                continue;
            }
            LicenseKey key = licenseKeyMapper.selectById(id);
            if (key == null) {
                result.getFailures().add(new LicenseBatchOperateFailItem(id, null, "卡密不存在"));
                continue;
            }
            try {
                ensureLicenseRecordPermission(key, operatorId, AgentPermissionCodes.LICENSE_DELETE, "无权限操作此卡密");
            } catch (Exception e) {
                result.getFailures().add(new LicenseBatchOperateFailItem(id, null, e.getMessage()));
                continue;
            }
            try {
                licenseKeyMapper.deleteById(id);
                success++;
            } catch (Exception e) {
                result.getFailures().add(new LicenseBatchOperateFailItem(id, key.getKeyCode(), e.getMessage()));
            }
        }
        result.setSuccessCount(success);
        result.setFailCount(result.getFailures().size());
        log.info("卡密批量删除: operatorId={}, success={}, fail={}", operatorId, success, result.getFailCount());
        return result;
    }
    
    @Override
    @Transactional(rollbackFor = Exception.class)
    public void updateStatus(Long id, Integer status, Long userId) {
        LicenseKey licenseKey = licenseKeyMapper.selectOne(new LambdaQueryWrapper<LicenseKey>().eq(LicenseKey::getId, id).last("FOR UPDATE"));
        if (licenseKey == null) {
            throw new RuntimeException("卡密不存在");
        }
        
        // 检查权限
        ensureLicenseRecordPermission(licenseKey, userId, AgentPermissionCodes.LICENSE_UPDATE, "无权限操作此卡密");
        
        licenseKey.setStatus(status);
        licenseKey.setUpdatedAt(LocalDateTime.now());
        if (licenseKeyMapper.updateById(licenseKey) != 1) throw new IllegalStateException("卡密保存失败");
        
        log.info("更新卡密状态成功: id={}, status={}, userId={}", id, status, userId);
    }
    
    @Override
    public String generateKeyCode() {
        // 生成格式: 16位随机字符（纯字母数字，无横杠）
        String chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 去除易混淆字符 I,O,0,1
        SecureRandom random = new SecureRandom();
        StringBuilder sb = new StringBuilder();
        
        for (int i = 0; i < 16; i++) {
            sb.append(chars.charAt(random.nextInt(chars.length())));
        }
        
        String keyCode = sb.toString();
        
        // 检查是否重复
        if (getByKeyCode(keyCode) != null) {
            return generateKeyCode(); // 递归重新生成
        }
        
        return keyCode;
    }
    
    /**
     * 生成指定长度的随机后缀
     */
    private String generateRandomSuffix(int length) {
        String chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        SecureRandom random = new SecureRandom();
        StringBuilder sb = new StringBuilder();
        
        for (int i = 0; i < length; i++) {
            sb.append(chars.charAt(random.nextInt(chars.length())));
        }
        
        return sb.toString();
    }
    
    /**
     * 检查卡密是否在指定应用下已存在
     */
    private boolean isKeyCodeExistsInApp(String keyCode, Long appId) {
        LambdaQueryWrapper<LicenseKey> wrapper = new LambdaQueryWrapper<>();
        wrapper.eq(LicenseKey::getKeyCode, keyCode)
               .eq(LicenseKey::getAppId, appId);
        return licenseKeyMapper.selectCount(wrapper) > 0;
    }

    private boolean isKeyCodeExistsGlobal(String keyCode) {
        return licenseKeyMapper.countByKeyCodeGlobal(keyCode) > 0;
    }
    
    @Override
    public byte[] exportLicenseKeysExcel(LicenseKeyQueryDTO queryDTO, Long operatorId) {
        List<LicenseKey> list = queryLicenseKeysForExport(queryDTO, operatorId);
        DateTimeFormatter dtf = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
        ExcelWriter writer = ExcelUtil.getWriter(true);
        try {
            writer.writeHeadRow(List.of(
                    "卡密", "应用", "类型", "状态", "绑定设备", "绑定IP",
                    "使用次数", "解绑次数", "到期时间", "创建时间"));
            for (LicenseKey k : list) {
                fillRelatedInfo(k);
                List<Object> row = new ArrayList<>();
                row.add(k.getKeyCode());
                row.add(StringUtils.hasText(k.getAppName()) ? k.getAppName() : "");
                row.add(formatExportKeyType(k));
                row.add(formatExportStatus(k.getStatus()));
                row.add(StringUtils.hasText(k.getBindDeviceId()) ? k.getBindDeviceId() : "");
                row.add(StringUtils.hasText(k.getBindIp()) ? k.getBindIp() : "");
                int uc = k.getUseCount() == null ? 0 : k.getUseCount();
                int ul = k.getUseLimit() == null ? 0 : k.getUseLimit();
                row.add(ul <= 0 ? uc + " / 不限" : uc + " / " + ul);
                int ubc = k.getUnbindCount() == null ? 0 : k.getUnbindCount();
                int ubl = k.getUnbindLimit() == null ? 0 : k.getUnbindLimit();
                row.add(ubl <= 0 ? ubc + " / 不限" : ubc + " / " + ubl);
                row.add(k.getExpiresAt() != null ? dtf.format(k.getExpiresAt()) : "");
                row.add(k.getCreatedAt() != null ? dtf.format(k.getCreatedAt()) : "");
                writer.writeRow(row);
            }
            autoSizeExportColumns(writer, 10);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            writer.flush(out, true);
            return out.toByteArray();
        } finally {
            writer.close();
        }
    }

    @Override
    public byte[] generateImportTemplate() {
        return com.ayssu.ciphergate.util.LicenseImportTemplate.generate();
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseImportResult importLicenseKeys(byte[] excelBytes, Long appId, Long operatorId) {
        Application application = applicationMapper.selectById(appId);
        if (application == null) {
            throw new RuntimeException("应用不存在");
        }

        AppAgent importingAgent = ensureLicensePermission(appId, operatorId, AgentPermissionCodes.LICENSE_CREATE, "无权限导入此应用的卡密");
        Long quotaOwnerId = importingAgent != null ? application.getOwnerId() : operatorId;

        if (excelBytes == null || excelBytes.length == 0) {
            throw new RuntimeException("导入文件为空");
        }
        if (excelBytes.length > 10 * 1024 * 1024) {
            throw new RuntimeException("导入文件不能超过 10MB");
        }

        LicenseImportResult result = new LicenseImportResult();
        List<LicenseImportResult.FailItem> failItems = new ArrayList<>();

        cn.hutool.poi.excel.ExcelReader reader = cn.hutool.poi.excel.ExcelUtil.getReader(
                new java.io.ByteArrayInputStream(excelBytes));
        try {
            Sheet sheet = reader.getSheet();
            int lastRow = sheet.getLastRowNum();
            if (lastRow > 50_000) {
                throw new RuntimeException("单次最多导入 50000 行");
            }

            Set<String> batchKeyCodes = new LinkedHashSet<>();
            List<LicenseKey> validRows = new ArrayList<>();
            int processedRows = 0;
            for (int i = 1; i <= lastRow; i++) {
                if (isLicenseImportRowBlank(sheet, i)) {
                    continue;
                }
                processedRows++;
                int rowNum = i + 1;
                try {
                    for (var cell : sheet.getRow(i)) {
                        if (cell.getCellType() == org.apache.poi.ss.usermodel.CellType.FORMULA) {
                            throw new IllegalArgumentException("不支持公式单元格，请将卡密及其他内容粘贴为文本");
                        }
                    }
                    String keyCode = getCellStringValue(sheet, i, 0);
                    if (!StringUtils.hasText(keyCode)) {
                        failItems.add(new LicenseImportResult.FailItem(rowNum, "", "卡密为空"));
                        continue;
                    }
                    keyCode = LicenseKeyCodePolicy.require(LicenseKeyCodePolicy.normalize(keyCode), 6, LicenseKeyCodePolicy.MAX_LENGTH);

                    if (isKeyCodeExistsGlobal(keyCode)) {
                        if (licenseKeyMapper.countByKeyCodeDeleted(keyCode) > 0) {
                            failItems.add(new LicenseImportResult.FailItem(rowNum, keyCode, "系统中已存在该卡密（已删除），无法创建"));
                        } else {
                            failItems.add(new LicenseImportResult.FailItem(rowNum, keyCode, "卡密已存在"));
                        }
                        continue;
                    }
                    if (batchKeyCodes.contains(keyCode)) {
                        failItems.add(new LicenseImportResult.FailItem(rowNum, keyCode, "文件中卡密重复"));
                        continue;
                    }

                    String typeStr = getCellStringValue(sheet, i, 2);
                    String[] parsed = parseKeyTypeFromLabel(typeStr);
                    if (parsed == null) {
                        failItems.add(new LicenseImportResult.FailItem(rowNum, keyCode, "类型格式不正确: " + typeStr));
                        continue;
                    }

                    if ((parsed[1] != null && Integer.parseInt(parsed[1]) <= 0)
                            || ("CUSTOM".equals(parsed[0]) && (parsed[1] == null || parsed[2] == null))) {
                        failItems.add(new LicenseImportResult.FailItem(rowNum, keyCode, "类型请填写正数时长，例如 3天卡、72小时"));
                        continue;
                    }

                    LicenseKey lk = new LicenseKey();
                    lk.setAppId(appId);
                    lk.setOwnerId(operatorId);
                    if (importingAgent != null) lk.setAgentId(importingAgent.getId());
                    lk.setKeyCode(keyCode);
                    lk.setKeyType(parsed[0]);
                    if (parsed[1] != null) lk.setDurationValue(Integer.parseInt(parsed[1]));
                    if (parsed[2] != null) lk.setDurationUnit(parsed[2]);
                    lk.setSource("IMPORT");
                    lk.setStatus(1);
                    lk.setUseCount(0);
                    lk.setUnbindCount(0);
                    lk.setUseLimit(0);
                    lk.setUnbindLimit(0);
                    lk.setDeviceCheckEnabled(true);
                    lk.setIpCheckEnabled(false);
                    lk.setIsOnline(false);
                    lk.setHeartbeatInterval(60);

                    String bindDevice = getCellStringValue(sheet, i, 4);
                    if (StringUtils.hasText(bindDevice) && !"-".equals(bindDevice.trim())) {
                        lk.setBindDeviceId(bindDevice.trim());
                    }
                    String bindIp = getCellStringValue(sheet, i, 5);
                    if (StringUtils.hasText(bindIp) && !"-".equals(bindIp.trim())) {
                        lk.setBindIp(bindIp.trim());
                    }

                    lk.setUseLimit(parseImportLimit(getCellStringValue(sheet, i, 6), "使用次数限制"));
                    lk.setUnbindLimit(parseImportLimit(getCellStringValue(sheet, i, 7), "解绑次数限制"));

                    String expiresStr = getCellStringValue(sheet, i, 8);
                    if (StringUtils.hasText(expiresStr)) {
                        try {
                            lk.setExpiresAt(com.ayssu.ciphergate.util.PermanentMembershipPolicy.cap(LocalDateTime.parse(expiresStr.trim(), DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"))));
                        } catch (Exception e) {
                            failItems.add(new LicenseImportResult.FailItem(rowNum, keyCode, "到期时间格式必须为 yyyy-MM-dd HH:mm:ss: " + expiresStr));
                            continue;
                        }
                    }

                    ensurePresetDurationUnitStored(lk);
                    LocalDateTime now = LocalDateTime.now();
                    lk.setCreatedAt(now);
                    lk.setUpdatedAt(now);

                    validRows.add(lk);
                    batchKeyCodes.add(keyCode);
                } catch (Exception e) {
                    failItems.add(new LicenseImportResult.FailItem(rowNum, "", "处理异常: " + e.getMessage()));
                }
            }

            if (!validRows.isEmpty()) {
                // Check once under the membership lock, then keep inserts and consumption atomic.
                if (!userMembershipService.checkLicenseQuota(quotaOwnerId, validRows.size())) throw new IllegalStateException("卡密额度不足，未导入任何卡密");
                if (importingAgent != null) {
                    java.util.Map<String,Long> byType = validRows.stream().collect(java.util.stream.Collectors.groupingBy(LicenseKey::getKeyType, java.util.stream.Collectors.counting()));
                    for (var entry : new java.util.TreeMap<>(byType).entrySet()) agentAuthorizationService.consumeQuotaOrThrow(importingAgent.getId(), entry.getKey(), entry.getValue());
                }
                for (LicenseKey key : validRows) if (licenseKeyMapper.insert(key) != 1) throw new IllegalStateException("导入保存失败，已回滚本次导入");
                userMembershipService.consumeLicenseQuota(quotaOwnerId, validRows.size());
            }

            result.setTotalRows(processedRows);
            result.setSuccessCount(batchKeyCodes.size());
            result.setFailCount(failItems.size());
            result.setFailItems(failItems);

            if (!batchKeyCodes.isEmpty()) {
                LicenseBatch batch = new LicenseBatch();
                batch.setAppId(appId);
                batch.setCreatorId(operatorId);
                batch.setBatchName("导入_" + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMddHHmmss")));
                batch.setBatchCode(generateBatchCode());
                batch.setKeyType("IMPORT");
                batch.setTotalCount(batchKeyCodes.size());
                batch.setUsedCount(0);
                batch.setUseLimit(0);
                batch.setUnbindLimit(0);
                batch.setDeviceCheckEnabled(true);
                batch.setIpCheckEnabled(false);
                batch.setRemark("Excel导入");
                batch.setCreatedAt(LocalDateTime.now());
                if (licenseBatchMapper.insert(batch) != 1) throw new IllegalStateException("导入批次保存失败，已回滚本次导入");

                for (String kc : batchKeyCodes) {
                    LambdaUpdateWrapper<LicenseKey> uw = new LambdaUpdateWrapper<>();
                    uw.eq(LicenseKey::getKeyCode, kc)
                            .eq(LicenseKey::getAppId, appId)
                            .set(LicenseKey::getBatchId, batch.getId());
                    if (licenseKeyMapper.update(null, uw) != 1) throw new IllegalStateException("导入批次关联失败，已回滚本次导入");
                }
            }

            log.info("导入卡密完成: appId={}, 成功={}, 失败={}", appId, result.getSuccessCount(), result.getFailCount());
            return result;
        } finally {
            reader.close();
        }
    }

    private boolean isLicenseImportRowBlank(Sheet sheet, int row) {
        org.apache.poi.ss.usermodel.Row excelRow = sheet.getRow(row);
        if (excelRow == null) {
            return true;
        }
        for (int col = 0; col <= 9; col++) {
            if (StringUtils.hasText(getCellStringValue(sheet, row, col))) {
                return false;
            }
        }
        return true;
    }

    private String getCellStringValue(Sheet sheet, int row, int col) {
        var excelRow = sheet.getRow(row);
        if (excelRow == null) return null;
        var cell = excelRow.getCell(col);
        if (cell == null) return null;
        if (cell.getCellType() == org.apache.poi.ss.usermodel.CellType.FORMULA) {
            // Keep it nonempty for row detection; the row validator rejects it before parsing.
            return "=" + cell.getCellFormula();
        }
        if (cell.getCellType() == org.apache.poi.ss.usermodel.CellType.NUMERIC
                && org.apache.poi.ss.usermodel.DateUtil.isCellDateFormatted(cell)) {
            return cell.getLocalDateTimeCellValue().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
        }
        return new org.apache.poi.ss.usermodel.DataFormatter(java.util.Locale.ROOT).formatCellValue(cell);
    }

    private int parseImportLimit(String value, String field) {
        if (!StringUtils.hasText(value)) return 0;
        String normalized = value.trim();
        String[] parts = normalized.split("/", -1);
        if (parts.length > 2) throw new IllegalArgumentException(field + "请填写非负整数，例如 0、3，或旧格式 0 / 3");
        String limit = parts[parts.length - 1].trim();
        if ("不限".equals(limit)) return 0;
        if (!limit.matches("[0-9]+")) throw new IllegalArgumentException(field + "请填写非负整数，0 表示不限");
        try {
            return Integer.parseInt(limit);
        } catch (NumberFormatException error) {
            throw new IllegalArgumentException(field + "超出范围，最大为 " + Integer.MAX_VALUE);
        }
    }

    private String[] parseKeyTypeFromLabel(String label) {
        if (!StringUtils.hasText(label)) return null;
        String s = label.trim();
        String upper = s.toUpperCase();
        return switch (upper) {
            case "天卡" -> new String[]{"DAY", null, null};
            case "周卡" -> new String[]{"WEEK", null, null};
            case "月卡" -> new String[]{"MONTH", null, null};
            case "季卡" -> new String[]{"QUARTER", null, null};
            case "半年卡" -> new String[]{"HALF_YEAR", null, null};
            case "年卡" -> new String[]{"YEAR", null, null};
            case "永久卡" -> new String[]{"PERMANENT", null, null};
            case "自定义" -> new String[]{"CUSTOM", null, null};
            default -> {
                if (upper.endsWith("天卡")) {
                    String num = cleanMultiplier(s.substring(0, s.length() - 2).trim());
                    yield new String[]{"DAY", num, null};
                } else if (upper.endsWith("半年卡")) {
                    String num = cleanMultiplier(s.substring(0, s.length() - 3).trim());
                    yield new String[]{"HALF_YEAR", num, null};
                } else if (upper.endsWith("周卡")) {
                    String num = cleanMultiplier(s.substring(0, s.length() - 2).trim());
                    yield new String[]{"WEEK", num, null};
                } else if (upper.endsWith("月卡")) {
                    String num = cleanMultiplier(s.substring(0, s.length() - 2).trim());
                    yield new String[]{"MONTH", num, null};
                } else if (upper.endsWith("季卡")) {
                    String num = cleanMultiplier(s.substring(0, s.length() - 2).trim());
                    yield new String[]{"QUARTER", num, null};
                } else if (upper.endsWith("年卡")) {
                    String num = cleanMultiplier(s.substring(0, s.length() - 2).trim());
                    yield new String[]{"YEAR", num, null};
                } else if (upper.endsWith("小时")) {
                    String num = cleanMultiplier(s.substring(0, s.length() - 2).trim());
                    yield new String[]{"CUSTOM", num, "HOUR"};
                } else if (upper.endsWith("天")) {
                    String num = cleanMultiplier(s.substring(0, s.length() - 1).trim());
                    yield new String[]{"CUSTOM", num, "DAY"};
                } else if (upper.endsWith("月")) {
                    String num = cleanMultiplier(s.substring(0, s.length() - 1).trim());
                    yield new String[]{"CUSTOM", num, "MONTH"};
                } else if (upper.endsWith("年")) {
                    String num = cleanMultiplier(s.substring(0, s.length() - 1).trim());
                    yield new String[]{"CUSTOM", num, "YEAR"};
                }
                yield null;
            }
        };
    }

    private String cleanMultiplier(String num) {
        if (num == null) return null;
        String trimmed = num.trim();
        if (trimmed.toLowerCase().endsWith("x")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1).trim();
        }
        return trimmed.isEmpty() ? null : trimmed;
    }

    private List<LicenseKey> queryLicenseKeysForExport(LicenseKeyQueryDTO queryDTO, Long operatorId) {
        LambdaQueryWrapper<LicenseKey> wrapper = new LambdaQueryWrapper<>();
        applyApplicationScopeForLicenseQuery(wrapper, queryDTO, operatorId);
        applyRemarkAndBatchNameFilter(wrapper, queryDTO);
        applyGlobalKeywordFilter(wrapper, queryDTO);
        wrapper.in(queryDTO.getIds() != null && !queryDTO.getIds().isEmpty(), LicenseKey::getId, queryDTO.getIds());
        wrapper.like(StringUtils.hasText(queryDTO.getKeyCode()), LicenseKey::getKeyCode, queryDTO.getKeyCode())
               .eq(StringUtils.hasText(queryDTO.getKeyType()), LicenseKey::getKeyType, queryDTO.getKeyType())
               .eq(queryDTO.getBatchId() != null, LicenseKey::getBatchId, queryDTO.getBatchId())
               .orderByDesc(LicenseKey::getCreatedAt);

        // 状态筛选：过期(3)直接比较 expires_at
        if (queryDTO.getStatus() != null) {
            if (queryDTO.getStatus() == 3) {
                wrapper.le(LicenseKey::getExpiresAt, LocalDateTime.now())
                       .ne(LicenseKey::getStatus, 4);
            } else {
                wrapper.eq(LicenseKey::getStatus, queryDTO.getStatus());
            }
        }

        List<LicenseKey> list = licenseKeyMapper.selectList(wrapper);
        list.forEach(this::syncExpiredStatusIfNeeded);
        return list;
    }

    /**
     * 列表/导出：备注与批次名称模糊筛选
     */
    private void applyRemarkAndBatchNameFilter(LambdaQueryWrapper<LicenseKey> wrapper, LicenseKeyQueryDTO queryDTO) {
        if (wrapper == null || queryDTO == null) {
            return;
        }
        wrapper.like(StringUtils.hasText(queryDTO.getRemark()), LicenseKey::getRemark, queryDTO.getRemark());

        if (StringUtils.hasText(queryDTO.getBatchName())) {
            String bn = queryDTO.getBatchName().trim();
            List<LicenseBatch> batches = licenseBatchMapper.selectList(
                    new LambdaQueryWrapper<LicenseBatch>()
                            .like(LicenseBatch::getBatchName, bn)
                            .select(LicenseBatch::getId)
            );
            if (batches == null || batches.isEmpty()) {
                // 无匹配批次：强制无结果
                wrapper.apply("1=0");
                return;
            }
            List<Long> batchIds = batches.stream().map(LicenseBatch::getId).filter(id -> id != null).collect(Collectors.toList());
            if (batchIds.isEmpty()) {
                wrapper.apply("1=0");
                return;
            }
            wrapper.in(LicenseKey::getBatchId, batchIds);
        }
    }

    /**
     * 全局关键字：对常用字段做 OR like，方便“一个搜索框搜全部”。
     * 注意：该条件与其它筛选是 AND 关系，且内部是 (a like OR b like OR ...).
     */
    private void applyGlobalKeywordFilter(LambdaQueryWrapper<LicenseKey> wrapper, LicenseKeyQueryDTO queryDTO) {
        if (wrapper == null || queryDTO == null) {
            return;
        }
        if (!StringUtils.hasText(queryDTO.getKeyword())) {
            return;
        }
        String kw = queryDTO.getKeyword().trim();
        if (!StringUtils.hasText(kw)) {
            return;
        }

        // 批次名 -> batchId in (...)
        List<Long> batchIds = null;
        try {
            List<LicenseBatch> batches = licenseBatchMapper.selectList(
                    new LambdaQueryWrapper<LicenseBatch>()
                            .like(LicenseBatch::getBatchName, kw)
                            .select(LicenseBatch::getId)
            );
            if (batches != null && !batches.isEmpty()) {
                batchIds = batches.stream().map(LicenseBatch::getId).filter(id -> id != null).collect(Collectors.toList());
                if (batchIds.isEmpty()) {
                    batchIds = null;
                }
            }
        } catch (Exception ignored) {
            // 批次查询失败不影响其它字段 keyword 搜索
        }

        List<Long> finalBatchIds = batchIds;
        wrapper.and(w -> {
            w.like(LicenseKey::getKeyCode, kw)
                    .or()
                    .like(LicenseKey::getRemark, kw)
                    .or()
                    .like(LicenseKey::getBindDeviceId, kw)
                    .or()
                    .like(LicenseKey::getBindIp, kw);
            if (finalBatchIds != null && !finalBatchIds.isEmpty()) {
                w.or().in(LicenseKey::getBatchId, finalBatchIds);
            }
        });
    }

    private static void autoSizeExportColumns(ExcelWriter writer, int columnCount) {
        int[] widths = {38, 26, 20, 16, 30, 24, 20, 20, 26, 26};
        for (int col = 0; col < columnCount; col++) {
            writer.getSheet().setColumnWidth(col, widths[col] * 256);
        }
        writer.getSheet().createFreezePane(1, 1);
    }

    private static String formatExportStatus(Integer status) {
        if (status == null) {
            return "";
        }
        return switch (status) {
            case 1 -> "未使用";
            case 2 -> "使用中";
            case 3 -> "已到期";
            case 4 -> "已禁用";
            default -> String.valueOf(status);
        };
    }

    private static String formatExportKeyType(LicenseKey k) {
        String type = k.getKeyType();
        if (!StringUtils.hasText(type)) {
            return "";
        }
        String t = type.trim().toUpperCase();
        String base = switch (t) {
            case "DAY" -> "天卡";
            case "WEEK" -> "周卡";
            case "MONTH" -> "月卡";
            case "QUARTER" -> "季卡";
            case "HALF_YEAR" -> "半年卡";
            case "YEAR" -> "年卡";
            case "PERMANENT" -> "永久卡";
            case "CUSTOM" -> "自定义";
            default -> type;
        };
        if ("CUSTOM".equals(t) && k.getDurationValue() != null && StringUtils.hasText(k.getDurationUnit())) {
            String unit = switch (k.getDurationUnit().trim().toUpperCase()) {
                case "HOUR", "HOURS" -> "小时";
                case "DAY", "DAYS" -> "天";
                case "MONTH", "MONTHS" -> "月";
                case "YEAR", "YEARS" -> "年";
                default -> k.getDurationUnit();
            };
            return k.getDurationValue() + unit;
        }
        if (!"PERMANENT".equals(t) && !"CUSTOM".equals(t) && k.getDurationValue() != null) {
            return k.getDurationValue() + "x" + base;
        }
        return base;
    }

    private LicenseKey lockLicenseKey(Long id) {
        return licenseKeyMapper.selectOne(new LambdaQueryWrapper<LicenseKey>()
                .eq(LicenseKey::getId, id).last("FOR UPDATE"));
    }

    private static LocalDateTime plusDurationOnBase(LocalDateTime base, int mult, String unit) {
        if (!StringUtils.hasText(unit)) {
            return base.plusDays(mult);
        }
        String u = unit.trim().toUpperCase();
        return switch (u) {
            case "MIN", "MINUTE", "MINUTES" -> base.plusMinutes(mult);
            case "H", "HOUR", "HOURS" -> base.plusHours(mult);
            case "D", "DAY", "DAYS" -> base.plusDays(mult);
            case "W", "WEEK", "WEEKS" -> base.plusWeeks(mult);
            case "M", "MONTH", "MONTHS" -> base.plusMonths(mult);
            case "Y", "YEAR", "YEARS" -> base.plusYears(mult);
            default -> base.plusDays(mult);
        };
    }

    private static LocalDateTime minusDurationOnBase(LocalDateTime base, int mult, String unit) {
        if (!StringUtils.hasText(unit)) {
            return base.minusDays(mult);
        }
        String u = unit.trim().toUpperCase();
        return switch (u) {
            case "MIN", "MINUTE", "MINUTES" -> base.minusMinutes(mult);
            case "H", "HOUR", "HOURS" -> base.minusHours(mult);
            case "D", "DAY", "DAYS" -> base.minusDays(mult);
            case "W", "WEEK", "WEEKS" -> base.minusWeeks(mult);
            case "M", "MONTH", "MONTHS" -> base.minusMonths(mult);
            case "Y", "YEAR", "YEARS" -> base.minusYears(mult);
            default -> base.minusDays(mult);
        };
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseBatchAddTimeResultDTO batchAddExpiryTime(LicenseBatchAddTimeDTO dto, Long operatorId) {
        LicenseBatchAddTimeResultDTO result = new LicenseBatchAddTimeResultDTO();
        result.setFailures(new ArrayList<>());
        if (dto.getIds() == null || dto.getIds().isEmpty()) {
            throw new RuntimeException("请至少选择一条卡密");
        }
        Integer dv = dto.getDurationValue();
        if (dv == null || dv < 1) {
            throw new RuntimeException("加时数值必须大于0");
        }
        if (!StringUtils.hasText(dto.getDurationUnit())) {
            throw new RuntimeException("请选择加时单位");
        }
        LocalDateTime now = LocalDateTime.now();
        int success = 0;
        // Acquire overlapping batches in the same order so opposite selections do not deadlock.
        List<Long> idSet = dto.getIds().stream().filter(java.util.Objects::nonNull).distinct().sorted().toList();
        for (Long id : idSet) {
            if (id == null) {
                continue;
            }
            LicenseKey key = lockLicenseKey(id);
            if (key == null) {
                result.getFailures().add(new LicenseBatchAddTimeFailItem(id, null, "卡密不存在"));
                continue;
            }
            try {
                ensureLicenseRecordPermission(key, operatorId, AgentPermissionCodes.LICENSE_UPDATE, "无权限操作该卡密");
            } catch (Exception e) {
                result.getFailures().add(new LicenseBatchAddTimeFailItem(id, null, e.getMessage()));
                continue;
            }
            if (key.getFirstUsedAt() == null) {
                result.getFailures().add(new LicenseBatchAddTimeFailItem(id, key.getKeyCode(), "该卡密未激活"));
                continue;
            }
            if (key.getStatus() != null && key.getStatus() == 4) {
                result.getFailures().add(new LicenseBatchAddTimeFailItem(id, key.getKeyCode(), "该卡密已禁用"));
                continue;
            }
            if (key.getExpiresAt() == null) {
                result.getFailures().add(new LicenseBatchAddTimeFailItem(id, key.getKeyCode(), "该卡密无到期时间，无法加时"));
                continue;
            }
            LocalDateTime base = key.getExpiresAt();
            if (!base.isAfter(now)) {
                base = now;
            }
            LocalDateTime newExp = plusDurationOnBase(base, dv, dto.getDurationUnit());
            key.setExpiresAt(com.ayssu.ciphergate.util.PermanentMembershipPolicy.cap(newExp));
            if (key.getStatus() != null && key.getStatus() == 3 && newExp.isAfter(now)) {
                key.setStatus(2);
            }
            key.setUpdatedAt(now);
            if (licenseKeyMapper.updateById(key) != 1) throw new IllegalStateException("卡密加时保存失败，已回滚本次加时");
            success++;
        }
        result.setSuccessCount(success);
        result.setFailCount(result.getFailures().size());
        log.info("卡密批量加时: operatorId={}, success={}, fail={}", operatorId, success, result.getFailCount());
        return result;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseBatchAddTimeResultDTO batchSubtractExpiryTime(LicenseBatchAddTimeDTO dto, Long operatorId) {
        LicenseBatchAddTimeResultDTO result = new LicenseBatchAddTimeResultDTO();
        result.setFailures(new ArrayList<>());
        if (dto.getIds() == null || dto.getIds().isEmpty()) {
            throw new RuntimeException("请至少选择一条卡密");
        }
        Integer dv = dto.getDurationValue();
        if (dv == null || dv < 1) {
            throw new RuntimeException("扣减数值必须大于0");
        }
        if (!StringUtils.hasText(dto.getDurationUnit())) {
            throw new RuntimeException("请选择扣减单位");
        }
        LocalDateTime now = LocalDateTime.now();
        int success = 0;
        List<Long> idSet = dto.getIds().stream().filter(java.util.Objects::nonNull).distinct().sorted().toList();
        for (Long id : idSet) {
            if (id == null) {
                continue;
            }
            LicenseKey key = lockLicenseKey(id);
            if (key == null) {
                result.getFailures().add(new LicenseBatchAddTimeFailItem(id, null, "卡密不存在"));
                continue;
            }
            try {
                ensureLicenseRecordPermission(key, operatorId, AgentPermissionCodes.LICENSE_UPDATE, "无权限操作该卡密");
            } catch (Exception e) {
                result.getFailures().add(new LicenseBatchAddTimeFailItem(id, null, e.getMessage()));
                continue;
            }
            if (key.getFirstUsedAt() == null) {
                result.getFailures().add(new LicenseBatchAddTimeFailItem(id, key.getKeyCode(), "该卡密未激活"));
                continue;
            }
            if (key.getStatus() != null && key.getStatus() == 4) {
                result.getFailures().add(new LicenseBatchAddTimeFailItem(id, key.getKeyCode(), "该卡密已禁用"));
                continue;
            }
            if (key.getExpiresAt() == null) {
                result.getFailures().add(new LicenseBatchAddTimeFailItem(id, key.getKeyCode(), "该卡密无到期时间，无法扣时"));
                continue;
            }
            LocalDateTime newExp = minusDurationOnBase(
                    com.ayssu.ciphergate.util.PermanentMembershipPolicy.cap(key.getExpiresAt()), dv, dto.getDurationUnit());
            key.setExpiresAt(com.ayssu.ciphergate.util.PermanentMembershipPolicy.cap(newExp));
            if (newExp.isAfter(now)) {
                key.setStatus(2);
            } else {
                key.setStatus(3);
            }
            key.setUpdatedAt(now);
            if (licenseKeyMapper.updateById(key) != 1) throw new IllegalStateException("卡密扣时保存失败，已回滚本次扣时");
            success++;
        }
        result.setSuccessCount(success);
        result.setFailCount(result.getFailures().size());
        log.info("卡密批量扣时: operatorId={}, success={}, fail={}", operatorId, success, result.getFailCount());
        return result;
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseBatchOperateResultDTO batchUpdateStatus(LicenseBatchStatusDTO dto, Long operatorId) {
        if (dto.getStatus() == null) {
            throw new RuntimeException("状态不能为空");
        }
        return executeBatchUpdate(dto.getIds(), operatorId, "批量更新状态", (key, now) -> {
            if (key.getStatus() != null && key.getStatus().equals(dto.getStatus())) {
                throw new RuntimeException("状态已是目标值");
            }
            key.setStatus(dto.getStatus());
            key.setUpdatedAt(now);
            if (licenseKeyMapper.updateById(key) != 1) throw new IllegalStateException("卡密保存失败");
        });
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseBatchOperateResultDTO batchUnbind(LicenseBatchUnbindDTO dto, Long operatorId) {
        boolean unbindDevice = Boolean.TRUE.equals(dto.getUnbindDevice());
        boolean unbindIp = Boolean.TRUE.equals(dto.getUnbindIp());
        if (!unbindDevice && !unbindIp) {
            throw new RuntimeException("请至少选择一种解绑类型");
        }
        return executeBatchUpdate(dto.getIds(), operatorId, "批量解绑", (key, now) -> {
            boolean changed = false;
            LambdaUpdateWrapper<LicenseKey> updateWrapper = new LambdaUpdateWrapper<LicenseKey>()
                    .eq(LicenseKey::getId, key.getId())
                    .set(LicenseKey::getUpdatedAt, now);
            if (unbindDevice && StringUtils.hasText(key.getBindDeviceId())) {
                updateWrapper.set(LicenseKey::getBindDeviceId, null);
                key.setBindDeviceId(null);
                changed = true;
            }
            if (unbindIp && StringUtils.hasText(key.getBindIp())) {
                updateWrapper.set(LicenseKey::getBindIp, null);
                key.setBindIp(null);
                changed = true;
            }
            if (!changed) {
                throw new RuntimeException(unbindDevice && unbindIp ? "当前未绑定设备/IP" : (unbindDevice ? "当前未绑定设备" : "当前未绑定IP"));
            }
            key.setUpdatedAt(now);
            if (licenseKeyMapper.update(null, updateWrapper) != 1) throw new IllegalStateException("卡密保存失败");
        });
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseBatchOperateResultDTO batchSetUseLimit(LicenseBatchSetUseLimitDTO dto, Long operatorId) {
        return executeBatchUpdate(dto.getIds(), operatorId, "批量设置使用次数限制", (key, now) -> {
            key.setUseLimit(dto.getUseLimit());
            key.setUpdatedAt(now);
            if (licenseKeyMapper.updateById(key) != 1) throw new IllegalStateException("卡密保存失败");
        });
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseBatchOperateResultDTO batchSetUnbindLimit(LicenseBatchSetUnbindLimitDTO dto, Long operatorId) {
        return executeBatchUpdate(dto.getIds(), operatorId, "批量设置解绑次数限制", (key, now) -> {
            key.setUnbindLimit(dto.getUnbindLimit());
            key.setUpdatedAt(now);
            if (licenseKeyMapper.updateById(key) != 1) throw new IllegalStateException("卡密保存失败");
        });
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseBatchOperateResultDTO batchSetUseTimeRange(LicenseBatchSetUseTimeDTO dto, Long operatorId) {
        boolean clear = Boolean.TRUE.equals(dto.getClearTimeRange());
        return executeBatchUpdate(dto.getIds(), operatorId, "批量设置使用时间段", (key, now) -> {
            if (clear) {
                if (licenseKeyMapper.update(null, new LambdaUpdateWrapper<LicenseKey>()
                        .eq(LicenseKey::getId, key.getId())
                        .set(LicenseKey::getUseTimeStart, null)
                        .set(LicenseKey::getUseTimeEnd, null)
                        .set(LicenseKey::getUpdatedAt, now)) != 1) throw new IllegalStateException("卡密保存失败");
                key.setUseTimeStart(null);
                key.setUseTimeEnd(null);
                key.setUpdatedAt(now);
                return;
            }
            key.setUseTimeStart(dto.getUseTimeStart());
            key.setUseTimeEnd(dto.getUseTimeEnd());
            key.setUpdatedAt(now);
            if (licenseKeyMapper.updateById(key) != 1) throw new IllegalStateException("卡密保存失败");
        });
    }

    private LicenseBatchOperateResultDTO executeBatchUpdate(List<Long> ids,
                                                            Long operatorId,
                                                            String actionName,
                                                            BiConsumer<LicenseKey, LocalDateTime> updater) {
        if (ids == null || ids.isEmpty()) {
            throw new RuntimeException("请至少选择一条卡密");
        }
        LicenseBatchOperateResultDTO result = new LicenseBatchOperateResultDTO();
        LinkedHashSet<Long> idSet = new LinkedHashSet<>(ids.stream().filter(java.util.Objects::nonNull).sorted().toList());
        LocalDateTime now = LocalDateTime.now();
        int success = 0;
        for (Long id : idSet) {
            if (id == null) {
                continue;
            }
            LicenseKey key = licenseKeyMapper.selectOne(new LambdaQueryWrapper<LicenseKey>().eq(LicenseKey::getId, id).last("FOR UPDATE"));
            if (key == null) {
                result.getFailures().add(new LicenseBatchOperateFailItem(id, null, "卡密不存在"));
                continue;
            }
            try {
                ensureLicenseRecordPermission(key, operatorId, AgentPermissionCodes.LICENSE_UPDATE, "无权限操作该卡密");
            } catch (Exception e) {
                result.getFailures().add(new LicenseBatchOperateFailItem(id, null, e.getMessage()));
                continue;
            }
            try {
                updater.accept(key, now);
                success++;
            } catch (Exception e) {
                result.getFailures().add(new LicenseBatchOperateFailItem(id, key.getKeyCode(), e.getMessage()));
            }
        }
        result.setSuccessCount(success);
        result.setFailCount(result.getFailures().size());
        log.info("{}: operatorId={}, success={}, fail={}", actionName, operatorId, success, result.getFailCount());
        return result;
    }

    /**
     * 后台管理员解绑设备：不扣减 {@code expires_at}（与三方换绑扣时无关）。
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseKey unbindDevice(Long id, Long operatorId) {
        LicenseKey licenseKey = licenseKeyMapper.selectOne(new LambdaQueryWrapper<LicenseKey>().eq(LicenseKey::getId, id).last("FOR UPDATE"));
        if (licenseKey == null) {
            throw new RuntimeException("卡密不存在");
        }
        ensureLicenseRecordPermission(licenseKey, operatorId, AgentPermissionCodes.LICENSE_UPDATE, "无权限操作此卡密");
        if (!StringUtils.hasText(licenseKey.getBindDeviceId())) {
            throw new RuntimeException("当前未绑定设备");
        }
        LocalDateTime now = LocalDateTime.now();
        // updateById 默认忽略 null 字段，无法清空 bind_device_id，必须用 UpdateWrapper 显式置空
        if (licenseKeyMapper.update(null, new LambdaUpdateWrapper<LicenseKey>()
                .eq(LicenseKey::getId, licenseKey.getId())
                .set(LicenseKey::getBindDeviceId, null)
                .set(LicenseKey::getUpdatedAt, now)) != 1) throw new IllegalStateException("卡密解绑保存失败");
        licenseKey.setBindDeviceId(null);
        licenseKey.setUpdatedAt(now);
        log.info("卡密解绑设备: id={}, operatorId={}", id, operatorId);
        fillRelatedInfo(licenseKey);
        return licenseKey;
    }

    /**
     * 后台管理员解绑 IP：不扣减 {@code expires_at}。
     */
    @Override
    @Transactional(rollbackFor = Exception.class)
    public LicenseKey unbindIp(Long id, Long operatorId) {
        LicenseKey licenseKey = licenseKeyMapper.selectOne(new LambdaQueryWrapper<LicenseKey>().eq(LicenseKey::getId, id).last("FOR UPDATE"));
        if (licenseKey == null) {
            throw new RuntimeException("卡密不存在");
        }
        ensureLicenseRecordPermission(licenseKey, operatorId, AgentPermissionCodes.LICENSE_UPDATE, "无权限操作此卡密");
        if (!StringUtils.hasText(licenseKey.getBindIp())) {
            throw new RuntimeException("当前未绑定IP");
        }
        LocalDateTime now = LocalDateTime.now();
        if (licenseKeyMapper.update(null, new LambdaUpdateWrapper<LicenseKey>()
                .eq(LicenseKey::getId, licenseKey.getId())
                .set(LicenseKey::getBindIp, null)
                .set(LicenseKey::getUpdatedAt, now)) != 1) throw new IllegalStateException("卡密解绑保存失败");
        licenseKey.setBindIp(null);
        licenseKey.setUpdatedAt(now);
        log.info("卡密解绑IP: id={}, operatorId={}", id, operatorId);
        fillRelatedInfo(licenseKey);
        return licenseKey;
    }

    private void ensureUnbindQuota(LicenseKey key) {
        int limit = key.getUnbindLimit() == null ? 0 : key.getUnbindLimit();
        if (limit <= 0) {
            return;
        }
        int used = key.getUnbindCount() == null ? 0 : key.getUnbindCount();
        if (used >= limit) {
            throw new RuntimeException("解绑次数已达上限（" + limit + " 次），无法继续解绑");
        }
    }

    private void bumpUnbindCount(LicenseKey key) {
        int used = key.getUnbindCount() == null ? 0 : key.getUnbindCount();
        key.setUnbindCount(used + 1);
    }

    @Override
    public void syncExpiredStatusIfNeeded(LicenseKey licenseKey) {
        if (licenseKey == null) {
            return;
        }
        if (licenseKey.getStatus() != null && licenseKey.getStatus() == 4) {
            return;
        }
        if (licenseKey.getExpiresAt() == null) {
            return;
        }
        LocalDateTime now = LocalDateTime.now();
        if (licenseKey.getExpiresAt().isAfter(now)) {
            return;
        }
        // 已到期：仅在内存中标记，不写库（查询列表时无需持久化）
        licenseKey.setStatus(3);
    }
    
    private List<Long> listOwnedApplicationIds(Long userId) {
        return applicationMapper.selectList(
                new LambdaQueryWrapper<Application>().select(Application::getId).eq(Application::getOwnerId, userId))
                .stream()
                .map(Application::getId)
                .toList();
    }
    
    /**
     * 非管理员仅能查询/导出本人拥有应用下的卡密；客户端传入的 ownerId 对非管理员不生效。
     */
    private void applyApplicationScopeForLicenseQuery(LambdaQueryWrapper<LicenseKey> wrapper,
                                                      LicenseKeyQueryDTO queryDTO,
                                                      Long operatorId) {
        if (securityUtils.isAdmin(operatorId)) {
            wrapper.eq(queryDTO.getAppId() != null, LicenseKey::getAppId, queryDTO.getAppId())
                   .eq(queryDTO.getOwnerId() != null, LicenseKey::getOwnerId, queryDTO.getOwnerId());
            return;
        }
        if (queryDTO.getAppId() != null) {
            Long appId = queryDTO.getAppId();
            if (agentAuthorizationService.isOwner(appId, operatorId)) {
                wrapper.eq(LicenseKey::getAppId, appId);
                return;
            }
            AppAgent agent = ensureLicenseListPermission(appId, operatorId, "无权限查询该应用");
            if (agentAuthorizationService.isScopeAllInApp(agent) || hasAgentPermission(agent, AgentPermissionCodes.LICENSE_VIEW_ALL)) {
                wrapper.eq(LicenseKey::getAppId, appId);
            } else {
                wrapper.eq(LicenseKey::getAppId, appId).eq(LicenseKey::getAgentId, agent.getId());
            }
            return;
        }
        List<Long> ownedAppIds = listOwnedApplicationIds(operatorId);
        List<AppAgent> agents = agentAuthorizationService.listEnabledAgentsForUser(operatorId);
        log.info("卡密查询代理范围: operatorId={}, ownedAppIds={}, agentCount={}",
                operatorId, ownedAppIds, agents.size());
        if (ownedAppIds.isEmpty() && agents.isEmpty()) {
            wrapper.apply("1=0");
        } else {
            wrapper.and(w -> {
                boolean hasCond = false;
                if (!ownedAppIds.isEmpty()) {
                    w.in(LicenseKey::getAppId, ownedAppIds);
                    hasCond = true;
                }
                for (AppAgent agent : agents) {
                    boolean canList = canAgentListLicense(agent);
                    boolean viewAll = hasAgentPermission(agent, AgentPermissionCodes.LICENSE_VIEW_ALL);
                    log.info("卡密查询代理命中: operatorId={}, agentId={}, appId={}, canList={}, viewAll={}, scopeMode={}",
                            operatorId, agent.getId(), agent.getAppId(), canList, viewAll, agent.getScopeMode());
                    if (!canAgentListLicense(agent)) {
                        continue;
                    }
                    if (agentAuthorizationService.isScopeAllInApp(agent) || hasAgentPermission(agent, AgentPermissionCodes.LICENSE_VIEW_ALL)) {
                        if (hasCond) {
                            w.or();
                        }
                        w.eq(LicenseKey::getAppId, agent.getAppId());
                        hasCond = true;
                    } else {
                        if (hasCond) {
                            w.or();
                        }
                        w.eq(LicenseKey::getAppId, agent.getAppId()).eq(LicenseKey::getAgentId, agent.getId());
                        hasCond = true;
                    }
                }
                if (!hasCond) {
                    w.apply("1=0");
                }
            });
        }
    }

    /** Recheck current application/action/record permissions before exposing a cached operation result. */
    public void assertOperationReplayPermission(Long appId, List<Long> recordIds, Long actorId, boolean creation) {
        String message = "当前无权限查看该卡密操作结果";
        if (actorId == null || actorId <= 0 || recordIds == null) throw new RuntimeException(message);
        if (creation) {
            if (appId == null || applicationMapper.selectById(appId) == null) throw new RuntimeException(message);
            ensureLicensePermission(appId, actorId, AgentPermissionCodes.LICENSE_CREATE, message);
        } else if (recordIds.isEmpty()) {
            throw new RuntimeException(message);
        }
        for (Long recordId : new LinkedHashSet<>(recordIds)) {
            if (recordId == null || recordId <= 0) throw new RuntimeException(message);
            LicenseKey record = licenseKeyMapper.selectById(recordId);
            if (record == null || record.getAppId() == null || (appId != null && !appId.equals(record.getAppId()))
                    || applicationMapper.selectById(record.getAppId()) == null) throw new RuntimeException(message);
            ensureLicenseRecordPermission(record, actorId,
                    creation ? AgentPermissionCodes.LICENSE_CREATE : AgentPermissionCodes.LICENSE_UPDATE, message);
        }
    }

    /** 应用权限和记录归属同时成立，按 ID 操作与列表中的代理范围一致。 */
    private void ensureLicenseRecordPermission(LicenseKey licenseKey, Long operatorId,
                                               String permissionCode, String message) {
        if (licenseKey == null || licenseKey.getAppId() == null) {
            throw new RuntimeException(message);
        }
        AppAgent agent = AgentPermissionCodes.LICENSE_LIST.equals(permissionCode)
                ? ensureLicenseListPermission(licenseKey.getAppId(), operatorId, message)
                : ensureLicensePermission(licenseKey.getAppId(), operatorId, permissionCode, message);
        if (agent == null
                || agentAuthorizationService.isScopeAllInApp(agent)
                || hasAgentPermission(agent, AgentPermissionCodes.LICENSE_VIEW_ALL)) {
            return;
        }
        if (licenseKey.getAgentId() == null || !licenseKey.getAgentId().equals(agent.getId())) {
            throw new RuntimeException(message);
        }
    }

    private AppAgent ensureLicensePermission(Long appId, Long userId, String permissionCode, String message) {
        if (securityUtils.isAdmin(userId) || agentAuthorizationService.isOwner(appId, userId)) {
            return null;
        }
        AppAgent agent = agentAuthorizationService.findEnabledAgentForUser(appId, userId);
        if (agent == null) {
            throw new RuntimeException(message);
        }
        if (!hasAgentPermission(agent, permissionCode)) {
            throw new RuntimeException(message);
        }
        return agent;
    }

    private AppAgent ensureLicenseListPermission(Long appId, Long userId, String message) {
        if (securityUtils.isAdmin(userId) || agentAuthorizationService.isOwner(appId, userId)) {
            return null;
        }
        AppAgent agent = agentAuthorizationService.findEnabledAgentForUser(appId, userId);
        if (agent == null) {
            throw new RuntimeException(message);
        }
        if (!canAgentListLicense(agent)) {
            throw new RuntimeException(message);
        }
        return agent;
    }

    private boolean canAgentListLicense(AppAgent agent) {
        return hasAgentPermission(agent, AgentPermissionCodes.LICENSE_LIST)
                || hasAgentPermission(agent, AgentPermissionCodes.LICENSE_VIEW_ALL);
    }

    private boolean hasAgentPermission(AppAgent agent, String permissionCode) {
        if (agent == null || !StringUtils.hasText(permissionCode)) {
            return false;
        }
        return agentAuthorizationService.getAgentPermissions(agent.getId()).contains(permissionCode.trim().toUpperCase());
    }
    
    /**
     * 填充关联信息
     */
    /**
     * 预设卡密类型在创建时若未带 durationUnit，写入与类型一致的单位，便于展示与到期计算一致。
     */
    private void ensurePresetDurationUnitStored(LicenseKey licenseKey) {
        if (licenseKey == null || !StringUtils.hasText(licenseKey.getKeyType())) {
            return;
        }
        String kt = licenseKey.getKeyType().trim().toUpperCase();
        if ("CUSTOM".equals(kt) || "PERMANENT".equals(kt)) {
            return;
        }
        if (StringUtils.hasText(licenseKey.getDurationUnit())) {
            return;
        }
        String unit = switch (kt) {
            case "DAY" -> "DAY";
            case "WEEK" -> "WEEK";
            case "MONTH" -> "MONTH";
            case "QUARTER" -> "QUARTER";
            case "HALF_YEAR" -> "HALF_YEAR";
            case "YEAR" -> "YEAR";
            default -> null;
        };
        if (unit != null) {
            licenseKey.setDurationUnit(unit);
        }
    }

    private void fillRelatedInfo(LicenseKey licenseKey) {
        syncExpiredStatusIfNeeded(licenseKey);
        LocalDateTime cutoff = LocalDateTime.now().minusMinutes(5);
        boolean online = licenseKey.getLastUsedAt() != null && licenseKey.getLastUsedAt().isAfter(cutoff);
        licenseKey.setIsOnline(online);

        // 填充应用名称
        if (licenseKey.getAppId() != null) {
            Application application = applicationMapper.selectById(licenseKey.getAppId());
            if (application != null) {
                licenseKey.setAppName(application.getAppName());
            }
        }
        
        // 填充创建者名称
        if (licenseKey.getOwnerId() != null) {
            User user = userMapper.selectById(licenseKey.getOwnerId());
            if (user != null) {
                licenseKey.setOwnerName(user.getName() != null ? user.getName() : user.getLogin());
            }
        }

        // 填充创建来源与代理名称
        if (licenseKey.getAgentId() != null) {
            licenseKey.setCreatorType("AGENT");
            AppAgent agent = appAgentMapper.selectById(licenseKey.getAgentId());
            if (agent != null && agent.getUserId() != null) {
                User agentUser = userMapper.selectById(agent.getUserId());
                if (agentUser != null) {
                    String base = StringUtils.hasText(agentUser.getName()) ? agentUser.getName() : agentUser.getLogin();
                    licenseKey.setAgentDisplayName(base + " #" + agentUser.getId());
                } else {
                    licenseKey.setAgentDisplayName("#" + agent.getUserId());
                }
            }
        } else {
            licenseKey.setCreatorType("SELF");
        }
        
        // 填充批次名称
        if (licenseKey.getBatchId() != null) {
            LicenseBatch batch = licenseBatchMapper.selectById(licenseKey.getBatchId());
            if (batch != null) {
                licenseKey.setBatchName(batch.getBatchName());
            }
        }

        // 填充绑定IP区域（开启且可解析时）
        if (StringUtils.hasText(licenseKey.getBindIp())) {
            geoIpService.resolve(licenseKey.getBindIp().trim()).ifPresent(geo ->
                    licenseKey.setBindIpRegion(formatRegion(geo.country(), geo.province(), geo.city()))
            );
        }
    }

    private String formatRegion(String country, String province, String city) {
        String c = StringUtils.hasText(country) ? country.trim() : "";
        String p = StringUtils.hasText(province) ? province.trim() : "";
        String ci = StringUtils.hasText(city) ? city.trim() : "";
        StringBuilder sb = new StringBuilder();
        if (!c.isEmpty()) sb.append(c);
        if (!p.isEmpty()) {
            if (!sb.isEmpty()) sb.append(" / ");
            sb.append(p);
        }
        if (!ci.isEmpty()) {
            if (!sb.isEmpty()) sb.append(" / ");
            sb.append(ci);
        }
        return sb.isEmpty() ? null : sb.toString();
    }
    
    /**
     * 生成批次编号
     */
    private String generateBatchCode() {
        return "BATCH-" + System.currentTimeMillis() + "-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
    }
}
