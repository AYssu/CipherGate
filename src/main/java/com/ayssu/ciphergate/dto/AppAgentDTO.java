package com.ayssu.ciphergate.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
@Schema(description = "应用代理配置")
public class AppAgentDTO {
    private Long id;
    private Long appId;
    private String agentCode;
    private Long userId;
    /** ALL_IN_APP / OWN_ONLY */
    private String scopeMode;
    private Boolean enabled;
    private String remark;
    private List<String> permissions;
    private Map<String, Long> quotas;
    private Map<String, java.math.BigDecimal> prices;
    private java.math.BigDecimal credit;
    private java.math.BigDecimal targetBalance;
    private java.math.BigDecimal expectedBalance;
    @com.fasterxml.jackson.annotation.JsonProperty(access = com.fasterxml.jackson.annotation.JsonProperty.Access.READ_ONLY)
    private java.math.BigDecimal cardBalance;
    @com.fasterxml.jackson.annotation.JsonProperty(access = com.fasterxml.jackson.annotation.JsonProperty.Access.READ_ONLY)
    private Map<String, Long> quotaUsed;

    @com.fasterxml.jackson.annotation.JsonSetter("quotas")
    public void setQuotaValues(Map<String, java.math.BigDecimal> values) {
        if (values == null) { this.quotas = null; return; }
        java.util.Map<String,Long> exact = new java.util.LinkedHashMap<>();
        for (var entry : values.entrySet()) {
            if (entry.getValue() == null) throw new IllegalArgumentException("代理额度不能为空");
            try { exact.put(entry.getKey(),entry.getValue().longValueExact()); }
            catch (ArithmeticException invalid) { throw new IllegalArgumentException("代理额度须为非负整数"); }
        }
        this.quotas = exact;
    }
}

