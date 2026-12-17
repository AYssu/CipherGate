package com.ayssu.ciphergate.service.impl;

import com.ayssu.ciphergate.entity.Ticket;
import com.ayssu.ciphergate.entity.TicketMessage;
import com.ayssu.ciphergate.entity.TicketUrge;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.TicketMapper;
import com.ayssu.ciphergate.mapper.TicketMessageMapper;
import com.ayssu.ciphergate.mapper.TicketUrgeMapper;
import com.ayssu.ciphergate.service.TicketService;
import com.ayssu.ciphergate.service.UserService;
import com.ayssu.ciphergate.service.SystemMessageService;
import com.ayssu.ciphergate.service.mail.SystemSmtpMailService;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;

@Slf4j
@Service
@RequiredArgsConstructor
public class TicketServiceImpl extends ServiceImpl<TicketMapper, Ticket> implements TicketService {

    @Autowired
    private TicketMapper ticketMapper;

    @Autowired
    private com.ayssu.ciphergate.mapper.UserMapper userMapper;

    @Autowired
    private TicketMessageMapper ticketMessageMapper;

    @Autowired
    private TicketUrgeMapper ticketUrgeMapper;

    @Autowired
    private StringRedisTemplate stringRedisTemplate;

    @Autowired
    private UserService userService;

    @Autowired
    private SystemMessageService systemMessageService;

    @Autowired
    private SystemSmtpMailService mailService;

    @Override
    @Transactional
    public Ticket createTicket(Long userId, String title, String category, Integer priority, String content) {
        if (title == null || title.isBlank() || title.length() > 200) throw new IllegalArgumentException("请填写有效的工单标题");
        if (content == null || content.isBlank() || content.length() > 10000) throw new IllegalArgumentException("请填写有效的工单内容（最多10000字）");
        if (priority == null || priority < 1 || priority > 3) throw new IllegalArgumentException("工单优先级无效");
        Ticket ticket = new Ticket();
        ticket.setTicketNo(generateTicketNo());
        ticket.setUserId(userId);
        ticket.setTitle(title);
        ticket.setCategory(category);
        ticket.setPriority(priority);
        ticket.setStatus(0);
        if (!save(ticket)) throw new IllegalStateException("工单保存失败");

        TicketMessage message = new TicketMessage();
        message.setTicketId(ticket.getId());
        message.setSenderId(userId);
        message.setSenderType("USER");
        message.setContent(content);
        message.setIsRead(false);
        if (ticketMessageMapper.insert(message) != 1) throw new IllegalStateException("工单内容保存失败");

        ticket.setLastReplyUserId(userId);
        ticket.setLastReplyAt(LocalDateTime.now());
        if (!updateById(ticket)) throw new IllegalStateException("工单状态保存失败");

        // 通知管理员
        notifyAdminsNewTicket(ticket, title, content, priority);

        log.info("工单创建成功: ticketNo={}, userId={}", ticket.getTicketNo(), userId);
        return ticket;
    }

    private void notifyAdminsNewTicket(Ticket ticket, String title, String content, Integer priority) {
        try {
            // 获取所有管理员用户
            List<User> admins = userService.getUsersByRole("ADMIN");
            List<User> superAdmins = userService.getUsersByRole("SUPER_ADMIN");
            admins.addAll(superAdmins);

            if (admins.isEmpty()) {
                log.warn("没有找到管理员用户，无法发送工单通知");
                return;
            }

            // 构建通知内容
            String priorityText = switch (priority != null ? priority : 1) {
                case 2 -> "【重要】";
                case 3 -> "【紧急】";
                default -> "";
            };
            String msgContent = String.format("%s新工单: %s\n工单号: %s\n内容: %s",
                    priorityText, title, ticket.getTicketNo(),
                    content != null && content.length() > 100 ? content.substring(0, 100) + "..." : content);

            // 发送系统消息给每个管理员
            for (User admin : admins) {
                systemMessageService.createMessage(
                        "TICKET_NOTIFICATION",
                        "新工单通知 - " + title,
                        msgContent,
                        priority != null && priority >= 2 ? "URGENT" : "NORMAL",
                        "USER",
                        admin.getId()
                );
            }

            // 重要/紧急工单发送邮件通知
            if (priority != null && priority >= 2) {
                String priorityLabel = priority == 3 ? "紧急" : "重要";
                String emailSubject = String.format("[工单通知] %s工单: %s", priorityLabel, title);
                String emailContent = String.format(
                        "您收到一个新的%s工单：\n\n" +
                        "工单号：%s\n" +
                        "标题：%s\n" +
                        "内容：%s\n\n" +
                        "请及时处理。",
                        priorityLabel,
                        ticket.getTicketNo(),
                        title,
                        content
                );

                for (User admin : admins) {
                    if (admin.getEmail() != null && !admin.getEmail().isEmpty()) {
                        try {
                            mailService.sendPlainText(admin.getEmail(), emailSubject, emailContent);
                            log.info("工单邮件通知已发送: admin={}, ticketNo={}", admin.getLogin(), ticket.getTicketNo());
                        } catch (Exception e) {
                            log.error("发送工单邮件通知失败: admin={}, error={}", admin.getLogin(), e.getMessage());
                        }
                    }
                }
            }

            log.info("工单通知已发送: ticketNo={}, adminCount={}", ticket.getTicketNo(), admins.size());
        } catch (Exception e) {
            log.error("发送工单通知失败: ticketNo={}, error={}", ticket.getTicketNo(), e.getMessage());
        }
    }

    @Override
    public Page<Ticket> getUserTickets(Long userId, int page, int size) { return getUserTickets(userId,page,size,null); }

    @Override
    public Page<Ticket> getUserTickets(Long userId, int page, int size, Integer status) {
        if (status != null) requireStatus(status);
        return lambdaQuery().eq(Ticket::getUserId,userId).eq(status != null, Ticket::getStatus,status)
                .orderByDesc(Ticket::getCreatedAt).page(com.ayssu.ciphergate.util.IdPageQuery.page(page,size));
    }

    @Override
    public Page<Ticket> getAllTickets(int page, int size, Integer status, Integer priority) {
        if (status != null) requireStatus(status);
        var query = lambdaQuery();
        if (status != null) {
            query.eq(Ticket::getStatus, status);
        }
        if (priority != null) {
            query.eq(Ticket::getPriority, priority);
        }
        Page<Ticket> result = query.orderByDesc(Ticket::getCreatedAt).page(com.ayssu.ciphergate.util.IdPageQuery.page(page,size));
        fillUserIdentity(result.getRecords());
        return result;
    }

    @Override
    public Ticket getTicketByNo(String ticketNo) {
        Ticket ticket = lambdaQuery().eq(Ticket::getTicketNo, ticketNo).one();
        if (ticket != null) fillUserIdentity(java.util.List.of(ticket));
        return ticket;
    }

    @Override
    public List<TicketMessage> getMessages(Long ticketId) {
        return ticketMessageMapper.selectList(
                new QueryWrapper<TicketMessage>()
                        .eq("ticket_id", ticketId)
                        .orderByAsc("created_at"));
    }

    @Override
    @Transactional
    public TicketMessage sendMessage(Long ticketId, Long senderId, String senderType, String content, String imageUrls) {
        Ticket ticket = lockedTicket(ticketId);
        if (ticket.getStatus() == null || ticket.getStatus() >= 3) throw new IllegalStateException("工单已结束，不能继续回复");
        if (!"USER".equals(senderType) && !"ADMIN".equals(senderType)) throw new IllegalArgumentException("回复身份无效");
        if ("USER".equals(senderType) && !java.util.Objects.equals(ticket.getUserId(),senderId)) throw new IllegalArgumentException("无权回复此工单");
        if ((content == null || content.isBlank()) && (imageUrls == null || imageUrls.isBlank())) throw new IllegalArgumentException("回复内容不能为空");
        if (content != null && content.length() > 10000) throw new IllegalArgumentException("回复内容最多10000字");
        TicketMessage message = new TicketMessage();
        message.setTicketId(ticketId);
        message.setSenderId(senderId);
        message.setSenderType(senderType);
        message.setContent(content);
        message.setImageUrls(imageUrls);
        message.setIsRead(false);
        if (ticketMessageMapper.insert(message) != 1) throw new IllegalStateException("回复保存失败");

        if (ticket != null) {
            ticket.setLastReplyUserId(senderId);
            ticket.setLastReplyAt(LocalDateTime.now());
            if ("ADMIN".equals(senderType) && ticket.getStatus() == 0) {
                ticket.setStatus(1);
            }
            if ("USER".equals(senderType) && ticket.getStatus() == 1) {
                ticket.setStatus(2);
            }
            if (!updateById(ticket)) throw new IllegalStateException("工单状态保存失败");
        }

        return message;
    }

    @Override
    @Transactional
    public void closeTicket(Long ticketId, Long userId) {
        Ticket ticket = lockedTicket(ticketId);
        if (ticket == null) {
            throw new RuntimeException("工单不存在");
        }
        if (!java.util.Objects.equals(ticket.getUserId(),userId)) throw new IllegalArgumentException("无权关闭此工单");
        ticket.setStatus(4);
        if (!updateById(ticket)) throw new IllegalStateException("工单关闭失败");
    }

    @Override
    @Transactional
    public void urgeTicket(Long ticketId, Long userId) {
        Ticket ticket = lockedTicket(ticketId);
        if (!java.util.Objects.equals(ticket.getUserId(),userId)) throw new IllegalArgumentException("无权催办此工单");
        if (ticket.getStatus() == null || ticket.getStatus() >= 3) throw new IllegalStateException("工单已结束，无需催办");
        // The ticket row lock serializes this durable check, including the commit -> Redis callback gap.
        if (ticketUrgeMapper.selectCount(new QueryWrapper<TicketUrge>()
                .eq("ticket_id", ticketId).eq("user_id", userId)
                .ge("created_at", LocalDateTime.now().minusHours(1))) > 0) {
            throw new RuntimeException("催办过于频繁，请1小时后再试");
        }
        String redisKey = "ticket:urge:" + ticketId + ":" + userId;
        Boolean exists = stringRedisTemplate.hasKey(redisKey);
        if (Boolean.TRUE.equals(exists)) {
            throw new RuntimeException("催办过于频繁，请1小时后再试");
        }

        TicketUrge urge = new TicketUrge();
        urge.setTicketId(ticketId);
        urge.setUserId(userId);
        urge.setCreatedAt(LocalDateTime.now());
        if (ticketUrgeMapper.insert(urge) != 1) throw new IllegalStateException("工单催办保存失败");

        Runnable cacheCommittedUrge = () -> {
            try { stringRedisTemplate.opsForValue().set(redisKey, "1", 1, TimeUnit.HOURS); }
            catch (RuntimeException failure) { log.warn("工单催办已保存，缓存更新失败: ticketId={}", ticketId, failure); }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override public void afterCommit() { cacheCommittedUrge.run(); }
            });
        } else cacheCommittedUrge.run();

        log.info("工单催办: ticketId={}, userId={}", ticketId, userId);
    }

    @Override
    @Transactional
    public void assignTicket(Long ticketId, Long adminId) {
        Ticket ticket = lockedTicket(ticketId);
        if (ticket == null) {
            throw new RuntimeException("工单不存在");
        }
        if (ticket.getStatus() == null || ticket.getStatus() >= 3) throw new IllegalStateException("工单已结束，不能分配");
        if (adminId == null || !userService.hasRole(adminId,"ADMIN") && !userService.hasRole(adminId,"SUPER_ADMIN")) throw new IllegalArgumentException("请选择有效的管理员");
        ticket.setAssignedTo(adminId);
        ticket.setStatus(1);
        if (!updateById(ticket)) throw new IllegalStateException("工单状态保存失败");
    }

    @Override
    @Transactional
    public void updateStatus(Long ticketId, Integer status) {
        requireStatus(status);
        Ticket ticket = lockedTicket(ticketId);
        if (ticket == null) {
            throw new RuntimeException("工单不存在");
        }
        ticket.setStatus(status);
        if (!updateById(ticket)) throw new IllegalStateException("工单状态保存失败");
    }

    @Override
    @Transactional
    public void updateStatusWithNotify(Long ticketId, Integer status, boolean sendEmail, String remark) {
        requireStatus(status);
        if (remark != null && remark.length() > 10000) throw new IllegalArgumentException("处理备注最多10000字");
        Ticket ticket = lockedTicket(ticketId);
        if (ticket == null) {
            throw new RuntimeException("工单不存在");
        }

        ticket.setStatus(status);
        if (!updateById(ticket)) throw new IllegalStateException("工单状态保存失败");
        if (remark != null && !remark.isBlank()) {
            var note = new TicketMessage(); note.setTicketId(ticketId); note.setSenderType("ADMIN");
            var actor = com.ayssu.ciphergate.util.AuthUtils.getCurrentUser();
            note.setSenderId(actor != null ? actor.getId() : ticket.getAssignedTo());
            if (note.getSenderId() == null) throw new IllegalArgumentException("处理人身份无效");
            note.setContent("处理备注：" + remark); note.setIsRead(false);
            if (ticketMessageMapper.insert(note) != 1) throw new IllegalStateException("工单备注保存失败");
        }

        // 状态变更为已解决(3)或已关闭(4)时通知用户
        if (status != null && (status == 3 || status == 4) && ticket.getUserId() != null) {
            notifyUserTicketResolved(ticket, status, sendEmail, remark);
        }
    }

    private void notifyUserTicketResolved(Ticket ticket, Integer status, boolean sendEmail, String remark) {
        try {
            User ticketUser = userService.getById(ticket.getUserId());
            if (ticketUser == null) {
                log.warn("工单用户不存在: userId={}", ticket.getUserId());
                return;
            }

            String statusText = status == 3 ? "已解决" : "已关闭";
            String msgContent = String.format("您的工单 %s：%s\n工单号：%s",
                    statusText, ticket.getTitle(), ticket.getTicketNo());
            if (remark != null && !remark.isEmpty()) {
                msgContent += "\n处理备注：" + remark;
            }

            // 发送系统消息给用户
            systemMessageService.createMessage(
                    "TICKET_RESOLVED",
                    "工单" + statusText + " - " + ticket.getTitle(),
                    msgContent,
                    "NORMAL",
                    "USER",
                    ticketUser.getId()
            );

            // 如果管理员选择发送邮件
            if (sendEmail && ticketUser.getEmail() != null && !ticketUser.getEmail().isEmpty()) {
                String emailSubject = String.format("[工单通知] 您的工单%s：%s", statusText, ticket.getTitle());
                String emailContent = String.format(
                        "您好 %s，\n\n" +
                        "您的工单已%s：\n\n" +
                        "工单号：%s\n" +
                        "标题：%s\n",
                        ticketUser.getName() != null ? ticketUser.getName() : ticketUser.getLogin(),
                        statusText,
                        ticket.getTicketNo(),
                        ticket.getTitle()
                );
                if (remark != null && !remark.isEmpty()) {
                    emailContent += "处理备注：" + remark + "\n";
                }
                emailContent += "\n如有问题请随时联系我们。\n\n此致";

                try {
                    mailService.sendPlainText(ticketUser.getEmail(), emailSubject, emailContent);
                    log.info("工单解决邮件通知已发送: user={}, ticketNo={}", ticketUser.getLogin(), ticket.getTicketNo());
                } catch (Exception e) {
                    log.error("发送工单解决邮件失败: user={}, error={}", ticketUser.getLogin(), e.getMessage());
                }
            }

            log.info("工单状态通知已发送: ticketNo={}, status={}, userId={}", ticket.getTicketNo(), status, ticket.getUserId());
        } catch (Exception e) {
            log.error("发送工单状态通知失败: ticketNo={}, error={}", ticket.getTicketNo(), e.getMessage());
        }
    }

    private void fillUserIdentity(List<Ticket> tickets) {
        var ids = tickets.stream().map(Ticket::getUserId).filter(java.util.Objects::nonNull).collect(java.util.stream.Collectors.toSet());
        if (ids.isEmpty()) return;
        var users = userMapper.selectList(new QueryWrapper<User>().select("id","login","name","email").in("id",ids))
                .stream().collect(java.util.stream.Collectors.toMap(User::getId, user -> user));
        for (Ticket ticket : tickets) {
            User user = users.get(ticket.getUserId());
            if (user != null) { ticket.setUserName(user.getName()); ticket.setUserLogin(user.getLogin()); ticket.setUserEmail(user.getEmail()); }
        }
    }

    private Ticket lockedTicket(Long id) {
        Ticket ticket = ticketMapper.selectOne(new QueryWrapper<Ticket>().eq("id",id).last("FOR UPDATE"));
        if (ticket == null) throw new IllegalArgumentException("工单不存在");
        return ticket;
    }
    private static void requireStatus(Integer status) {
        if (status == null || status < 0 || status > 4) throw new IllegalArgumentException("工单状态无效");
    }

    private String generateTicketNo() {
        return "TK" + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMddHHmmss"))
                + String.format("%04d", ThreadLocalRandom.current().nextInt(10000));
    }
}
