package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.mapper.DeveloperEmailIdentityMapper;
import com.ayssu.ciphergate.mapper.UserMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;

import java.util.Locale;

@Service
@RequiredArgsConstructor
public class DeveloperEmailIdentityService {
    private final DeveloperEmailIdentityMapper identities;
    private final UserMapper users;

    public static String normalize(String value) {
        String email = value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
        if (email.length() > 254 || !AppUserAdminNotificationService.validEmail(email))
            throw new IllegalArgumentException("请输入有效邮箱");
        return email;
    }

    public User find(String value) {
        Long id = identities.findUserId(normalize(value));
        User user = id == null ? null : users.selectById(id);
        // A display/profile edit must never silently change a verified login credential.
        return user != null && user.getEmailBoundAt() != null
                && user.getEmail() != null && normalize(value).equalsIgnoreCase(user.getEmail().trim()) ? user : null;
    }

    public String email(Long userId) { return identities.findEmail(userId); }

    public boolean available(String email, Long currentUserId) {
        Long owner = identities.findUserId(email);
        if (owner != null && !owner.equals(currentUserId)) return false;
        // Also reserve ambiguous verified legacy addresses; never choose a random account.
        var query = new LambdaQueryWrapper<User>().isNotNull(User::getEmailBoundAt)
                .apply("LOWER(TRIM(email)) = {0}", email);
        if (currentUserId != null) query.ne(User::getId, currentUserId);
        return users.selectCount(query) == 0;
    }

    /** Caller holds the user row lock and owns the surrounding credential transaction. */
    public void claim(Long userId, String email) {
        if (!available(email, userId)) throw new IllegalArgumentException("该邮箱已关联其他账号，请使用原账号登录");
        try {
            String previous=identities.findEmail(userId);
            if (previous == null) {
                if (identities.insert(userId,email) != 1) throw new IllegalStateException("邮箱登录身份保存失败，请重试");
            } else if (!previous.equals(email) && identities.update(userId,email) != 1) {
                throw new IllegalStateException("邮箱登录身份保存失败，请重试");
            }
        } catch (DuplicateKeyException ex) {
            throw new IllegalArgumentException("该邮箱已关联其他账号，请使用原账号登录");
        }
    }
}
