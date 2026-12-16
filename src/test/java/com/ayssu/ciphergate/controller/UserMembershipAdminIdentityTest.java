package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.controller.UserMembershipAdminController.ExtraQuotaRequest;
import com.ayssu.ciphergate.entity.MembershipLevel;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.entity.UserMembership;
import com.ayssu.ciphergate.handler.GlobalExceptionHandler;
import com.ayssu.ciphergate.mapper.MembershipLevelMapper;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.ayssu.ciphergate.service.UserMembershipService;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class UserMembershipAdminIdentityTest {
    private UserMembershipService memberships;
    private MembershipLevelMapper levels;
    private UserMapper users;
    private UserMembershipAdminController controller;
    private MockMvc mvc;

    @BeforeEach
    void setup() {
        memberships = mock(UserMembershipService.class);
        levels = mock(MembershipLevelMapper.class);
        users = mock(UserMapper.class);
        controller = new UserMembershipAdminController(memberships, levels, users);
        mvc = MockMvcBuilders.standaloneSetup(controller).setControllerAdvice(new GlobalExceptionHandler()).build();
    }

    @Test
    @SuppressWarnings("unchecked")
    void listLoadsSafeIdentityInOneBatchAndMarksOrphanedRecords() {
        UserMembership first = membership(7L);
        UserMembership sameUser = membership(7L);
        UserMembership missingUser = membership(99L);
        when(memberships.list()).thenReturn(List.of(first, sameUser, missingUser));
        when(levels.selectList(null)).thenReturn(List.of(level(100)));
        User user = new User();
        user.setId(7L);
        user.setLogin("customer-login");
        user.setName("Customer Name");
        user.setEmail("customer@example.test");
        user.setStatus(0);
        user.setPassword("secret-password-hash");
        user.setAccessToken("secret-access-token");
        user.setGithubId("private-github-id");
        when(users.selectList(any(QueryWrapper.class))).thenReturn(List.of(user));

        List<Map<String, Object>> result = controller.listAll().getData();

        assertEquals(3, result.size());
        Map<String, Object> identity = result.get(0);
        assertEquals("customer-login", identity.get("userLogin"));
        assertEquals("Customer Name", identity.get("userName"));
        assertEquals("customer@example.test", identity.get("userEmail"));
        assertEquals(0, identity.get("userStatus"));
        assertEquals(true, identity.get("identityAvailable"));
        assertEquals(false, result.get(2).get("identityAvailable"));
        assertNull(result.get(2).get("userLogin"));
        assertFalse(result.toString().contains("secret"));
        assertFalse(result.toString().contains("private-github-id"));
        assertFalse(identity.containsKey("password"));
        assertFalse(identity.containsKey("accessToken"));
        ArgumentCaptor<QueryWrapper<User>> query = ArgumentCaptor.forClass(QueryWrapper.class);
        verify(users, times(1)).selectList(query.capture());
        assertEquals("id,login,name,email,status", query.getValue().getSqlSelect());
        assertTrue(query.getValue().getSqlSegment().contains("id IN"));
        assertEquals(2, query.getValue().getParamNameValuePairs().size());
        verifyNoMoreInteractions(users);
    }

    @Test
    void emptyListDoesNotIssueAnUnboundedIdentityQuery() {
        when(memberships.list()).thenReturn(List.of());
        when(levels.selectList(null)).thenReturn(List.of());
        assertTrue(controller.listAll().getData().isEmpty());
        verifyNoInteractions(users);
    }

    @Test
    @SuppressWarnings("unchecked")
    void unlimitedBaseQuotaRemainsUnlimitedWithPurchasedExtraQuota() {
        UserMembership membership = membership(7L);
        membership.setExtraAppQuota(10L);
        membership.setExtraLicenseQuota(20L);
        membership.setExtraUserRegisterQuota(30L);
        membership.setExtraTrafficQuota(40L);
        when(memberships.list()).thenReturn(List.of(membership));
        when(levels.selectList(null)).thenReturn(List.of(level(-1)));
        when(users.selectList(any(QueryWrapper.class))).thenReturn(List.of());
        Map<String, Object> item = controller.listAll().getData().get(0);
        for (String field : List.of("appTotal", "licenseTotal", "userRegisterTotal", "trafficTotal")) {
            assertEquals(-1L, item.get(field), field);
        }
        assertEquals(10L, item.get("extraAppQuota"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void finiteQuotaCannotOverflowIntoNegativeOrUnlimited() {
        UserMembership membership = membership(7L);
        membership.setExtraLicenseQuota(Long.MAX_VALUE);
        when(memberships.list()).thenReturn(List.of(membership));
        when(levels.selectList(null)).thenReturn(List.of(level(100)));
        when(users.selectList(any(QueryWrapper.class))).thenReturn(List.of());
        Map<String, Object> item = controller.listAll().getData().get(0);
        assertEquals(100L, item.get("appTotal"));
        assertEquals(Long.MAX_VALUE, item.get("licenseTotal"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void missingUserCannotChangeLevelQuotaExpiryOrBalance() {
        when(users.selectCount(any(QueryWrapper.class))).thenReturn(0L);
        assertEquals(404, controller.updateUserMembership(99L, Map.of("levelId", 1), new MockHttpSession()).getCode());
        assertEquals(404, controller.updateExtraQuota(99L, new ExtraQuotaRequest(BigDecimal.TEN, null, null, null)).getCode());
        assertEquals(404, controller.updateExpires(99L, Map.of("memberExpiresAt", "2030-01-01T00:00:00")).getCode());
        assertEquals(404, controller.grantBalance(99L, Map.of("amount", 100), new MockHttpSession()).getCode());
        verifyNoInteractions(memberships);
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "{\"extraAppQuota\":null}", "{\"extraAppQuota\":-1}",
            "{\"extraLicenseQuota\":0.5}", "{\"extraUserRegisterQuota\":9223372036854775808}",
            "{\"extraTrafficQuota\":\"invalid\"}", "{\"extraAppQuota\":5,\"extraLicenseQuota\":-1}"})
    void invalidExtraQuotaCannotWriteOrSilentlyTruncate(String body) throws Exception {
        mvc.perform(put("/api/membership/users/7/extra-quota").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value(400));
        verifyNoInteractions(memberships, users);
    }

    @Test
    @SuppressWarnings("unchecked")
    void validPartialQuotaIsAnAbsoluteSetAndDoesNotClearUnspecifiedFields() throws Exception {
        when(users.selectCount(any(QueryWrapper.class))).thenReturn(1L);
        UserMembership membership = membership(7L);
        membership.setExtraAppQuota(30L);
        membership.setExtraLicenseQuota(40L);
        when(memberships.getByUserIdForUpdate(7L)).thenReturn(membership);
        when(memberships.updateById(any(UserMembership.class))).thenReturn(true);
        mvc.perform(put("/api/membership/users/7/extra-quota").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"extraAppQuota\":0,\"extraTrafficQuota\":9223372036854775807}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.code").value(200));
        ArgumentCaptor<UserMembership> saved = ArgumentCaptor.forClass(UserMembership.class);
        verify(memberships).updateById(saved.capture());
        assertEquals(0L, saved.getValue().getExtraAppQuota());
        assertEquals(40L, saved.getValue().getExtraLicenseQuota());
        assertEquals(Long.MAX_VALUE, saved.getValue().getExtraTrafficQuota());
    }

    @Test
    @SuppressWarnings("unchecked")
    void failedQuotaUpdateNeverReportsSuccess() {
        when(users.selectCount(any(QueryWrapper.class))).thenReturn(1L);
        when(memberships.getByUserIdForUpdate(7L)).thenReturn(membership(7L));
        when(memberships.updateById(any(UserMembership.class))).thenReturn(false);
        var result = controller.updateExtraQuota(7L, new ExtraQuotaRequest(BigDecimal.TEN, null, null, null));
        assertFalse(result.getSuccess());
        assertEquals("额度更新失败，请刷新后重试", result.getMessage());
    }

    @Test
    void detailResponseRemainsCompatible() {
        UserMembership membership = membership(7L);
        when(memberships.getByUserId(7L)).thenReturn(membership);
        assertSame(membership, controller.getUserMembership(7L).getData());
        verifyNoInteractions(users);
    }

    private UserMembership membership(Long userId) {
        UserMembership membership = new UserMembership();
        membership.setId(userId + 100);
        membership.setUserId(userId);
        membership.setLevelId(1L);
        return membership;
    }

    private MembershipLevel level(int quota) {
        MembershipLevel level = new MembershipLevel();
        level.setId(1L);
        level.setLevelName("Test");
        level.setAppQuota(quota);
        level.setLicenseQuota((long) quota);
        level.setUserRegisterQuota((long) quota);
        level.setTrafficQuota((long) quota);
        return level;
    }
}
