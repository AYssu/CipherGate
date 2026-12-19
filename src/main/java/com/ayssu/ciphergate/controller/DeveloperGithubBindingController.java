package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.service.DeveloperGithubBindingService;
import com.ayssu.ciphergate.util.IpUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/user/github-binding")
@RequiredArgsConstructor
public class DeveloperGithubBindingController {
    private final DeveloperGithubBindingService bindings;
    public record StartRequest(@NotBlank @Size(max=100) String currentPassword) { }
    @PostMapping("/start")
    public Result<java.util.Map<String,String>> start(@Valid @RequestBody StartRequest body, HttpServletRequest request) {
        var session = request.getSession(false);
        if (session == null || !(session.getAttribute("user") instanceof User user)) return Result.unauthorized("请先登录");
        return Result.success(java.util.Map.of("authorizationUrl", bindings.begin(user, body.currentPassword(), IpUtil.getIpAddr(request), session)));
    }
    @ExceptionHandler(IllegalArgumentException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public Result<Void> invalid(IllegalArgumentException ex) { return Result.badRequest(ex.getMessage()); }
}
