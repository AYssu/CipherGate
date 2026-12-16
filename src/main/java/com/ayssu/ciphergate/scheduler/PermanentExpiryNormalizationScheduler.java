package com.ayssu.ciphergate.scheduler;

import com.ayssu.ciphergate.entity.AppUser;
import com.ayssu.ciphergate.entity.LicenseKey;
import com.ayssu.ciphergate.mapper.AppUserMapper;
import com.ayssu.ciphergate.mapper.LicenseKeyMapper;
import com.ayssu.ciphergate.util.PermanentMembershipPolicy;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Normalize legacy permanent expiries without changing account or card state. */
@Slf4j
@Component
@RequiredArgsConstructor
public class PermanentExpiryNormalizationScheduler {

    private final AppUserMapper appUserMapper;
    private final LicenseKeyMapper licenseKeyMapper;

    @Scheduled(cron = "0 0 0 * * *", zone = "Asia/Shanghai")
    @Transactional(rollbackFor = Exception.class)
    public void normalizePermanentExpiries() {
        int users = appUserMapper.update(null, new LambdaUpdateWrapper<AppUser>()
                .eq(AppUser::getDeleted, 0)
                .gt(AppUser::getMemberExpiresAt, PermanentMembershipPolicy.EXPIRES_AT)
                .set(AppUser::getMemberExpiresAt, PermanentMembershipPolicy.EXPIRES_AT));
        int cards = licenseKeyMapper.update(null, new LambdaUpdateWrapper<LicenseKey>()
                .eq(LicenseKey::getDeleted, 0)
                .gt(LicenseKey::getExpiresAt, PermanentMembershipPolicy.EXPIRES_AT)
                .set(LicenseKey::getExpiresAt, PermanentMembershipPolicy.EXPIRES_AT));
        log.info("永久到期时间归一完成: users={}, cards={}", users, cards);
    }
}
