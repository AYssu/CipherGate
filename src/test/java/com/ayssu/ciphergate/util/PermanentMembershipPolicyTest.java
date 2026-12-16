package com.ayssu.ciphergate.util;

import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.*;

class PermanentMembershipPolicyTest {

    @Test
    void permanentClassificationRetainsInclusive2099Boundary() {
        assertFalse(PermanentMembershipPolicy.isPermanent(null));
        assertFalse(PermanentMembershipPolicy.isPermanent(LocalDateTime.of(2098, 12, 31, 23, 59, 59)));
        assertTrue(PermanentMembershipPolicy.isPermanent(LocalDateTime.of(2099, 1, 1, 0, 0)));
        assertTrue(PermanentMembershipPolicy.isPermanent(LocalDateTime.of(2099, 12, 12, 23, 59, 59)));
        assertTrue(PermanentMembershipPolicy.isPermanent(LocalDateTime.of(2200, 1, 1, 0, 0)));
    }

    @Test
    void capPreservesMissingAndEarlierExpiriesWithoutGrantingMembership() {
        assertNull(PermanentMembershipPolicy.cap(null));
        for (LocalDateTime value : new LocalDateTime[] {
                LocalDateTime.of(2020, 1, 1, 0, 0),
                LocalDateTime.of(2098, 12, 31, 23, 59, 59),
                LocalDateTime.of(2099, 1, 1, 0, 0),
                LocalDateTime.of(2099, 12, 12, 0, 0),
                LocalDateTime.of(2099, 12, 12, 23, 59, 59) }) {
            assertEquals(value, PermanentMembershipPolicy.cap(value));
        }
    }

    @Test
    void overLimitDatesNormalizeToEndOfDecember12AndStayNormalized() {
        LocalDateTime expected = LocalDateTime.of(2099, 12, 12, 23, 59, 59);
        for (LocalDateTime value : new LocalDateTime[] {
                expected.plusNanos(1),
                LocalDateTime.of(2099, 12, 13, 0, 0),
                LocalDateTime.of(2099, 12, 31, 23, 59, 59),
                LocalDateTime.of(2200, 1, 1, 0, 0) }) {
            LocalDateTime normalized = PermanentMembershipPolicy.cap(value);
            assertEquals(expected, normalized);
            assertEquals(expected, PermanentMembershipPolicy.cap(normalized));
            assertTrue(PermanentMembershipPolicy.isPermanent(normalized));
        }
    }
}
