package com.ayssu.ciphergate.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

/** Slow SMTP must never occupy the heartbeat/expiry scheduler. */
@Configuration
public class AccountNotificationSchedulingConfig {
    @Bean("taskScheduler")
    public ThreadPoolTaskScheduler taskScheduler() {
        return scheduler("ciphergate-scheduler-");
    }

    @Bean("appUserNotificationScheduler")
    public ThreadPoolTaskScheduler appUserNotificationScheduler() {
        return scheduler("ciphergate-mail-");
    }

    private ThreadPoolTaskScheduler scheduler(String prefix) {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix(prefix);
        return scheduler;
    }
}
