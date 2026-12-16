package com.ayssu.ciphergate.scheduler;

import com.ayssu.ciphergate.entity.AppUser;
import com.ayssu.ciphergate.entity.LicenseKey;
import com.ayssu.ciphergate.mapper.AppUserMapper;
import com.ayssu.ciphergate.mapper.LicenseKeyMapper;
import com.ayssu.ciphergate.util.PermanentMembershipPolicy;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;

import java.util.Arrays;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@SuppressWarnings({"unchecked", "rawtypes"})
class PermanentExpiryNormalizationSchedulerTest {

    private AppUserMapper users;
    private LicenseKeyMapper cards;
    private PermanentExpiryNormalizationScheduler scheduler;

    @BeforeEach
    void setUp() {
        var configuration = new MybatisConfiguration();
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(configuration, "permanent-users-test"), AppUser.class);
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(configuration, "permanent-cards-test"), LicenseKey.class);
        users = mock(AppUserMapper.class);
        cards = mock(LicenseKeyMapper.class);
        scheduler = new PermanentExpiryNormalizationScheduler(users, cards);
    }

    @Test
    void runsAtShanghaiMidnightAndDeclaresRollbackForBothUpdates() throws Exception {
        var method = PermanentExpiryNormalizationScheduler.class.getMethod("normalizePermanentExpiries");
        Scheduled scheduled = method.getAnnotation(Scheduled.class);
        assertNotNull(scheduled);
        assertEquals("0 0 0 * * *", scheduled.cron());
        assertEquals("Asia/Shanghai", scheduled.zone());
        Transactional transaction = method.getAnnotation(Transactional.class);
        assertNotNull(transaction);
        assertTrue(Arrays.asList(transaction.rollbackFor()).contains(Exception.class));
    }

    @Test
    void updatesOnlyUndeletedOverLimitExpiriesWithSameStrictPredicateOnRerun() {
        when(users.update(isNull(), any(LambdaUpdateWrapper.class))).thenReturn(4, 0);
        when(cards.update(isNull(), any(LambdaUpdateWrapper.class))).thenReturn(2, 0);

        scheduler.normalizePermanentExpiries();
        scheduler.normalizePermanentExpiries();

        var userUpdates = ArgumentCaptor.forClass(LambdaUpdateWrapper.class);
        var cardUpdates = ArgumentCaptor.forClass(LambdaUpdateWrapper.class);
        verify(users, times(2)).update(isNull(), userUpdates.capture());
        verify(cards, times(2)).update(isNull(), cardUpdates.capture());
        userUpdates.getAllValues().forEach(wrapper -> assertExpiryOnlyUpdate(wrapper, "member_expires_at"));
        cardUpdates.getAllValues().forEach(wrapper -> assertExpiryOnlyUpdate(wrapper, "expires_at"));
        verifyNoMoreInteractions(users, cards);
    }

    @Test
    void databaseFailurePropagatesForTransactionalRollback() {
        when(users.update(isNull(), any(LambdaUpdateWrapper.class))).thenReturn(1);
        IllegalStateException failure = new IllegalStateException("test database failure");
        when(cards.update(isNull(), any(LambdaUpdateWrapper.class))).thenThrow(failure);

        assertSame(failure, assertThrows(IllegalStateException.class, scheduler::normalizePermanentExpiries));
    }

    private void assertExpiryOnlyUpdate(LambdaUpdateWrapper<?> wrapper, String expiryColumn) {
        String predicate = wrapper.getSqlSegment();
        String assignments = wrapper.getSqlSet();
        assertTrue(predicate.contains("deleted ="));
        assertTrue(predicate.contains(expiryColumn + " >"));
        assertFalse(predicate.contains(expiryColumn + " >="));
        assertFalse(predicate.contains("IS NULL"));
        assertTrue(assignments.startsWith(expiryColumn + "="));
        assertFalse(assignments.contains(","), "Only the expiry field may change");
        var parameters = wrapper.getParamNameValuePairs();
        assertEquals(3, parameters.size());
        assertEquals(2L, parameters.values().stream().filter(PermanentMembershipPolicy.EXPIRES_AT::equals).count());
        assertTrue(parameters.containsValue(0));
    }
}
