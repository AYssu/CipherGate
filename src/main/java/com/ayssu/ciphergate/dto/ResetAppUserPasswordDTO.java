package com.ayssu.ciphergate.dto;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
public class ResetAppUserPasswordDTO {
    @NotBlank(message = "新密码不能为空")
    private String newPassword;
    private boolean notifyEmail;
}
