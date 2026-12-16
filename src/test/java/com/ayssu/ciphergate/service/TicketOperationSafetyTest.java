package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.Ticket;
import com.ayssu.ciphergate.entity.TicketMessage;
import com.ayssu.ciphergate.entity.TicketUrge;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.TicketMapper;
import com.ayssu.ciphergate.mapper.TicketMessageMapper;
import com.ayssu.ciphergate.mapper.TicketUrgeMapper;
import com.ayssu.ciphergate.service.impl.TicketServiceImpl;
import com.ayssu.ciphergate.service.mail.SystemSmtpMailService;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@SuppressWarnings("unchecked")
class TicketOperationSafetyTest {
    TicketMapper tickets;
    TicketMessageMapper messages;
    TicketUrgeMapper urges;
    StringRedisTemplate redis;
    ValueOperations<String, String> redisValues;
    UserService users;
    SystemMessageService notifications;
    SystemSmtpMailService mail;
    TicketServiceImpl service;
    Ticket ticket;

    @BeforeEach void setup() {
        tickets = mock(TicketMapper.class); messages = mock(TicketMessageMapper.class);
        urges = mock(TicketUrgeMapper.class);redis = mock(StringRedisTemplate.class);redisValues = mock(ValueOperations.class);
        users = mock(UserService.class); notifications = mock(SystemMessageService.class); mail = mock(SystemSmtpMailService.class);
        service = spy(new TicketServiceImpl());
        ReflectionTestUtils.setField(service, "ticketMapper", tickets);
        ReflectionTestUtils.setField(service, "ticketMessageMapper", messages);
        ReflectionTestUtils.setField(service, "ticketUrgeMapper", urges);
        ReflectionTestUtils.setField(service, "stringRedisTemplate", redis);
        ReflectionTestUtils.setField(service, "userService", users);
        ReflectionTestUtils.setField(service, "systemMessageService", notifications);
        ReflectionTestUtils.setField(service, "mailService", mail);
        doReturn(true).when(service).updateById(any(Ticket.class));
        when(messages.insert(any(TicketMessage.class))).thenReturn(1);
        when(urges.insert(any(TicketUrge.class))).thenReturn(1);
        when(redis.opsForValue()).thenReturn(redisValues);
        ticket = new Ticket(); ticket.setId(17L); ticket.setTicketNo("TK-TEST-17"); ticket.setUserId(7L);
        ticket.setTitle("测试工单"); ticket.setStatus(0);
        when(tickets.selectOne(any(QueryWrapper.class))).thenReturn(ticket);
        User owner = new User(); owner.setId(7L); owner.setLogin("customer"); owner.setEmail("customer@example.test");
        when(users.getById(7L)).thenReturn(owner);
        bindOAuthSessionActor();
    }
    @AfterEach void cleanup() {
        SecurityContextHolder.clearContext();RequestContextHolder.resetRequestAttributes();
        if (TransactionSynchronizationManager.isSynchronizationActive()) TransactionSynchronizationManager.clearSynchronization();
    }

    @ParameterizedTest @NullSource @ValueSource(ints = {3, 4})
    void endedTicketsNeverAcceptAReply(Integer status) {
        ticket.setStatus(status);
        assertThrows(IllegalStateException.class, () -> service.sendMessage(17L, 9L, "ADMIN", "回复", null));
        verifyNoInteractions(messages); verify(service, never()).updateById(any(Ticket.class));
    }
    @Test void userCannotReplyToAnotherPersonsTicketAndUnknownSenderTypeCannotWrite() {
        assertThrows(IllegalArgumentException.class, () -> service.sendMessage(17L, 8L, "USER", "回复", null));
        assertThrows(IllegalArgumentException.class, () -> service.sendMessage(17L, 7L, "SYSTEM", "回复", null));
        verifyNoInteractions(messages); verify(service, never()).updateById(any(Ticket.class));
    }
    @ParameterizedTest @NullSource @ValueSource(strings = {"", "   ", "\n\t"})
    void blankMessageDoesNotWriteOrChangeStatus(String content) {
        assertThrows(IllegalArgumentException.class, () -> service.sendMessage(17L, 9L, "ADMIN", content, null));
        verifyNoInteractions(messages); verify(service, never()).updateById(any(Ticket.class));
    }
    @Test void overlongReplyAndRemarkRejectedBeforeWrite() {
        assertThrows(IllegalArgumentException.class, () -> service.sendMessage(17L, 9L, "ADMIN", "x".repeat(10001), null));
        assertThrows(IllegalArgumentException.class, () -> service.updateStatusWithNotify(17L, 3, false, "x".repeat(10001)));
        verifyNoInteractions(messages); verify(service, never()).updateById(any(Ticket.class));
    }
    @Test void missingTicketRejectedWithoutCreatingOrUpdatingAnything() {
        when(tickets.selectOne(any(QueryWrapper.class))).thenReturn(null);
        assertThrows(IllegalArgumentException.class, () -> service.sendMessage(17L, 9L, "ADMIN", "回复", null));
        assertThrows(IllegalArgumentException.class, () -> service.updateStatusWithNotify(17L, 3, false, "备注"));
        verifyNoInteractions(messages); verify(service, never()).updateById(any(Ticket.class));
    }
    @Test void firstAdminReplyIsSavedAndTicketAcceptedUnderRowLock() {
        TicketMessage saved = service.sendMessage(17L, 9L, "ADMIN", "已开始处理", null);
        assertEquals(17L, saved.getTicketId()); assertEquals(9L, saved.getSenderId()); assertEquals("ADMIN", saved.getSenderType());
        assertEquals("已开始处理", saved.getContent()); assertEquals(false, saved.getIsRead());
        assertEquals(1, ticket.getStatus()); assertEquals(9L, ticket.getLastReplyUserId()); assertNotNull(ticket.getLastReplyAt());
        var query = ArgumentCaptor.forClass(QueryWrapper.class); verify(tickets).selectOne(query.capture());
        assertTrue(query.getValue().getSqlSegment().contains("FOR UPDATE"));
        verify(messages).insert(saved); verify(service).updateById(ticket);
    }
    @Test void userReplyUpdatesTheActualTicketAndRetainsItsOwner() {
        ticket.setStatus(1);
        service.sendMessage(17L, 7L, "USER", "补充信息", null);
        assertEquals(2, ticket.getStatus()); assertEquals(7L, ticket.getUserId()); assertEquals(7L, ticket.getLastReplyUserId());
        verify(messages).insert(any(TicketMessage.class)); verify(service).updateById(ticket);
    }
    @Test void insertFailureEscapesWithoutReportingSuccessOrChangingTicketStatus() {
        when(messages.insert(any(TicketMessage.class))).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> service.sendMessage(17L, 9L, "ADMIN", "回复", null));
        verify(service, never()).updateById(any(Ticket.class)); assertEquals(0, ticket.getStatus());
    }
    @Test void ticketUpdateFailureEscapesAfterReplySoTransactionCanRollback() {
        doReturn(false).when(service).updateById(any(Ticket.class));
        assertThrows(IllegalStateException.class, () -> service.sendMessage(17L, 9L, "ADMIN", "回复", null));
        verify(messages).insert(any(TicketMessage.class));
    }
    @ParameterizedTest @NullSource @ValueSource(ints = {-1, 5, 99})
    void invalidStatusRejectedForBothStatusPathsBeforeLockOrWrite(Integer status) {
        assertThrows(IllegalArgumentException.class, () -> service.updateStatus(17L, status));
        assertThrows(IllegalArgumentException.class, () -> service.updateStatusWithNotify(17L, status, false, "备注"));
        verifyNoInteractions(tickets, messages, notifications, mail); verify(service, never()).updateById(any(Ticket.class));
    }
    @ParameterizedTest @ValueSource(ints = {3, 4})
    void remarkPersistsWithSessionActorAndSiteNotificationWhenMailIsUnchecked(int status) {
        service.updateStatusWithNotify(17L, status, false, "问题已经处理完成");
        var note = ArgumentCaptor.forClass(TicketMessage.class); verify(messages).insert(note.capture());
        assertEquals(17L, note.getValue().getTicketId()); assertEquals(9L, note.getValue().getSenderId());
        assertEquals("ADMIN", note.getValue().getSenderType()); assertEquals("处理备注：问题已经处理完成", note.getValue().getContent());
        assertFalse(note.getValue().getIsRead()); assertEquals(status, ticket.getStatus());
        verify(notifications).createMessage(eq("TICKET_RESOLVED"), anyString(), contains("问题已经处理完成"), eq("NORMAL"), eq("USER"), eq(7L));
        verifyNoInteractions(mail);
    }
    @Test void checkedMailChangesOnlyNotificationDeliveryAndKeepsRemark() throws Exception {
        service.updateStatusWithNotify(17L, 3, true, "处理完成");
        verify(messages).insert(any(TicketMessage.class));
        verify(mail).sendPlainText(eq("customer@example.test"), anyString(), contains("处理完成"));
    }
    @Test void notificationFailureDoesNotDiscardSavedStatusOrRemark() {
        when(notifications.createMessage(anyString(), anyString(), anyString(), anyString(), anyString(), anyLong()))
                .thenThrow(new IllegalStateException("injected notification failure"));
        assertDoesNotThrow(() -> service.updateStatusWithNotify(17L, 3, false, "必须保留的备注"));
        assertEquals(3, ticket.getStatus()); verify(service).updateById(ticket);
        var note = ArgumentCaptor.forClass(TicketMessage.class); verify(messages).insert(note.capture());
        assertEquals("处理备注：必须保留的备注", note.getValue().getContent());
    }
    @Test void statusAndRemarkSaveFailuresNeverReportSuccessOrNotify() {
        doReturn(false).when(service).updateById(any(Ticket.class));
        assertThrows(IllegalStateException.class, () -> service.updateStatusWithNotify(17L, 3, false, "备注"));
        verifyNoInteractions(messages, notifications, mail);
        doReturn(true).when(service).updateById(any(Ticket.class)); when(messages.insert(any(TicketMessage.class))).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> service.updateStatusWithNotify(17L, 3, false, "备注"));
        verifyNoInteractions(notifications, mail);
    }
    @Test void plainStatusAndAssignmentSaveFailuresAlsoEscapeInsteadOfReportingSuccess() {
        doReturn(false).when(service).updateById(any(Ticket.class));
        when(users.hasRole(9L, "ADMIN")).thenReturn(true);
        assertThrows(IllegalStateException.class, () -> service.updateStatus(17L, 1));
        assertThrows(IllegalStateException.class, () -> service.assignTicket(17L, 9L));
        verifyNoInteractions(messages, notifications, mail);
    }
    @Test void onlyOwnerCanCloseOrUrgeTicketAndEndedTicketCannotBeUrged() {
        assertThrows(IllegalArgumentException.class, () -> service.closeTicket(17L, 8L));
        assertThrows(IllegalArgumentException.class, () -> service.urgeTicket(17L, 8L));
        ticket.setStatus(4); assertThrows(IllegalStateException.class, () -> service.urgeTicket(17L, 7L));
        verifyNoInteractions(messages); verify(service, never()).updateById(any(Ticket.class));
    }

    @Test void missingInitialContentInsertEscapesBeforeUpdatingOrNotifying() {
        doReturn(true).when(service).save(any(Ticket.class));
        when(messages.insert(any(TicketMessage.class))).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> service.createTicket(7L, "测试工单", "GENERAL", 1, "问题描述"));
        verify(service, never()).updateById(any(Ticket.class));verifyNoInteractions(notifications, mail);
    }

    @Test void missingUrgeInsertNeverPublishesACacheLockOrCommitCallback() {
        TransactionSynchronizationManager.initSynchronization();
        when(urges.insert(any(TicketUrge.class))).thenReturn(0);
        assertThrows(IllegalStateException.class, () -> service.urgeTicket(17L, 7L));
        assertTrue(TransactionSynchronizationManager.getSynchronizations().isEmpty());verifyNoInteractions(redisValues);
    }

    @Test void committedUrgePublishesCacheOnlyAfterCommitAndRetainsItsDurableTimestamp() {
        TransactionSynchronizationManager.initSynchronization();
        service.urgeTicket(17L, 7L);
        verifyNoInteractions(redisValues);
        var saved = ArgumentCaptor.forClass(TicketUrge.class);verify(urges).insert(saved.capture());
        assertEquals(17L, saved.getValue().getTicketId());assertEquals(7L, saved.getValue().getUserId());assertNotNull(saved.getValue().getCreatedAt());
        assertEquals(1, TransactionSynchronizationManager.getSynchronizations().size());
        TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);
        verify(redisValues).set("ticket:urge:17:7", "1", 1, java.util.concurrent.TimeUnit.HOURS);
    }

    @Test void rolledBackUrgeCannotLeaveAOneHourCacheLock() {
        TransactionSynchronizationManager.initSynchronization();
        service.urgeTicket(17L, 7L);
        TransactionSynchronizationManager.getSynchronizations().forEach(sync -> sync.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
        verifyNoInteractions(redisValues);
    }

    @Test void recentPersistedUrgeBlocksRetryBeforeRedisCachePublication() {
        when(urges.selectCount(any(QueryWrapper.class))).thenReturn(1L);
        assertThrows(RuntimeException.class, () -> service.urgeTicket(17L, 7L));
        verify(urges, never()).insert(any(TicketUrge.class));verifyNoInteractions(redis, redisValues);
        var query = ArgumentCaptor.forClass(QueryWrapper.class);verify(urges).selectCount(query.capture());
        assertTrue(query.getValue().getSqlSegment().contains("created_at >="));
    }

    @Test void redisFailureAfterCommitCannotTurnAPersistedUrgeIntoAFailedOperation() {
        TransactionSynchronizationManager.initSynchronization();
        doThrow(new IllegalStateException("cache unavailable")).when(redisValues).set(anyString(), anyString(), anyLong(), any());
        service.urgeTicket(17L, 7L);
        assertDoesNotThrow(() -> TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit));
        verify(urges).insert(any(TicketUrge.class));
    }

    private void bindOAuthSessionActor() {
        User actor = new User(); actor.setId(9L); actor.setGithubId("42");
        var session = new MockHttpSession(); session.setAttribute("user", actor);
        var request = new MockHttpServletRequest(); request.setSession(session);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        var authorities = List.of(new SimpleGrantedAuthority("ROLE_SUPER_ADMIN"));
        var principal = new DefaultOAuth2User(authorities, Map.of("id", 42, "login", "operator"), "login");
        SecurityContextHolder.getContext().setAuthentication(new OAuth2AuthenticationToken(principal, authorities, "github"));
    }
}
