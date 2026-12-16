package com.ayssu.ciphergate.aspect;

import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.controller.AppUserController;
import com.ayssu.ciphergate.controller.LicenseKeyController;
import com.ayssu.ciphergate.dto.*;
import com.ayssu.ciphergate.entity.LicenseKey;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.service.PublicAbuseGuard;
import com.ayssu.ciphergate.service.UserService;
import com.ayssu.ciphergate.service.impl.AppUserServiceImpl;
import com.ayssu.ciphergate.service.impl.LicenseKeyServiceImpl;
import com.ayssu.ciphergate.util.AuthUtils;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.aspectj.lang.reflect.MethodSignature;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.multipart.MultipartFile;

import java.lang.reflect.Method;
import java.security.MessageDigest;
import java.util.*;

/** PermissionAspect executes first on every attempt; replay additionally rechecks current resource ownership. */
@Aspect
@Component
@Order(20)
@RequiredArgsConstructor
public class OperationIdempotencyAspect {
    private final JdbcTemplate jdbc;
    private final ObjectMapper objectMapper;
    private final PlatformTransactionManager transactionManager;
    // Resolve advised services only after all Spring proxies have been created.
    private final ObjectProvider<AppUserServiceImpl> appUsers;
    private final ObjectProvider<LicenseKeyServiceImpl> licenses;
    private final ObjectProvider<UserService> users;

    @Around("@annotation(com.ayssu.ciphergate.annotation.IdempotentOperation)")
    public Object execute(ProceedingJoinPoint joinPoint) throws Throwable {
        var attributes = RequestContextHolder.getRequestAttributes();
        if (!(attributes instanceof ServletRequestAttributes servlet)) return joinPoint.proceed();
        String key = servlet.getRequest().getHeader("Idempotency-Key");
        if (key == null) return joinPoint.proceed(); // Preserve callers that have not adopted optional retry keys.
        User actor = resolveActor();
        if (actor == null || actor.getId() == null) throw new SecurityException("未登录");
        if (!key.matches("[A-Za-z0-9_-]{16,128}")) throw new IllegalArgumentException("操作凭证无效");
        String path = servlet.getRequest().getRequestURI();
        String operation = "MUTATE_" + PublicAbuseGuard.digest(servlet.getRequest().getMethod() + ":" + path).substring(0, 24);
        List<Object> payload = new ArrayList<>();
        Object[] arguments = joinPoint.getArgs();
        for (Object argument : arguments) {
            if (argument instanceof MultipartFile file) {
                payload.add(Map.of("sha256", HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(file.getBytes()))));
            } else if (!(argument instanceof jakarta.servlet.http.HttpSession)
                    && !(argument instanceof jakarta.servlet.ServletRequest)
                    && !(argument instanceof jakarta.servlet.ServletResponse)) {
                payload.add(argument);
            }
        }
        String hash = PublicAbuseGuard.digest(objectMapper.writeValueAsString(payload));
        Method method = ((MethodSignature) joinPoint.getSignature()).getMethod();
        TransactionTemplate transaction = new TransactionTemplate(transactionManager);
        try {
            return transaction.execute(status -> {
                jdbc.update("INSERT INTO financial_operation_receipt(actor_id,operation_code,request_key,request_hash) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE request_key=request_key",
                        actor.getId(), operation, key, hash);
                var receipt = jdbc.queryForMap("SELECT request_hash,result_json FROM financial_operation_receipt WHERE actor_id=? AND operation_code=? AND request_key=? FOR UPDATE",
                        actor.getId(), operation, key);
                if (!hash.equals(receipt.get("request_hash"))) throw new IllegalArgumentException("操作内容已变更，请重新确认");
                try {
                    if (receipt.get("result_json") != null) {
                        Object result = objectMapper.readValue(receipt.get("result_json").toString(),
                                objectMapper.constructType(method.getGenericReturnType()));
                        try { assertReplayPermission(method, arguments, result, actor.getId()); }
                        catch (SecurityException exception) { throw exception; }
                        catch (RuntimeException exception) { throw new SecurityException("当前无权限查看该操作结果", exception); }
                        return result;
                    }
                    Object result = joinPoint.proceed();
                    if (!(result instanceof Result<?> response)) throw new IllegalStateException("操作返回结果无效，已回滚");
                    if (!Boolean.TRUE.equals(response.getSuccess())) {
                        status.setRollbackOnly();
                        return result;
                    }
                    String serialized = objectMapper.writeValueAsString(result);
                    // Reject an unreplayable DTO before committing the mutation and its receipt.
                    objectMapper.readValue(serialized, objectMapper.constructType(method.getGenericReturnType()));
                    if (jdbc.update("UPDATE financial_operation_receipt SET result_json=? WHERE actor_id=? AND operation_code=? AND request_key=?",
                            serialized, actor.getId(), operation, key) != 1) throw new IllegalStateException("操作结果保存失败，已回滚");
                    return result;
                } catch (Throwable failure) {
                    throw new InvocationFailure(failure);
                }
            });
        } catch (InvocationFailure failure) {
            throw failure.getCause();
        }
    }

    private User resolveActor() {
        var authentication = AuthUtils.getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof OAuth2User oauth) {
            Object githubId = oauth.getAttribute("id");
            if (githubId != null) return users.getObject().getUserByGithubId(githubId.toString());
        }
        return AuthUtils.getCurrentUser();
    }

    private void assertReplayPermission(Method method, Object[] arguments, Object result, Long actorId) {
        if (!(result instanceof Result<?> response) || !Boolean.TRUE.equals(response.getSuccess())) {
            throw new IllegalStateException("已保存操作结果无效，请联系管理员核对");
        }
        Object data = response.getData();
        if (AppUserController.class.isAssignableFrom(method.getDeclaringClass())) {
            switch (method.getName()) {
                case "resetPassword", "extendMember", "extendMemberDuration", "setMemberExpires" ->
                        appUsers.getObject().assertOperationReplayPermission(null, List.of((Long) arguments[0]), actorId);
                case "batchExtendMember" -> appUsers.getObject().assertOperationReplayPermission(null,
                        successfulAppUserIds(((AppUserBatchExtendMemberDTO) arguments[0]).getIds(), data), actorId);
                case "batchExtendMemberDuration", "batchSubtractMemberDuration" -> appUsers.getObject().assertOperationReplayPermission(null,
                        successfulAppUserIds(((AppUserBatchExtendMemberDurationDTO) arguments[0]).getIds(), data), actorId);
                case "extendNotExpiredInApp", "subtractNotExpiredInApp" -> appUsers.getObject().assertOperationReplayPermission(
                        ((AppUserAppNotExpiredDurationDTO) arguments[0]).getAppId(), List.of(), actorId);
                default -> throw new SecurityException("该操作暂不支持结果重放，请联系管理员核对");
            }
            return;
        }
        if (LicenseKeyController.class.isAssignableFrom(method.getDeclaringClass())) {
            switch (method.getName()) {
                case "createLicenseKey" -> licenses.getObject().assertOperationReplayPermission(
                        ((LicenseKeyDTO) arguments[0]).getAppId(), createdLicenseIds(data), actorId, true);
                case "batchCreateLicenseKeys" -> licenses.getObject().assertOperationReplayPermission(
                        ((LicenseBatchCreateDTO) arguments[0]).getAppId(), createdLicenseIds(data), actorId, true);
                case "importLicenseKeys" -> licenses.getObject().assertOperationReplayPermission((Long) arguments[1], List.of(), actorId, true);
                case "batchAddExpiryTime", "batchSubtractExpiryTime" -> {
                    var ids = successfulLicenseIds(((LicenseBatchAddTimeDTO) arguments[0]).getIds(), data);
                    if (!ids.isEmpty()) licenses.getObject().assertOperationReplayPermission(null, ids, actorId, false);
                }
                default -> throw new SecurityException("该操作暂不支持结果重放，请联系管理员核对");
            }
            return;
        }
        throw new SecurityException("该操作暂不支持结果重放，请联系管理员核对");
    }

    private static List<Long> successfulAppUserIds(List<Long> requested, Object data) {
        if (!(data instanceof AppUserBatchExtendMemberResultDTO batch)) throw new IllegalStateException("批量操作结果无效");
        Set<Long> failed = new HashSet<>();
        if (batch.getFailures() != null) batch.getFailures().forEach(item -> { if (item != null) failed.add(item.getId()); });
        return requested.stream().filter(Objects::nonNull).filter(id -> !failed.contains(id)).distinct().toList();
    }

    private static List<Long> successfulLicenseIds(List<Long> requested, Object data) {
        if (!(data instanceof LicenseBatchAddTimeResultDTO batch)) throw new IllegalStateException("批量操作结果无效");
        Set<Long> failed = new HashSet<>();
        if (batch.getFailures() != null) batch.getFailures().forEach(item -> { if (item != null) failed.add(item.getId()); });
        return requested.stream().filter(Objects::nonNull).filter(id -> !failed.contains(id)).distinct().toList();
    }

    private static List<Long> createdLicenseIds(Object data) {
        if (data instanceof LicenseKey key && key.getId() != null) return List.of(key.getId());
        if (data instanceof List<?> list) {
            List<Long> ids = new ArrayList<>();
            for (Object item : list) {
                if (!(item instanceof LicenseKey key) || key.getId() == null) throw new IllegalStateException("卡密创建结果无效");
                ids.add(key.getId());
            }
            return ids;
        }
        throw new IllegalStateException("卡密创建结果无效");
    }

    private static final class InvocationFailure extends RuntimeException {
        InvocationFailure(Throwable cause) { super(cause); }
    }
}
