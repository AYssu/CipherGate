package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.agent.AgentAuthorizationService;
import com.ayssu.ciphergate.agent.AgentPermissionCodes;
import com.ayssu.ciphergate.entity.AppAgent;
import com.ayssu.ciphergate.entity.LicenseKey;
import com.ayssu.ciphergate.mapper.AppAgentMapper;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.mapper.LicenseBatchMapper;
import com.ayssu.ciphergate.mapper.LicenseKeyMapper;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.ayssu.ciphergate.service.impl.LicenseKeyServiceImpl;
import com.ayssu.ciphergate.util.SecurityUtils;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class LicenseApplicationBulkTest {
    private final LicenseKeyMapper keys = mock(LicenseKeyMapper.class);
    private final AgentAuthorizationService authorization = mock(AgentAuthorizationService.class);
    private final LicenseKeyServiceImpl service = new LicenseKeyServiceImpl(
            keys, mock(LicenseBatchMapper.class), mock(ApplicationMapper.class),
            mock(AppAgentMapper.class), mock(UserMapper.class), mock(SecurityUtils.class),
            authorization, mock(GeoIpService.class), mock(UserMembershipService.class));

    @BeforeEach
    void setUp() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "license-bulk"), LicenseKey.class);
    }

    @Test
    void expiredDeleteIsLimitedToApplicationAndAgent() {
        AppAgent agent = new AppAgent();
        agent.setId(23L);
        when(authorization.findEnabledAgentForUser(4L, 7L)).thenReturn(agent);
        when(authorization.getAgentPermissions(23L)).thenReturn(Set.of(AgentPermissionCodes.LICENSE_DELETE));
        when(keys.delete(any())).thenAnswer(call -> {
            var criteria = call.<com.baomidou.mybatisplus.core.conditions.Wrapper<LicenseKey>>getArgument(0);
            String sql = criteria.getSqlSegment();
            assertTrue(sql.contains("app_id ="));
            assertTrue(sql.contains("agent_id ="));
            assertTrue(sql.contains("expires_at <="));
            assertTrue(sql.contains("status <>"));
            return 25;
        });
        assertEquals(25, service.deleteExpiredByApplication(4L, 7L));
    }

    @Test
    void appTimeAdjustmentSelectsEligibleCardsInAgentScope() {
        AppAgent agent = new AppAgent();
        agent.setId(23L);
        when(authorization.findEnabledAgentForUser(4L, 7L)).thenReturn(agent);
        when(authorization.getAgentPermissions(23L)).thenReturn(Set.of(AgentPermissionCodes.LICENSE_UPDATE));
        when(keys.selectList(any())).thenAnswer(call -> {
            var criteria = call.<com.baomidou.mybatisplus.core.conditions.Wrapper<LicenseKey>>getArgument(0);
            String sql = criteria.getSqlSegment();
            assertTrue(sql.contains("app_id ="));
            assertTrue(sql.contains("agent_id ="));
            assertTrue(sql.contains("first_used_at IS NOT NULL"));
            assertTrue(sql.contains("expires_at IS NOT NULL"));
            assertTrue(sql.contains("status <>"));
            return java.util.List.of();
        });
        assertEquals(0, service.adjustExpiryByApplication(4L, 1, "DAY", true, 7L).getSuccessCount());
        verify(keys, never()).updateById(any(LicenseKey.class));
    }

    @Test
    void unauthorizedOperatorCannotWrite() {
        assertThrows(RuntimeException.class, () -> service.deleteExpiredByApplication(4L, 7L));
        assertThrows(RuntimeException.class, () -> service.adjustExpiryByApplication(4L, 1, "DAY", true, 7L));
        verifyNoInteractions(keys);
    }
}
