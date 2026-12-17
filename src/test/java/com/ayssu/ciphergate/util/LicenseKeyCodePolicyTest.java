package com.ayssu.ciphergate.util;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class LicenseKeyCodePolicyTest {
    @Test void acceptsChineseAndKeyboardPunctuationAsOpaqueData() {
        for (String code : new String[]{"中文授权#2027", "[]{}()<>+-=*/%&!@#$^_`~|:;,.?\\\"'", "=SUM(1,2)", "中文，【】！？", "汉".repeat(64)}) {
            assertEquals(code, LicenseKeyCodePolicy.require(code, 6, 64));
        }
        assertEquals("中文ABC#ß", LicenseKeyCodePolicy.normalize(" 中文abc#ß "));
        assertEquals("VIP", LicenseKeyCodePolicy.forLookup("vip"));
    }

    @Test void refusesWhitespaceControlsInvisibleCharactersAndOverlongValues() {
        for (String code : new String[]{"中文 卡密123", "KEY\n123", "KEY\t123", "KEY\u0000123", "KEY\u200B123", "KEY\u202E123", "KEY\u00A0123", "汉".repeat(65), "ABCDE", "KEY\uD800123"}) {
            assertThrows(IllegalArgumentException.class, () -> LicenseKeyCodePolicy.require(code, 6, 64));
        }
        assertThrows(IllegalArgumentException.class, () -> LicenseKeyCodePolicy.normalize("\nABC123"));
    }

    @Test void lengthCountsUnicodeCharactersWithoutSplittingASurrogatePair() {
        String code = "𠮷".repeat(64);
        assertEquals(64, LicenseKeyCodePolicy.length(code));
        assertEquals(code, LicenseKeyCodePolicy.require(code, 6, 64));
        assertEquals("A𠮷****", LicenseKeyCodePolicy.mask("A𠮷BCD"));
        assertEquals("A𠮷BC****EFGH", LicenseKeyCodePolicy.mask("A𠮷BCDEFGH"));
    }
}
