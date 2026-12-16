package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.AppUser;
import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.service.mail.SystemSmtpMailService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.sql.ResultSet;
import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AppUserAdminNotificationServiceTest {
    @Mock JdbcTemplate jdbc;
    @Mock SystemSmtpMailService mail;
    @Mock ApplicationMapper applications;
    AppUserAdminNotificationService service;
    AppUser user;
    final LocalDateTime before = LocalDateTime.of(2035, 1, 1, 0, 0);

    @BeforeEach void fixture() {
        service = new AppUserAdminNotificationService(jdbc, mail, applications);
        user = new AppUser();
        user.setId(11L); user.setAppId(22L); user.setUsername("alice");
        user.setEmail("alice@example.test");
        user.setPassword("SensitivePasswordMustNeverAppear123!");
    }

    @AfterEach void clearTransactionFlag() {
        TransactionSynchronizationManager.setActualTransactionActive(false);
    }

    @Test void omittedNotificationDoesNotRequireEmailSmtpOrTransaction() {
        service.validate(null, false);
        service.enqueue(null, null, null, null, false);
        verifyNoInteractions(jdbc, mail, applications);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"invalid", "alice@example", "alice\r\nBcc: victim@example.test"})
    void optedInNotificationRejectsMissingOrInvalidRecipientBeforeDatabaseWork(String email) {
        user.setEmail(email);
        assertThrows(IllegalArgumentException.class, () -> service.validate(user, true));
        verifyNoInteractions(jdbc, mail, applications);
    }

    @Test void optedInNotificationRequiresConfiguredSmtp() {
        assertThrows(IllegalStateException.class, () -> service.validate(user, true));
        verify(mail).isMailEnabledAndConfigured();
        verifyNoInteractions(jdbc, applications);
    }

    @Test void validRecipientAndConfiguredSmtpPassValidation() {
        when(mail.isMailEnabledAndConfigured()).thenReturn(true);
        assertDoesNotThrow(() -> service.validate(user, true));
        verify(mail, never()).sendPlainText(anyString(), anyString(), anyString());
        verifyNoInteractions(jdbc, applications);
    }

    @Test void queueRequiresTheAccountMutationTransaction() {
        assertThrows(IllegalStateException.class,
                () -> service.enqueue(user, "PASSWORD_RESET", before, before.plusDays(1), true));
        verifyNoInteractions(jdbc, mail, applications);
    }

    @Test void passwordResetQueuesOnlySecurityNoticeWithoutPasswordOrMembershipDates() {
        TransactionSynchronizationManager.setActualTransactionActive(true);
        var app = new Application(); app.setAppName("Test application");
        when(applications.selectById(22L)).thenReturn(app);
        when(jdbc.update(anyString(), any(Object[].class))).thenReturn(1);

        service.enqueue(user, "PASSWORD_RESET", before, before.plusDays(1), true);

        var body = ArgumentCaptor.forClass(String.class);
        verify(jdbc).update(startsWith("INSERT INTO app_user_notification_outbox"),
                eq(11L), eq("alice@example.test"), eq("账号变更通知"), body.capture());
        assertTrue(body.getValue().contains("Test application"));
        assertTrue(body.getValue().contains("重置密码"));
        assertFalse(body.getValue().contains(user.getPassword()));
        assertFalse(body.getValue().contains("2035"));
        assertFalse(body.getValue().contains("到期时间"));
        verifyNoInteractions(mail);
    }

    @ParameterizedTest
    @ValueSource(strings = {"MEMBERSHIP_EXTENDED", "MEMBERSHIP_REDUCED", "MEMBERSHIP_UPDATED"})
    void membershipQueueContainsBeforeAndAfterButNeverPassword(String action) {
        TransactionSynchronizationManager.setActualTransactionActive(true);
        when(jdbc.update(anyString(), any(Object[].class))).thenReturn(1);
        service.enqueue(user, action, before, before.plusDays(7), true);
        var body = ArgumentCaptor.forClass(String.class);
        verify(jdbc).update(anyString(), eq(11L), eq(user.getEmail()), anyString(), body.capture());
        assertTrue(body.getValue().contains("2035-01-01 00:00:00"));
        assertTrue(body.getValue().contains("2035-01-08 00:00:00"));
        assertFalse(body.getValue().contains(user.getPassword()));
        assertFalse(body.getValue().contains(action));
        verifyNoInteractions(mail);
    }

    @Test void unsuccessfulQueueInsertIsReportedToTheMutationTransaction() {
        TransactionSynchronizationManager.setActualTransactionActive(true);
        assertThrows(IllegalStateException.class,
                () -> service.enqueue(user, "MEMBERSHIP_UPDATED", before, null, true));
        verifyNoInteractions(mail);
    }

    @Test void disabledMailLeavesPendingNoticesUntouched() {
        service.deliverPending();
        verifyNoInteractions(jdbc, applications);
        verify(mail, never()).sendPlainText(anyString(), anyString(), anyString());
    }

    @Test void losingTheClaimToAnotherWorkerDoesNotSend() throws Exception {
        when(mail.isMailEnabledAndConfigured()).thenReturn(true);
        pendingRow();
        service.deliverPending();
        verify(mail, never()).sendPlainText(anyString(), anyString(), anyString());
        verify(jdbc, never()).update(contains("status='SENT'"), any(Object[].class));
    }

    @Test void successfulClaimSendsThenMarksTheNoticeSent() throws Exception {
        when(mail.isMailEnabledAndConfigured()).thenReturn(true);
        pendingRow();
        when(jdbc.update(startsWith("UPDATE app_user_notification_outbox SET status='SENDING'"), any(Object[].class))).thenReturn(1);
        service.deliverPending();
        var order = inOrder(jdbc, mail);
        order.verify(jdbc).query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<Object>>any());
        order.verify(jdbc).update(startsWith("UPDATE app_user_notification_outbox SET status='SENDING'"), eq(1L));
        order.verify(mail).sendPlainText("alice@example.test", "notice", "body");
        order.verify(jdbc).update(contains("status='SENT'"), eq(1L));
    }

    @Test void smtpFailureSchedulesRetryWithoutMarkingSent() throws Exception {
        when(mail.isMailEnabledAndConfigured()).thenReturn(true);
        pendingRow();
        when(jdbc.update(startsWith("UPDATE app_user_notification_outbox SET status='SENDING'"), any(Object[].class))).thenReturn(1);
        doThrow(new IllegalStateException("SMTP unavailable")).when(mail).sendPlainText(anyString(), anyString(), anyString());
        assertDoesNotThrow(service::deliverPending);
        verify(jdbc).update(contains("status=IF(attempts>=5,'FAILED','PENDING')"), eq(1L));
        verify(jdbc, never()).update(contains("status='SENT'"), any(Object[].class));
    }

    @Test void smtpDeliveryUsesItsOwnNamedScheduler() throws Exception {
        var scheduled = AppUserAdminNotificationService.class.getMethod("deliverPending")
                .getAnnotation(org.springframework.scheduling.annotation.Scheduled.class);
        assertNotNull(scheduled);
        assertEquals("appUserNotificationScheduler", scheduled.scheduler());
    }

    private void pendingRow() throws Exception {
        ResultSet row = mock(ResultSet.class);
        when(row.getLong("id")).thenReturn(1L);
        when(row.getString("recipient")).thenReturn("alice@example.test");
        when(row.getString("subject")).thenReturn("notice");
        when(row.getString("body")).thenReturn("body");
        doAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            return List.of(mapper.mapRow(row, 0));
        }).when(jdbc).query(anyString(), org.mockito.ArgumentMatchers.<RowMapper<Object>>any());
    }
}
