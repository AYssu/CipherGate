package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.AppUser;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.service.mail.SystemSmtpMailService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/** Durable, transaction-bound notices. SMTP runs outside administrator request transactions. */
@Slf4j
@Service
@RequiredArgsConstructor
public class AppUserAdminNotificationService {
    private final JdbcTemplate jdbc;
    private final SystemSmtpMailService mail;
    private final ApplicationMapper applications;

    public void validate(AppUser user, boolean enabled) {
        if (!enabled) return;
        if (user == null || !validEmail(user.getEmail()))
            throw new IllegalArgumentException("用户没有有效邮箱，请取消邮件通知或先完善邮箱");
        if (!mail.isMailEnabledAndConfigured())
            throw new IllegalStateException("邮件服务未启用，请先配置邮件服务或取消邮件通知");
    }

    public void enqueue(AppUser user, String action, LocalDateTime before, LocalDateTime after, boolean enabled) {
        if (!enabled) return;
        if (!TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("通知必须与账号变更在同一事务内提交");
        var app = applications.selectById(user.getAppId());
        String actionText = switch (action) {
            case "PASSWORD_RESET" -> "重置密码";
            case "MEMBERSHIP_EXTENDED" -> "延长会员有效期";
            case "MEMBERSHIP_REDUCED" -> "缩短会员有效期";
            case "MEMBERSHIP_UPDATED" -> "调整会员到期时间";
            default -> throw new IllegalArgumentException("不支持的通知操作");
        };
        String appName = app == null ? "应用" : app.getAppName();
        String subject = "账号变更通知";
        String body = "您好，您在「" + appName + "」的账号 " + user.getUsername() + " 已由管理员执行：" + actionText + "。\n";
        if (!"PASSWORD_RESET".equals(action)) {
            body += "原到期时间：" + format(before) + "\n当前到期时间：" + format(after) + "\n";
        }
        body += "如非您本人请求，请联系应用管理员确认。请勿向他人提供您的密码或验证码。";
        if (jdbc.update("INSERT INTO app_user_notification_outbox(app_user_id,recipient,subject,body) VALUES (?,?,?,?)",
                user.getId(), user.getEmail().trim(), subject, body) != 1)
            throw new IllegalStateException("通知排队失败，请稍后重试");
    }

    /** Claim leases permit multiple instances and recovery after a process exits mid-delivery. */
    @Scheduled(fixedDelay = 30000, initialDelay = 30000, scheduler = "appUserNotificationScheduler")
    public void deliverPending() {
        if (!mail.isMailEnabledAndConfigured()) return;
        var notices = jdbc.query("SELECT id,recipient,subject,body FROM app_user_notification_outbox "
                        + "WHERE (status='PENDING' AND next_attempt_at<=NOW()) "
                        + "OR (status='SENDING' AND locked_until<NOW()) ORDER BY id LIMIT 20",
                (rs, n) -> new Notice(rs.getLong("id"), rs.getString("recipient"), rs.getString("subject"), rs.getString("body")));
        for (Notice notice : notices) {
            if (jdbc.update("UPDATE app_user_notification_outbox SET status='SENDING',attempts=attempts+1,locked_until=DATE_ADD(NOW(),INTERVAL 2 MINUTE) "
                            + "WHERE id=? AND ((status='PENDING' AND next_attempt_at<=NOW()) OR (status='SENDING' AND locked_until<NOW()))",
                    notice.id()) != 1) continue;
            try {
                mail.sendPlainText(notice.recipient(), notice.subject(), notice.body());
                jdbc.update("UPDATE app_user_notification_outbox SET status='SENT',sent_at=NOW(),locked_until=NULL WHERE id=? AND status='SENDING'", notice.id());
            } catch (Exception ex) {
                jdbc.update("UPDATE app_user_notification_outbox SET status=IF(attempts>=5,'FAILED','PENDING'),"
                        + "next_attempt_at=DATE_ADD(NOW(),INTERVAL 5 MINUTE),locked_until=NULL WHERE id=? AND status='SENDING'", notice.id());
                log.warn("账号通知发送失败，notificationId={}；达到五次后停止重试", notice.id());
            }
        }
    }

    public static boolean validEmail(String email) {
        return email != null && email.length() <= 254 && email.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+");
    }

    private static String format(LocalDateTime value) {
        return value == null ? "未开通" : value.format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
    }

    private record Notice(long id, String recipient, String subject, String body) { }
}
