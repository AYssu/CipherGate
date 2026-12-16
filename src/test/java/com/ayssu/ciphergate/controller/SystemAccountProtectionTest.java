package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.entity.Role;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.service.RoleService;
import com.ayssu.ciphergate.service.UserService;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;
import org.springframework.transaction.support.AbstractPlatformTransactionManager;
import org.springframework.transaction.support.DefaultTransactionStatus;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.*;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SystemAccountProtectionTest {
    UserService users;
    RoleService roles;
    UserController controller;
    RoleController roleController;

    @BeforeEach void setup() {
        users = mock(UserService.class); roles = mock(RoleService.class);
        controller = new UserController(users, roles);
        roleController = new RoleController();
        ReflectionTestUtils.setField(roleController, "userService", users);
        ReflectionTestUtils.setField(roleController, "roleService", roles);
        when(users.getById(7L)).thenReturn(user(7));
        when(roles.getById(1L)).thenReturn(role(1, "SUPER_ADMIN", 1));
        when(roles.getById(2L)).thenReturn(role(2, "USER", 1));
        when(users.updateById(any(User.class))).thenReturn(true);
        when(roles.assignRolesToUser(anyLong(), anyList())).thenReturn(true);
    }
    @AfterEach void cleanup() { SecurityContextHolder.clearContext(); }

    @Test void superAdminCannotBeDisabledByEitherUserEndpointOrDeleted() {
        when(users.hasRole(7L, "SUPER_ADMIN")).thenReturn(true);
        assertFalse(controller.updateUser(7L, Map.of("status", 0)).getSuccess());
        assertFalse(controller.updateUserStatus(7L, 0).getSuccess());
        assertFalse(controller.deleteUser(7L).getSuccess());
        verify(users, never()).updateById(any(User.class));
        verify(users, never()).removeById(anyLong());
    }

    @Test void bothRoleAssignmentEntrypointsPreserveSuperAdmin() {
        when(users.hasRole(7L, "SUPER_ADMIN")).thenReturn(true);
        assertFalse(controller.updateUser(7L, Map.of("status", 1, "roleIds", List.of(2))).getSuccess());
        assertFalse(roleController.assignRoles(7L, List.of(2L)).getSuccess());
        verify(roles, never()).assignRolesToUser(anyLong(), anyList());
        verify(users, never()).updateById(any(User.class));
    }

    @Test void unchangedSuperAdminRolesRemainEditableAndDuplicatesAreRemoved() {
        when(users.hasRole(7L, "SUPER_ADMIN")).thenReturn(true);
        assertTrue(controller.updateUser(7L, Map.of("status", 1, "roleIds", List.of(1, 2, 2))).getSuccess());
        verify(roles).assignRolesToUser(7L, List.of(1L, 2L));
        verify(roles, never()).clearUserRoles(anyLong());
    }

    @Test void normalUserCanBeUpdatedFromBothEntrypointsAndLargeRoleIdsRemainExact() {
        long large = 4_294_967_300L;
        when(roles.getById(large)).thenReturn(role(large, "CUSTOM", 1));
        assertTrue(controller.updateUser(7L, Map.of("status", 0, "roleIds", List.of(2, BigInteger.valueOf(large)))).getSuccess());
        assertTrue(roleController.assignRoles(7L, List.of(2L, 2L)).getSuccess());
        verify(roles).assignRolesToUser(7L, List.of(2L, large));
        verify(roles).assignRolesToUser(7L, List.of(2L));
        verify(roles, never()).clearUserRoles(anyLong());
        var changes = org.mockito.ArgumentCaptor.forClass(User.class);
        verify(users).updateById(changes.capture());
        assertEquals(7L, changes.getValue().getId()); assertEquals(0, changes.getValue().getStatus());
        assertNull(changes.getValue().getPassword()); assertNull(changes.getValue().getEmail());
    }

    @Test void grantingSuperAdminRequiresAnExistingSuperAdminActorForBothEntrypoints() {
        assertFalse(controller.updateUser(7L, Map.of("roleIds", List.of(1))).getSuccess());
        assertFalse(roleController.assignRoles(7L, List.of(1L)).getSuccess());
        authenticate(9); when(users.hasRole(9L, "SUPER_ADMIN")).thenReturn(true);
        assertTrue(controller.updateUser(7L, Map.of("roleIds", List.of(1))).getSuccess());
        assertTrue(roleController.assignRoles(7L, List.of(1L)).getSuccess());
        verify(roles, times(2)).assignRolesToUser(7L, List.of(1L));
    }

    static Stream<Arguments> invalidRoleIds() {
        return Stream.of(null, List.of(), List.of(0), List.of(-1), List.of("2"),
                List.of(new BigDecimal("1.5")), List.of(new BigInteger("9223372036854775808")),
                Arrays.asList((Object) null), "2").map(Arguments::of);
    }
    @ParameterizedTest @MethodSource("invalidRoleIds")
    void invalidRolesRejectBeforeStatusWrite(Object supplied) {
        var payload = new HashMap<String, Object>(); payload.put("status", 0); payload.put("roleIds", supplied);
        assertFalse(controller.updateUser(7L, payload).getSuccess());
        verify(users, never()).updateById(any(User.class));
        verify(roles, never()).assignRolesToUser(anyLong(), anyList());
    }
    @ParameterizedTest @NullSource @ValueSource(ints = {-1, 2, 99})
    void invalidUserStatusRejectedByBothEndpoints(Integer status) {
        var payload = new HashMap<String, Object>(); payload.put("status", status);
        assertFalse(controller.updateUser(7L, payload).getSuccess());
        assertFalse(controller.updateUserStatus(7L, status).getSuccess());
        verify(users, never()).updateById(any(User.class));
    }
    @Test void missingOrDisabledRolesAndMissingTargetCannotBeAssigned() {
        when(roles.getById(3L)).thenReturn(role(3, "DISABLED", 0));
        for (long id : List.of(3L, 99L)) {
            assertFalse(controller.updateUser(7L, Map.of("roleIds", List.of(id))).getSuccess());
            assertFalse(roleController.assignRoles(7L, List.of(id)).getSuccess());
        }
        assertFalse(roleController.assignRoles(99L, List.of(2L)).getSuccess());
        verify(roles, never()).assignRolesToUser(anyLong(), anyList());
    }

    @Test void builtinRoleCannotBeDeletedDisabledRenamedOrCreatedViaNormalRole() {
        assertFalse(roleController.deleteRole(1L).getSuccess());
        assertFalse(roleController.updateRole(1L, role(1, "ADMIN", 1)).getSuccess());
        assertFalse(roleController.updateRole(1L, role(1, "SUPER_ADMIN", 0)).getSuccess());
        assertFalse(roleController.updateRole(2L, role(2, "SUPER_ADMIN", 1)).getSuccess());
        assertFalse(roleController.createRole(role(100, "SUPER_ADMIN", 1)).getSuccess());
        verify(roles, never()).removeById(anyLong()); verify(roles, never()).updateById(any(Role.class)); verify(roles, never()).save(any(Role.class));
    }
    @Test void safeBuiltinDisplayEditsAndNormalRoleCrudRemainAvailable() {
        Role patch = new Role(); patch.setRoleName("系统维护员"); patch.setDescription("展示说明");
        when(roles.updateById(any(Role.class))).thenReturn(true);
        when(roles.removeById(2L)).thenReturn(true); when(roles.save(any(Role.class))).thenReturn(true);
        assertTrue(roleController.updateRole(1L, patch).getSuccess());
        assertTrue(roleController.updateRole(2L, role(2, "CUSTOM", 0)).getSuccess());
        assertTrue(roleController.deleteRole(2L).getSuccess());
        assertTrue(roleController.createRole(role(100, "CUSTOM_NEW", 1)).getSuccess());
    }
    @Test void builtinExistingMenusAndApiGrantsCannotBeRemovedButCanBeExtended() {
        when(roles.getRoleMenuIds(1L)).thenReturn(List.of(10L, 11L));
        when(roles.getRolePermissionIds(1L)).thenReturn(List.of(20L));
        when(roles.assignMenusToRole(anyLong(), anyList())).thenReturn(true);
        when(roles.assignPermissionsToRole(anyLong(), anyList())).thenReturn(true);
        assertFalse(roleController.assignMenusToRole(1L, List.of(10L)).getSuccess());
        assertFalse(roleController.assignPermissionsToRole(1L, List.of()).getSuccess());
        assertTrue(roleController.assignMenusToRole(1L, List.of(10L, 11L, 12L, 12L)).getSuccess());
        assertTrue(roleController.assignPermissionsToRole(1L, List.of(20L, 21L)).getSuccess());
        assertTrue(roleController.assignMenusToRole(2L, List.of()).getSuccess());
        assertTrue(roleController.assignPermissionsToRole(2L, List.of()).getSuccess());
        verify(roles).assignMenusToRole(1L, List.of(10L, 11L, 12L));
        verify(roles).assignPermissionsToRole(1L, List.of(20L, 21L));
    }

    @Test void actualSpringTransactionAdviceRollsBackStatusAndRemovedRolesOnAssignmentException() {
        var resource = new SnapshotTransactions();
        UserController proxy = transactional(controller, resource);
        when(users.updateById(any(User.class))).thenAnswer(invocation -> { resource.status = ((User) invocation.getArgument(0)).getStatus(); return true; });
        when(roles.assignRolesToUser(eq(7L), anyList())).thenAnswer(invocation -> { resource.assigned.clear(); throw new IllegalStateException("injected insert failure"); });
        assertThrows(IllegalStateException.class, () -> proxy.updateUser(7L, Map.of("status", 0, "roleIds", List.of(2))));
        assertEquals(1, resource.status); assertEquals(List.of(8L), resource.assigned);
        assertEquals(1, resource.rollbacks); assertEquals(0, resource.commits);
        verify(roles, never()).clearUserRoles(anyLong());
    }
    @Test void failedWriteResultAlsoRollsBackAndSuccessfulTransactionCommitsBothFields() {
        var resource = new SnapshotTransactions(); UserController proxy = transactional(controller, resource);
        when(users.updateById(any(User.class))).thenAnswer(invocation -> { resource.status = ((User) invocation.getArgument(0)).getStatus(); return true; });
        when(roles.assignRolesToUser(eq(7L), anyList())).thenAnswer(invocation -> { resource.assigned.clear(); return false; });
        assertThrows(IllegalStateException.class, () -> proxy.updateUser(7L, Map.of("status", 0, "roleIds", List.of(2))));
        assertEquals(1, resource.status); assertEquals(List.of(8L), resource.assigned);
        when(roles.assignRolesToUser(eq(7L), anyList())).thenAnswer(invocation -> { resource.assigned = new ArrayList<>(invocation.getArgument(1)); return true; });
        assertTrue(proxy.updateUser(7L, Map.of("status", 0, "roleIds", List.of(2))).getSuccess());
        assertEquals(0, resource.status); assertEquals(List.of(2L), resource.assigned);
        assertEquals(1, resource.rollbacks); assertEquals(1, resource.commits);
    }

    private static User user(long id) { User user = new User(); user.setId(id); user.setStatus(1); return user; }
    private static Role role(long id, String code, int status) { Role role = new Role(); role.setId(id); role.setRoleCode(code); role.setStatus(status); return role; }
    private static void authenticate(long id) { SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user(id), null, List.of())); }
    private static UserController transactional(UserController target, SnapshotTransactions transactions) {
        var advice = new TransactionInterceptor(); advice.setTransactionManager(transactions); advice.setTransactionAttributeSource(new AnnotationTransactionAttributeSource());
        var factory = new ProxyFactory(target); factory.setProxyTargetClass(true); factory.addAdvice(advice); return (UserController) factory.getProxy();
    }
    /** Tests real Spring transaction interception with a deterministic resource, not database/FK/concurrency behavior. */
    private static class SnapshotTransactions extends AbstractPlatformTransactionManager {
        int status = 1, beforeStatus, rollbacks, commits;
        List<Long> assigned = new ArrayList<>(List.of(8L)), beforeRoles;
        @Override protected Object doGetTransaction() { return new Object(); }
        @Override protected void doBegin(Object transaction, TransactionDefinition definition) { beforeStatus = status; beforeRoles = new ArrayList<>(assigned); }
        @Override protected void doCommit(DefaultTransactionStatus transaction) { commits++; }
        @Override protected void doRollback(DefaultTransactionStatus transaction) { status = beforeStatus; assigned = new ArrayList<>(beforeRoles); rollbacks++; }
    }
}
