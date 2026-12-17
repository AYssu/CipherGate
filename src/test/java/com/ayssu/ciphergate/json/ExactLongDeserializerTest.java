package com.ayssu.ciphergate.json;

import com.ayssu.ciphergate.entity.QuotaProduct;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.*;

class ExactLongDeserializerTest {
    private final ObjectMapper json = new ObjectMapper();
    private final tools.jackson.databind.json.JsonMapper httpJson = tools.jackson.databind.json.JsonMapper.builder().build();

    @ParameterizedTest
    @ValueSource(strings = {"price", "quotaValue"})
    void fractionalOutOfRangeAndInvalidScalarInputsAreRejectedWithoutTruncation(String field) {
        for (String value : new String[]{"0.29", "-1.5", "1e-3", "9223372036854775808", "-9223372036854775809",
                "\"1.25\"", "\"9223372036854775808\"", "true", "\"NaN\"", "{}", "[]"}) {
            String document = "{\"" + field + "\":" + value + "}";
            assertThrows(Exception.class, () -> json.readValue(document, QuotaProduct.class), document);
            assertThrows(Exception.class, () -> httpJson.readValue(document, QuotaProduct.class), document);
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"price", "quotaValue"})
    void exactIntegersAndIntegralDecimalsPreserveTheirFullLongValue(String field) throws Exception {
        String[][] cases = {{"29", "29"}, {"0", "0"}, {"-1", "-1"}, {"29.0", "29"}, {"1e2", "100"},
                {"9223372036854775807", "9223372036854775807"}, {"-9223372036854775808", "-9223372036854775808"},
                {"\"29\"", "29"}, {"\"9223372036854775807\"", "9223372036854775807"}};
        for (String[] sample : cases) {
            QuotaProduct product = json.readValue("{\"" + field + "\":" + sample[0] + "}", QuotaProduct.class);
            Long actual = field.equals("price") ? product.getPrice() : product.getQuotaValue();
            assertEquals(Long.valueOf(sample[1]), actual, field + "=" + sample[0]);
            QuotaProduct http = httpJson.readValue("{\"" + field + "\":" + sample[0] + "}", QuotaProduct.class);
            assertEquals(actual, field.equals("price") ? http.getPrice() : http.getQuotaValue());
        }
    }
}
