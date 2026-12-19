package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.portal.service.PortalOtpService;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.RejectedExecutionException;

/** Reuse the bounded mail queue so SMTP latency cannot disclose account existence. */
@Slf4j
@Service
public class DeveloperEmailDispatcher {
    private final DeveloperEmailIdentityService identities;
    private final PortalOtpService otp;
    private final ExecutorService executor;
    public DeveloperEmailDispatcher(DeveloperEmailIdentityService identities, PortalOtpService otp,
                                   @Qualifier("portalRecoveryExecutor") ExecutorService executor) {
        this.identities=identities; this.otp=otp; this.executor=executor;
    }
    public void dispatch(String email, String purpose, boolean registration) {
        try {
            executor.execute(() -> {
                try {
                    if (registration ? identities.available(email,null) : identities.find(email)!=null)
                        otp.send(email,purpose);
                } catch (Exception failure) {
                    log.warn("Developer verification email delivery unavailable");
                }
            });
        } catch (RejectedExecutionException full) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"邮件服务繁忙，请稍后重试");
        }
    }
}
