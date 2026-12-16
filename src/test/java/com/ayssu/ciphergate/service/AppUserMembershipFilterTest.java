package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.dto.AppUserQueryDTO;
import com.ayssu.ciphergate.entity.AppUser;
import com.ayssu.ciphergate.mapper.AppUserMapper;
import com.ayssu.ciphergate.service.impl.AppUserServiceImpl;
import com.ayssu.ciphergate.util.SecurityUtils;
import com.ayssu.ciphergate.thirdparty.ws.service.AppUserWsPresenceRegistry;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.*;
import org.mockito.junit.jupiter.MockitoExtension;
import java.time.LocalDateTime;
import java.util.ArrayList;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@SuppressWarnings("unchecked")
class AppUserMembershipFilterTest {
    @Mock AppUserMapper mapper;
    @Mock SecurityUtils securityUtils;
    @Mock AppUserPresenceService presence;
    @Mock AppUserWsPresenceRegistry registry;
    @InjectMocks AppUserServiceImpl service;

    @BeforeEach void setup() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), "test"), AppUser.class);
        when(securityUtils.isAdmin(7L)).thenReturn(true);
        when(mapper.selectPage(any(Page.class), any(LambdaQueryWrapper.class))).thenAnswer(invocation -> {
            Page<AppUser> page = invocation.getArgument(0);
            page.setRecords(new ArrayList<>());
            return page;
        });
    }

    @Test void permanentUsesInclusive2099BoundaryAndRetainsApplicationScope() {
        var query = new AppUserQueryDTO(); query.setAppId(40L); query.setMemberStatus("PERMANENT"); query.setSize(100);
        assertEquals(100, service.getAppUserPage(query, 7L).getSize());
        var captured = ArgumentCaptor.forClass(LambdaQueryWrapper.class);
        verify(mapper).selectPage(any(Page.class), captured.capture());
        var wrapper = captured.getValue(); String sql = wrapper.getSqlSegment();
        assertTrue(sql.contains("member_expires_at >="));
        assertTrue(sql.contains("app_id =")); assertTrue(sql.contains("deleted ="));
        assertTrue(wrapper.getParamNameValuePairs().containsValue(LocalDateTime.of(2099, 1, 1, 0, 0)));
        assertTrue(wrapper.getParamNameValuePairs().containsValue(40L));
    }

    @Test void activeIncludesOnlyFutureNonPermanentMembershipsAndRetainsApplicationScope() {
        var query = new AppUserQueryDTO(); query.setAppId(40L); query.setMemberStatus("ACTIVE");
        LocalDateTime before = LocalDateTime.now();
        service.getAppUserPage(query, 7L);
        LocalDateTime after = LocalDateTime.now();
        var captured = ArgumentCaptor.forClass(LambdaQueryWrapper.class);
        verify(mapper).selectPage(any(Page.class), captured.capture());
        var wrapper = captured.getValue(); String sql = wrapper.getSqlSegment();
        assertTrue(sql.contains("member_expires_at >"));
        assertTrue(sql.contains("member_expires_at <"));
        assertFalse(sql.contains("member_expires_at <="));
        assertTrue(sql.contains("app_id =")); assertTrue(sql.contains("deleted ="));
        var parameters = wrapper.getParamNameValuePairs();
        assertTrue(parameters.containsValue(40L));
        assertTrue(parameters.containsValue(LocalDateTime.of(2099, 1, 1, 0, 0)));
        assertTrue(parameters.values().stream().anyMatch(value -> value instanceof LocalDateTime date
                && !date.isBefore(before) && !date.isAfter(after)));
    }
}
