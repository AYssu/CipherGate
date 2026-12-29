package com.ayssu.ciphergate.dto;

import java.time.LocalDateTime;

public record AgentCardActivity(Long id, String keyType, String source, LocalDateTime createdAt, Integer deleted) {}
