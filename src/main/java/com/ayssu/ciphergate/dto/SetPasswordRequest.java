package com.ayssu.ciphergate.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 设置/修改密码请求（已登录用户）
 */
@Data
public class SetPasswordRequest {

    @NotBlank(message = "请输入邮箱验证码")
    @jakarta.validation.constraints.Pattern(regexp = "[0-9]{6}", message = "请输入六位邮箱验证码")
    private String emailCode;

    @NotBlank(message = "新密码不能为空")
    @Size(min = 6, max = 50, message = "密码长度须为6-50位")
    private String newPassword;
}
