package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.*;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DeveloperEmailIdentityServiceTest {
    DeveloperEmailIdentityMapper identities=mock(DeveloperEmailIdentityMapper.class);
    UserMapper users=mock(UserMapper.class);
    DeveloperEmailIdentityService service=new DeveloperEmailIdentityService(identities,users);
    @BeforeEach void metadata(){TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(),"email-identity"),User.class);}
    @Test void onlyVerifiedMatchingMailboxCanResolveTheExistingPlatformId() {
        User user=new User();user.setId(7L);user.setEmail(" Owner@Example.test ");user.setEmailBoundAt(java.time.LocalDateTime.now());
        when(identities.findUserId("owner@example.test")).thenReturn(7L);when(users.selectById(7L)).thenReturn(user);
        assertSame(user,service.find(" OWNER@example.test "));
        user.setEmailBoundAt(null);assertNull(service.find("owner@example.test"));
        user.setEmailBoundAt(java.time.LocalDateTime.now());user.setEmail("changed@example.test");assertNull(service.find("owner@example.test"));
    }
    @Test void legacyDuplicateMailboxesAreReservedRatherThanAssignedToAnotherAccount() {
        when(users.selectCount(any())).thenReturn(2L);
        assertFalse(service.available("owner@example.test",null));
        assertThrows(IllegalArgumentException.class,()->service.claim(7L,"owner@example.test"));
        verify(identities,never()).insert(anyLong(),anyString());
    }
    @Test void uniqueConstraintHandlesSimultaneousMailboxClaimsWithoutLeakingSql() {
        when(identities.insert(7L,"owner@example.test")).thenThrow(new org.springframework.dao.DuplicateKeyException("private SQL details"));
        var error=assertThrows(IllegalArgumentException.class,()->service.claim(7L,"owner@example.test"));
        assertFalse(error.getMessage().contains("SQL"));
    }
}
