package com.ayssu.ciphergate.config;

import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.service.ActivityLogService;
import com.ayssu.ciphergate.service.UserService;
import com.ayssu.ciphergate.service.SystemConfigService;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.web.authentication.SimpleUrlAuthenticationSuccessHandler;
import org.springframework.stereotype.Component;

import java.io.IOException;

import com.ayssu.ciphergate.util.IpUtil;
@Slf4j
@Component
@RequiredArgsConstructor
public class OAuth2LoginSuccessHandler extends SimpleUrlAuthenticationSuccessHandler {
    
    private final UserService userService;
    private final SystemConfigService systemConfigService;
    private final ActivityLogService activityLogService;
    
    @Override
    public void onAuthenticationSuccess(HttpServletRequest request, HttpServletResponse response,
                                      Authentication authentication) throws IOException, ServletException {
        
        OAuth2User oauth2User = (OAuth2User) authentication.getPrincipal();
        
        // 保存或更新用户信息到数据库
        Object githubId = oauth2User.getAttribute("id");
        User user = userService.getUserByGithubId(githubId == null ? null : githubId.toString());
        if (user == null) throw new ServletException("OAuth account was not persisted");
        log.info("保存/更新用户信息: {}", user);

        // Session 中保存包含角色和权限的完整用户，供业务接口统一读取。
        User sessionUser = userService.getUserWithRolesAndPermissions(user.getId());
        if (sessionUser == null) {
            sessionUser = user;
        }

        // 将用户信息存储到 Session 中
        HttpSession session = request.getSession();
        session.setAttribute("user", sessionUser);
        session.setAttribute("githubUser", oauth2User.getAttributes());
        session.removeAttribute("passwordAuth");
        
        // 设置 Session 最大不活跃时间（7天）
        session.setMaxInactiveInterval(7 * 24 * 60 * 60);
        
        // 记录登录日志
        try {
            String ipAddress = getClientIpAddress(request);
            String userAgent = request.getHeader("User-Agent");
            activityLogService.log(
                user.getId(),
                user.getName(),
                "LOGIN",
                "AUTHENTICATION",
                "执行了登录操作",
                ipAddress,
                userAgent,
                "SUCCESS"
            );
        } catch (Exception e) {
            log.error("记录登录日志失败: {}", e.getMessage());
        }
        
        // 重定向到前端（从配置中获取前端地址）
        String frontendUrl = systemConfigService.getFrontendUrl();
        if ("linked".equals(session.getAttribute(com.ayssu.ciphergate.service.DeveloperGithubBindingService.RESULT))) {
            session.removeAttribute(com.ayssu.ciphergate.service.DeveloperGithubBindingService.RESULT);
            frontendUrl = java.net.URI.create(frontendUrl).resolve("/profile?github=linked").toString();
        }
        log.info("重定向到前端: {}", frontendUrl);
        if (sessionUser.isEmailBindingRequired()) {
            java.net.URI origin = java.net.URI.create(frontendUrl);
            frontendUrl = origin.resolve("/bind-email").toString();
        }
        getRedirectStrategy().sendRedirect(request, response, frontendUrl);
    }
    
    /**
     * 获取客户端IP地址
     */
    private String getClientIpAddress(HttpServletRequest request) {
        return IpUtil.getIpAddr(request);
    }
}
