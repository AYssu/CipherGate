package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.agent.AgentAuthorizationService;
import com.ayssu.ciphergate.entity.*;
import com.ayssu.ciphergate.mapper.*;
import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AgentCardCostTest {
    @Test
    void chargeBatchAndRejectInsufficientBalance() {
        var agents = mock(AppAgentMapper.class);
        var quotas = mock(AppAgentQuotaMapper.class);
        var service = new AgentAuthorizationService(agents, mock(AppAgentPermissionMapper.class),
                quotas, mock(ApplicationMapper.class));
        var agent = new AppAgent();
        agent.setEnabled(true);
        agent.setUserId(9L);
        agent.setCardBalance(new BigDecimal("10.00"));
        var quota = new AppAgentQuota();
        quota.setUnitPrice(new BigDecimal("2.50"));
        when(agents.selectOne(any())).thenReturn(agent);
        when(quotas.selectOne(any())).thenReturn(quota);
        when(quotas.update(isNull(), any())).thenReturn(1);
        when(agents.updateById(agent)).thenReturn(1);
        when(agents.recordCost(1L, 9L, "ISSUE", "DAY", 3L, quota.getUnitPrice(),
                new BigDecimal("-7.50"), new BigDecimal("2.50"))).thenReturn(1);
        service.consumeQuotaOrThrow(1L, "DAY", 3);
        assertEquals(new BigDecimal("2.50"), agent.getCardBalance());
        assertThrows(IllegalStateException.class, () -> service.consumeQuotaOrThrow(1L, "DAY", 2));
        verify(agents, times(1)).updateById(agent);
        verify(agents, times(1)).recordCost(any(), any(), any(), any(), any(), any(), any(), any());
    }
}
