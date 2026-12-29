package com.ayssu.ciphergate.dto;

import java.math.BigDecimal;
import java.util.Map;

public record MyAgentSummary(Long appId, String appName, BigDecimal balance,
                             Map<String, Long> remaining, Map<String, BigDecimal> prices, boolean canCreate) {}
