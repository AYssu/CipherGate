package com.ayssu.ciphergate.service.impl;

import com.ayssu.ciphergate.dto.AppAgentDTO;
import com.ayssu.ciphergate.entity.*;
import com.ayssu.ciphergate.mapper.*;
import com.ayssu.ciphergate.util.SecurityUtils;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AppAgentQuotaPreservationTest {
    private static final long APP = 10L, AGENT = 20L, OWNER = 30L;
    private final AppAgentMapper agents = mock(AppAgentMapper.class);
    private final AppAgentPermissionMapper permissions = mock(AppAgentPermissionMapper.class);
    private final AppAgentQuotaMapper quotas = mock(AppAgentQuotaMapper.class);
    private final ApplicationMapper applications = mock(ApplicationMapper.class);
    private final AppAgentServiceImpl service = new AppAgentServiceImpl(agents, permissions, quotas, mock(com.ayssu.ciphergate.mapper.LicenseKeyMapper.class),
            applications, mock(UserMapper.class), mock(SecurityUtils.class), mock(com.ayssu.ciphergate.service.DeveloperEmailIdentityService.class));
    private AppAgent agent;
    private AppAgentQuota day;

    @BeforeAll static void metadata() {
        for (Class<?> type : List.of(AppAgent.class, AppAgentQuota.class, AppAgentPermission.class)) {
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "agent-quota"), type);
        }
    }

    @BeforeEach void fixture() {
        var app = new Application(); app.setId(APP); app.setOwnerId(OWNER);
        when(applications.selectById(APP)).thenReturn(app);
        agent = new AppAgent(); agent.setId(AGENT); agent.setAppId(APP); agent.setDeleted(0);
        when(agents.selectOne(any())).thenReturn(agent);
        when(agents.selectById(AGENT)).thenReturn(agent);
        when(permissions.selectList(any())).thenReturn(List.of());
        day = quota(1L, "DAY", 100L, 50L);
        when(quotas.selectList(any())).thenReturn(List.of(day));
        when(quotas.update(isNull(), any())).thenReturn(1);
        when(quotas.insert(any(AppAgentQuota.class))).thenReturn(1);
        when(agents.insert(any(AppAgent.class))).thenAnswer(call -> { ((AppAgent) call.getArgument(0)).setId(AGENT);return 1; });
        when(agents.updateById(any(AppAgent.class))).thenReturn(1);
        when(permissions.insert(any(AppAgentPermission.class))).thenReturn(1);
    }

    @Test void editsPreserveConsumedQuotaAndLockBeforeReadingItsCurrentValue() {
        service.updateQuotas(APP, AGENT, Map.of("day", 120L), OWNER);
        var inOrder = inOrder(agents, quotas);
        inOrder.verify(agents).selectOne(argThat(wrapper -> wrapper.getSqlSegment().endsWith("FOR UPDATE")));
        inOrder.verify(quotas).selectList(argThat(wrapper -> wrapper.getSqlSegment().endsWith("FOR UPDATE")));
        inOrder.verify(quotas).update(isNull(), argThat(wrapper -> {
            var update = (LambdaUpdateWrapper<AppAgentQuota>) wrapper;
            assertFalse(update.getSqlSet().contains("quota_used"));
            assertTrue(update.getSqlSet().contains("quota_total"));
            return update.getParamNameValuePairs().containsValue(120L);
        }));
        assertEquals(50L, day.getQuotaUsed());
        verify(quotas, never()).delete(any());
        verify(quotas, never()).insert(any(AppAgentQuota.class));
    }

    @Test void removingThenAddingATypeKeepsItsConsumptionHistory() {
        service.updateQuotas(APP, AGENT, Map.of(), OWNER);
        var first = captureUpdate();
        assertTrue(first.getParamNameValuePairs().containsValue(50L), "Removing must leave total equal to used");
        assertFalse(first.getSqlSet().contains("quota_used"));
        day.setQuotaTotal(50L);
        clearInvocations(quotas);
        service.updateQuotas(APP, AGENT, Map.of("DAY", 100L), OWNER);
        var second = captureUpdate();
        assertTrue(second.getParamNameValuePairs().containsValue(100L));
        assertFalse(second.getSqlSet().contains("quota_used"));
        assertEquals(50L, day.getQuotaUsed());
        verify(quotas, never()).delete(any());
        verify(quotas, never()).insert(any(AppAgentQuota.class));
    }

    @Test void reducingBelowConsumedRejectsTheEntireReplacementBeforeWritingAnyType() {
        var week = quota(2L, "WEEK", 10L, 8L);
        when(quotas.selectList(any())).thenReturn(List.of(day, week));
        assertThrows(IllegalArgumentException.class,
                () -> service.updateQuotas(APP, AGENT, Map.of("DAY", 200L, "WEEK", 7L), OWNER));
        verify(quotas, never()).update(isNull(), any());
        verify(quotas, never()).insert(any(AppAgentQuota.class));
        verify(quotas, never()).delete(any());
    }

    @Test void newTypeStartsAtZeroAndExistingTypeIsNeverReinserted() {
        service.updateQuotas(APP, AGENT, Map.of("DAY", 100L, " week ", 12L), OWNER);
        var inserted = ArgumentCaptor.forClass(AppAgentQuota.class);
        verify(quotas).insert(inserted.capture());
        assertEquals("WEEK", inserted.getValue().getKeyType());
        assertEquals(12L, inserted.getValue().getQuotaTotal());
        assertEquals(0L, inserted.getValue().getQuotaUsed());
        assertEquals(AGENT, inserted.getValue().getAgentId());
    }

    @Test void negativeNullBlankInvalidDuplicateAndFractionalInputCannotSilentlyChangeQuota() {
        var invalid = new ArrayList<Map<String, Long>>();
        invalid.add(null); invalid.add(Map.of("DAY", -1L)); invalid.add(Map.of(" ", 1L));
        invalid.add(Map.of("NOT A TYPE", 1L)); invalid.add(Map.of("A".repeat(21), 1L));
        invalid.add(Map.of("day", 1L, " DAY ", 2L));
        var nullValue = new HashMap<String, Long>(); nullValue.put("DAY", null); invalid.add(nullValue);
        @SuppressWarnings({"rawtypes", "unchecked"})
        Map<String, Long> fractional = (Map) Map.of("DAY", new BigDecimal("1.9"));
        invalid.add(fractional);
        for (Map<String, Long> request : invalid) {
            assertThrows(IllegalArgumentException.class, () -> service.updateQuotas(APP, AGENT, request, OWNER));
        }
        verifyNoInteractions(quotas);
    }

    @Test void basicDetailsAndSuppliedChildrenUseTheSameUpdateCall() {
        var request = new AppAgentDTO(); request.setRemark("new note");
        request.setPermissions(List.of("LICENSE_LIST")); request.setQuotas(Map.of("DAY", 100L));
        service.update(APP, AGENT, request, OWNER);
        assertEquals("new note", agent.getRemark());
        verify(agents).updateById(agent);
        verify(permissions).delete(any());
        verify(permissions).insert(any(AppAgentPermission.class));
        verify(quotas).update(isNull(), any());
    }

    @Test void omittedChildrenPreserveThemAndChildFailureIsNotSwallowed() {
        service.update(APP, AGENT, new AppAgentDTO(), OWNER);
        verify(permissions, never()).delete(any());
        verify(quotas, never()).update(isNull(), any());
        var invalid = new AppAgentDTO(); invalid.setEnabled(false); invalid.setQuotas(Map.of("DAY", 1L));
        assertThrows(IllegalArgumentException.class, () -> service.update(APP, AGENT, invalid, OWNER));
        // Actual database rollback is supplied by update's @Transactional boundary, not these mapper mocks.
    }

    @Test void concurrentMissingRowCannotReportSuccessfulSave() {
        when(quotas.update(isNull(), any())).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> service.updateQuotas(APP, AGENT, Map.of("DAY", 100L), OWNER));
    }

    @Test void failedAgentInsertStopsBeforeSavingAnyChildren() {
        when(agents.insert(any(AppAgent.class))).thenReturn(0);
        var request = new AppAgentDTO();request.setPermissions(List.of("LICENSE_LIST"));request.setQuotas(Map.of("DAY", 100L));
        assertThrows(IllegalStateException.class, () -> service.create(APP, request, OWNER));
        verifyNoInteractions(permissions, quotas);
    }

    @Test void failedAgentUpdateStopsBeforeReplacingAnyChildren() {
        when(agents.updateById(any(AppAgent.class))).thenReturn(0);
        var request = new AppAgentDTO();request.setRemark("new note");request.setPermissions(List.of("LICENSE_LIST"));request.setQuotas(Map.of("DAY", 100L));
        assertThrows(IllegalStateException.class, () -> service.update(APP, AGENT, request, OWNER));
        verifyNoInteractions(permissions, quotas);
    }

    @Test void failedPermissionInsertEscapesForAtomicParentAndChildrenRollback() {
        when(permissions.insert(any(AppAgentPermission.class))).thenReturn(0);
        var request = new AppAgentDTO();request.setPermissions(List.of("LICENSE_LIST"));request.setQuotas(Map.of("DAY", 100L));
        assertThrows(IllegalStateException.class, () -> service.update(APP, AGENT, request, OWNER));
        verify(agents).updateById(any(AppAgent.class));verify(permissions).delete(any());verifyNoInteractions(quotas);
        assertThrows(IllegalStateException.class, () -> service.updatePermissions(APP, AGENT, List.of("LICENSE_LIST"), OWNER));
    }

    @Test void failedNewQuotaInsertEscapesInsteadOfReturningSuccessfulReplacement() {
        when(quotas.insert(any(AppAgentQuota.class))).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> service.updateQuotas(APP, AGENT, Map.of("DAY", 100L, "WEEK", 10L), OWNER));
        verify(quotas).insert(any(AppAgentQuota.class));
    }

    @Test void legitimateEmptyPermissionReplacementDoesNotRequireDeletingAnExistingRow() {
        when(permissions.delete(any())).thenReturn(0);
        assertDoesNotThrow(() -> service.updatePermissions(APP, AGENT, List.of(), OWNER));
        verify(permissions, never()).insert(any(AppAgentPermission.class));
    }

    private static AppAgentQuota quota(long id, String keyType, long total, long used) {
        var row = new AppAgentQuota(); row.setId(id); row.setAgentId(AGENT); row.setKeyType(keyType);
        row.setQuotaTotal(total); row.setQuotaUsed(used); return row;
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private LambdaUpdateWrapper<AppAgentQuota> captureUpdate() {
        var capture = ArgumentCaptor.forClass(LambdaUpdateWrapper.class);
        verify(quotas).update(isNull(), capture.capture());
        return capture.getValue();
    }

    @Test void cannotDeleteAgentFromAnotherApplication() {
        when(agents.selectOne(any())).thenReturn(null);
        assertThrows(RuntimeException.class, () -> service.delete(APP, AGENT, OWNER));
        verify(agents, never()).deleteById(AGENT);
    }

    @Test void ownerCanDeleteAgent() {
        when(agents.deleteById(AGENT)).thenReturn(1);
        service.delete(APP, AGENT, OWNER);
        verify(agents).deleteById(AGENT);
    }
}
