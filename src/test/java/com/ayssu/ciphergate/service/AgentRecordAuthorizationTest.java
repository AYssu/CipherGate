package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.agent.*;
import com.ayssu.ciphergate.dto.*;
import com.ayssu.ciphergate.entity.*;
import com.ayssu.ciphergate.mapper.*;
import com.ayssu.ciphergate.service.impl.AppUserServiceImpl;
import com.ayssu.ciphergate.service.impl.LicenseKeyServiceImpl;
import com.ayssu.ciphergate.thirdparty.ws.service.AppUserWsPresenceRegistry;
import com.ayssu.ciphergate.thirdparty.ws.service.AppUserWsSessionKickService;
import com.ayssu.ciphergate.util.SecurityUtils;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AgentRecordAuthorizationTest {
    private static final long APP = 10L, OPERATOR = 20L, AGENT = 30L;
    private final LicenseKeyMapper keys = mock(LicenseKeyMapper.class);
    private final AppUserMapper users = mock(AppUserMapper.class);
    private final AppAgentMapper agents = mock(AppAgentMapper.class);
    private final ApplicationMapper apps = mock(ApplicationMapper.class);
    private final UserMapper developers = mock(UserMapper.class);
    private final SecurityUtils security = mock(SecurityUtils.class);
    private final AgentAuthorizationService authorization = mock(AgentAuthorizationService.class);
    private final LicenseKeyServiceImpl licenses = new LicenseKeyServiceImpl(keys, mock(LicenseBatchMapper.class), apps,
            agents, developers, security, authorization, mock(GeoIpService.class), mock(UserMembershipService.class));
    private final AppUserServiceImpl accounts = new AppUserServiceImpl(users, mock(AppUserAdminNotificationService.class),
            mock(AppUserPresenceService.class), mock(AppUserBindingMapper.class), mock(AppUserTrialMapper.class), apps,
            agents, developers, security, authorization, mock(SystemMessageService.class), mock(GeoIpService.class),
            mock(AppUserWsPresenceRegistry.class), mock(AppUserWsSessionKickService.class), mock(UserMembershipService.class));
    private AppAgent agent;

    @BeforeEach void setup() {
        com.baomidou.mybatisplus.core.metadata.TableInfoHelper.initTableInfo(new org.apache.ibatis.builder.MapperBuilderAssistant(
                new com.baomidou.mybatisplus.core.MybatisConfiguration(), "agent-record-lock"), LicenseKey.class);
        when(keys.updateById(any(LicenseKey.class))).thenReturn(1);
        when(keys.selectOne(any())).thenAnswer(invocation -> {
            com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<LicenseKey> query = invocation.getArgument(0);
            assertTrue(query.getSqlSegment().endsWith("FOR UPDATE"));
            return keys.selectById((Long) query.getParamNameValuePairs().get("MPGENVAL1"));
        });
        agent = new AppAgent(); agent.setId(AGENT); agent.setAppId(APP); agent.setScopeMode("OWN_ONLY");
        when(authorization.findEnabledAgentForUser(APP, OPERATOR)).thenReturn(agent);
        when(authorization.getAgentPermissions(AGENT)).thenReturn(Set.of(AgentPermissionCodes.LICENSE_LIST,
                AgentPermissionCodes.LICENSE_UPDATE, AgentPermissionCodes.LICENSE_DELETE, AgentPermissionCodes.APP_USER_DELETE));
    }

    @Test void ownOnlyAgentCannotReadModifyDeleteOrUnbindAnotherAgentsOrUnassignedCard() {
        for (Long creator : new Long[]{AGENT + 1, null}) {
            var key = card(1L, creator); when(keys.selectById(1L)).thenReturn(key);
            assertThrows(RuntimeException.class, () -> licenses.getLicenseKeyById(1L, OPERATOR));
            assertThrows(RuntimeException.class, () -> licenses.updateLicenseKey(1L, new LicenseKeyDTO(), OPERATOR));
            assertThrows(RuntimeException.class, () -> licenses.updateStatus(1L, 4, OPERATOR));
            assertThrows(RuntimeException.class, () -> licenses.deleteLicenseKey(1L, OPERATOR));
            assertThrows(RuntimeException.class, () -> licenses.unbindDevice(1L, OPERATOR));
            assertThrows(RuntimeException.class, () -> licenses.unbindIp(1L, OPERATOR));
        }
        verify(keys, never()).updateById(any(LicenseKey.class));
        verify(keys, never()).deleteById(anyLong());
        verify(keys, never()).update(isNull(), any());
    }

    @Test void ownRecordsRemainUsableAndAdministratorOrApplicationOwnerRetainAccess() {
        var own = card(1L, AGENT); when(keys.selectById(1L)).thenReturn(own);
        assertSame(own, licenses.getLicenseKeyById(1L, OPERATOR));
        licenses.updateStatus(1L, 4, OPERATOR);
        licenses.deleteLicenseKey(1L, OPERATOR);
        verify(keys).updateById(own); verify(keys).deleteById(1L);

        var other = card(2L, AGENT + 1); when(keys.selectById(2L)).thenReturn(other);
        when(security.isAdmin(OPERATOR)).thenReturn(true);
        assertSame(other, licenses.getLicenseKeyById(2L, OPERATOR));
        when(security.isAdmin(OPERATOR)).thenReturn(false);
        when(authorization.isOwner(APP, OPERATOR)).thenReturn(true);
        licenses.deleteLicenseKey(2L, OPERATOR);
        verify(keys).deleteById(2L);
    }

    @Test void allScopeAllowsOtherRecordsButViewAllAloneDoesNotGrantWrites() {
        var other = card(1L, AGENT + 1); when(keys.selectById(1L)).thenReturn(other);
        when(authorization.isScopeAllInApp(agent)).thenReturn(true);
        assertSame(other, licenses.getLicenseKeyById(1L, OPERATOR));
        licenses.updateStatus(1L, 4, OPERATOR);
        when(authorization.isScopeAllInApp(agent)).thenReturn(false);
        when(authorization.getAgentPermissions(AGENT)).thenReturn(Set.of(AgentPermissionCodes.LICENSE_VIEW_ALL));
        assertSame(other, licenses.getLicenseKeyById(1L, OPERATOR));
        assertThrows(RuntimeException.class, () -> licenses.updateStatus(1L, 1, OPERATOR));
        assertThrows(RuntimeException.class, () -> licenses.deleteLicenseKey(1L, OPERATOR));
        when(authorization.getAgentPermissions(AGENT)).thenReturn(Set.of(
                AgentPermissionCodes.LICENSE_VIEW_ALL, AgentPermissionCodes.LICENSE_UPDATE));
        licenses.updateStatus(1L, 1, OPERATOR);
        verify(keys, times(2)).updateById(other);
    }

    @Test void mixedBatchChangesOnlyOwnCardAndNeverRevealsUnauthorizedCardCodes() {
        var own = card(1L, AGENT); var other = card(2L, AGENT + 1); var unassigned = card(3L, null);
        when(keys.selectById(1L)).thenReturn(own); when(keys.selectById(2L)).thenReturn(other);
        when(keys.selectById(3L)).thenReturn(unassigned);
        var request = new LicenseBatchStatusDTO(); request.setIds(List.of(1L, 2L, 3L)); request.setStatus(4);
        var result = licenses.batchUpdateStatus(request, OPERATOR);
        assertEquals(1, result.getSuccessCount()); assertEquals(2, result.getFailCount());
        result.getFailures().forEach(failure -> assertNull(failure.getKeyCode()));
        verify(keys).updateById(own); verify(keys, never()).updateById(other); verify(keys, never()).updateById(unassigned);
        assertEquals(2, other.getStatus()); assertEquals(2, unassigned.getStatus());
        var deletes = new LicenseBatchDeleteDTO(); deletes.setIds(List.of(2L, 3L));
        var deleted = licenses.batchDelete(deletes, OPERATOR);
        assertEquals(0, deleted.getSuccessCount()); assertEquals(2, deleted.getFailCount());
        deleted.getFailures().forEach(failure -> assertNull(failure.getKeyCode()));
        verify(keys, never()).deleteById(anyLong());
    }

    @Test void batchAddAndSubtractCheckActionAndRecordScopeBeforeChangingExpiry() {
        var own = card(1L, AGENT); var other = card(2L, AGENT + 1); var unassigned = card(3L, null);
        var original = own.getExpiresAt();
        when(keys.selectById(1L)).thenReturn(own); when(keys.selectById(2L)).thenReturn(other);
        when(keys.selectById(3L)).thenReturn(unassigned);
        var request = new LicenseBatchAddTimeDTO(); request.setIds(List.of(1L, 2L, 3L));
        request.setDurationValue(1); request.setDurationUnit("DAY");
        var added = licenses.batchAddExpiryTime(request, OPERATOR);
        assertEquals(1, added.getSuccessCount()); assertEquals(2, added.getFailCount());
        added.getFailures().forEach(failure -> assertNull(failure.getKeyCode()));
        assertEquals(original.plusDays(1), own.getExpiresAt()); assertEquals(original, other.getExpiresAt());
        var subtracted = licenses.batchSubtractExpiryTime(request, OPERATOR);
        assertEquals(1, subtracted.getSuccessCount()); assertEquals(2, subtracted.getFailCount());
        subtracted.getFailures().forEach(failure -> assertNull(failure.getKeyCode()));
        assertEquals(original, own.getExpiresAt());
        when(authorization.getAgentPermissions(AGENT)).thenReturn(Set.of(AgentPermissionCodes.LICENSE_VIEW_ALL));
        clearInvocations(keys);
        assertEquals(0, licenses.batchAddExpiryTime(request, OPERATOR).getSuccessCount());
        assertEquals(0, licenses.batchSubtractExpiryTime(request, OPERATOR).getSuccessCount());
        verify(keys, never()).updateById(any(LicenseKey.class));
    }

    @Test void applicationUserSingleAndBatchDeletionCannotCrossAgentOwnershipOrLeakUsername() {
        for (Long creator : new Long[]{AGENT + 1, null}) {
            var account = new AppUser(); account.setId(1L); account.setAppId(APP); account.setAgentId(creator);
            account.setUsername("private-other-user"); when(users.selectById(1L)).thenReturn(account);
            assertThrows(RuntimeException.class, () -> accounts.deleteAppUser(1L, OPERATOR));
            var request = new AppUserBatchIdsDTO(); request.setIds(List.of(1L));
            var result = accounts.batchDelete(request, OPERATOR);
            assertEquals(0, result.getSuccessCount()); assertEquals(1, result.getFailCount());
            assertNull(result.getFailures().get(0).getUsername());
        }
        verify(users, never()).deleteById(anyLong());
    }

    @Test void failedExpiryWriteIsPropagatedForTransactionRollbackAndNeverReportedAsSuccess() {
        when(keys.selectById(1L)).thenReturn(card(1L, AGENT));when(keys.updateById(any(LicenseKey.class))).thenReturn(0);
        var request = new LicenseBatchAddTimeDTO();request.setIds(List.of(1L));request.setDurationValue(1);request.setDurationUnit("DAY");
        assertThrows(IllegalStateException.class, () -> licenses.batchAddExpiryTime(request, OPERATOR));
        assertThrows(IllegalStateException.class, () -> licenses.batchSubtractExpiryTime(request, OPERATOR));
        assertThrows(IllegalStateException.class, () -> licenses.updateLicenseKey(1L, new LicenseKeyDTO(), OPERATOR));
    }

    @Test void overlappingExpiryBatchesLockDistinctRecordsInAscendingOrder() {
        var lockedIds = new java.util.ArrayList<Long>();
        doAnswer(invocation -> {
            com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<LicenseKey> query = invocation.getArgument(0);
            assertTrue(query.getSqlSegment().endsWith("FOR UPDATE"));
            Long id = (Long) query.getParamNameValuePairs().get("MPGENVAL1");lockedIds.add(id);return card(id, AGENT);
        }).when(keys).selectOne(any());
        var request = new LicenseBatchAddTimeDTO();request.setIds(List.of(3L, 1L, 3L, 2L));request.setDurationValue(1);request.setDurationUnit("DAY");
        assertEquals(3, licenses.batchAddExpiryTime(request, OPERATOR).getSuccessCount());
        assertEquals(List.of(1L, 2L, 3L), lockedIds);lockedIds.clear();
        assertEquals(3, licenses.batchSubtractExpiryTime(request, OPERATOR).getSuccessCount());
        assertEquals(List.of(1L, 2L, 3L), lockedIds);
    }

    @Test void creationReplayUsesCreatePermissionAndCurrentRecordScopeWithoutRequiringUpdate() {
        var application = new Application();application.setId(APP);when(apps.selectById(APP)).thenReturn(application);
        when(keys.selectById(1L)).thenReturn(card(1L, AGENT));when(keys.selectById(2L)).thenReturn(card(2L, AGENT + 1));
        when(authorization.getAgentPermissions(AGENT)).thenReturn(Set.of(AgentPermissionCodes.LICENSE_CREATE));
        assertDoesNotThrow(() -> licenses.assertOperationReplayPermission(APP, List.of(1L), OPERATOR, true));
        assertThrows(RuntimeException.class, () -> licenses.assertOperationReplayPermission(APP, List.of(2L), OPERATOR, true));
        assertThrows(RuntimeException.class, () -> licenses.assertOperationReplayPermission(APP, List.of(1L), OPERATOR, false));
        when(authorization.getAgentPermissions(AGENT)).thenReturn(Set.of(AgentPermissionCodes.LICENSE_UPDATE));
        assertThrows(RuntimeException.class, () -> licenses.assertOperationReplayPermission(APP, List.of(1L), OPERATOR, true));
        assertDoesNotThrow(() -> licenses.assertOperationReplayPermission(null, List.of(1L), OPERATOR, false));
    }

    @Test void revokedAgentDeletedApplicationAndMismatchedTargetCannotReplayCachedCardResults() {
        var application = new Application();application.setId(APP);when(apps.selectById(APP)).thenReturn(application);
        when(keys.selectById(1L)).thenReturn(card(1L, AGENT));
        when(authorization.getAgentPermissions(AGENT)).thenReturn(Set.of(AgentPermissionCodes.LICENSE_CREATE, AgentPermissionCodes.LICENSE_UPDATE));
        when(authorization.findEnabledAgentForUser(APP, OPERATOR)).thenReturn(null);
        assertThrows(RuntimeException.class, () -> licenses.assertOperationReplayPermission(APP, List.of(1L), OPERATOR, true));
        assertThrows(RuntimeException.class, () -> licenses.assertOperationReplayPermission(null, List.of(1L), OPERATOR, false));
        when(security.isAdmin(OPERATOR)).thenReturn(true);when(apps.selectById(APP)).thenReturn(null);
        assertThrows(RuntimeException.class, () -> licenses.assertOperationReplayPermission(APP, List.of(1L), OPERATOR, true));
        assertThrows(RuntimeException.class, () -> licenses.assertOperationReplayPermission(null, List.of(1L), OPERATOR, false));
        when(apps.selectById(APP)).thenReturn(application);
        assertThrows(RuntimeException.class, () -> licenses.assertOperationReplayPermission(APP + 1, List.of(1L), OPERATOR, false));
        assertThrows(RuntimeException.class, () -> licenses.assertOperationReplayPermission(APP, List.of(999L), OPERATOR, true));
    }

    private static LicenseKey card(Long id, Long creator) {
        var key = new LicenseKey(); key.setId(id); key.setAppId(APP); key.setAgentId(creator);
        key.setKeyCode("PRIVATECODE" + id); key.setStatus(2);
        key.setFirstUsedAt(LocalDateTime.of(2025, 1, 1, 0, 0));
        key.setExpiresAt(LocalDateTime.of(2035, 1, 1, 0, 0));
        return key;
    }
}
