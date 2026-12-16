package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.dto.PublicLicenseQueryRequest;
import com.ayssu.ciphergate.entity.LicenseKey;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.mapper.LicenseKeyMapper;
import com.ayssu.ciphergate.service.impl.PublicLicenseSelfServiceImpl;
import com.ayssu.ciphergate.util.PermanentMembershipPolicy;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class PublicLicensePermanentClassificationTest {
    @Test void unactivatedDurationCardIsNotPermanentAndExplicitPermanentCardIs() {
        var key = new LicenseKey(); key.setKeyCode("CLASSIFY123"); key.setKeyType("DAY");
        var keys = mock(LicenseKeyMapper.class); when(keys.selectOne(any())).thenReturn(key);
        var service = new PublicLicenseSelfServiceImpl(keys, mock(ApplicationMapper.class));
        var request = new PublicLicenseQueryRequest(); request.setAppId(1L); request.setKeyCode(key.getKeyCode());
        var regular = service.queryRemaining(request);
        assertFalse(regular.getPermanent()); assertNull(regular.getRemainingSeconds());
        key.setKeyType("PERMANENT");
        var permanent = service.queryRemaining(request);
        assertTrue(permanent.getPermanent()); assertEquals(-1L, permanent.getRemainingSeconds());
        assertNull(permanent.getExpiresAt());
        verify(keys, never()).updateById(any(LicenseKey.class));
    }

    @Test void dateBasedPermanentIsInclusiveAndRedeemedCardIsNeverShownAsPermanent() {
        var key = new LicenseKey(); key.setKeyCode("CLASSIFY123"); key.setKeyType("CUSTOM");
        key.setExpiresAt(PermanentMembershipPolicy.START);
        var keys = mock(LicenseKeyMapper.class); when(keys.selectOne(any())).thenReturn(key);
        var service = new PublicLicenseSelfServiceImpl(keys, mock(ApplicationMapper.class));
        var request = new PublicLicenseQueryRequest(); request.setAppId(1L); request.setKeyCode(key.getKeyCode());
        assertTrue(service.queryRemaining(request).getPermanent());
        key.setExpiresAt(PermanentMembershipPolicy.START.minusSeconds(1));
        assertFalse(service.queryRemaining(request).getPermanent());
        key.setKeyType("PERMANENT"); key.setRedeemedAt(java.time.LocalDateTime.now());
        assertFalse(service.queryRemaining(request).getPermanent());
    }
}
