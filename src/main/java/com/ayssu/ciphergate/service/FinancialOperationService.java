package com.ayssu.ciphergate.service;

import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.function.Supplier;

/** Database-backed idempotency. The receipt and the effect share one transaction. */
@Service
@RequiredArgsConstructor
public class FinancialOperationService {
    private final JdbcTemplate jdbc;

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public String reserve(Long actorId, String operation, String key, String payload, Supplier<String> action) {
        return execute(actorId, operation, key, payload, action);
    }

    @Transactional
    public <T> T transaction(Supplier<T> action) { return action.get(); }

    @Transactional(propagation = Propagation.MANDATORY)
    public String execute(Long actorId, String operation, String key, String payload, Supplier<String> action) {
        if (actorId == null || key == null || !key.matches("[A-Za-z0-9_-]{16,128}"))
            throw new IllegalArgumentException("操作凭证无效，请重新打开操作窗口");
        String hash = hash(payload);
        // The unique-key write serializes concurrent retries until the first transaction completes.
        jdbc.update("INSERT INTO financial_operation_receipt(actor_id,operation_code,request_key,request_hash) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE request_key=request_key",
                actorId, operation, key, hash);
        var receipt = jdbc.queryForMap("SELECT request_hash,result_reference FROM financial_operation_receipt WHERE actor_id=? AND operation_code=? AND request_key=? FOR UPDATE",
                actorId, operation, key);
        if (!hash.equals(receipt.get("request_hash")))
            throw new IllegalArgumentException("本次操作内容已变更，请重新确认后提交");
        Object previous = receipt.get("result_reference");
        if (previous != null) return previous.toString();
        String result = action.get();
        if (result == null || result.length() > 128) throw new IllegalStateException("操作结果保存失败");
        if (jdbc.update("UPDATE financial_operation_receipt SET result_reference=? WHERE actor_id=? AND operation_code=? AND request_key=?", result, actorId, operation, key) != 1)
            throw new IllegalStateException("操作结果保存失败");
        return result;
    }

    private static String hash(String payload) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(payload.getBytes(StandardCharsets.UTF_8))); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
}
