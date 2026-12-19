package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.util.RegistrationEmailPolicy;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class RegistrationEmailPolicyTest {
    @Test void normalizesAndDeduplicatesExactDomains() {
        assertEquals(List.of("qq.com", "example.com"), RegistrationEmailPolicy.domains(" @QQ.COM，example.com;qq.com\n"));
        assertEquals("qq.com\nexample.com", RegistrationEmailPolicy.normalize("qq.com,EXAMPLE.COM"));
        assertDoesNotThrow(() -> RegistrationEmailPolicy.requireAllowed("Name@QQ.COM", "qq.com"));
        assertDoesNotThrow(() -> RegistrationEmailPolicy.requireAllowed("a@other.test", ""));
        assertDoesNotThrow(() -> RegistrationEmailPolicy.requireAllowed("a@other.test", null));
    }
    @ParameterizedTest @ValueSource(strings={"a@evilqq.com", "a@qq.com.evil", "a@sub.qq.com", "a@other.test"})
    void rejectsSuffixLookalikesAndUnlistedSubdomains(String email) {
        assertThrows(IllegalArgumentException.class, () -> RegistrationEmailPolicy.requireAllowed(email,"qq.com"));
    }
    @ParameterizedTest @ValueSource(strings={"*.qq.com", "https://qq.com", "qq.com/", "qq", "a@b.com", "-a.com", "a..com", "qq.com$", "qq.com|evil.test"})
    void rejectsPatternsUrlsAndMalformedDomains(String policy) {
        assertThrows(IllegalArgumentException.class, () -> RegistrationEmailPolicy.domains(policy));
    }
    @Test void validatesEmailEvenWhenPolicyIsEmptyAndBoundsConfigurationSize() {
        assertThrows(IllegalArgumentException.class, () -> RegistrationEmailPolicy.requireAllowed("not-email", ""));
        assertThrows(IllegalArgumentException.class, () -> RegistrationEmailPolicy.domains("a".repeat(4001)));
        String domains = java.util.stream.IntStream.range(0,101).mapToObj(i -> "d"+i+".test").collect(java.util.stream.Collectors.joining(","));
        assertThrows(IllegalArgumentException.class, () -> RegistrationEmailPolicy.domains(domains));
    }
}
