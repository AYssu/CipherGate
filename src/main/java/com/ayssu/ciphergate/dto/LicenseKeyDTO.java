package com.ayssu.ciphergate.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.Map;

/**
 * 卡密DTO
 */
@Data
@Schema(description = "卡密信息")
public class LicenseKeyDTO {
    private Integer keyLength;
    
    @Schema(description = "卡密ID")
    private Long id;
    
    @Schema(description = "所属应用ID", required = true)
    private Long appId;
    
    @Schema(description = "自定义卡密（支持中文、字母、数字和常用符号；1–5 字符作为前缀，6–64 字符为完整卡密；留空自动生成）", example = "MYKEY123")
    private String keyCode;
    
    @Schema(description = "卡密类型", required = true, example = "MONTH")
    private String keyType;
    
    @Schema(description = "时长数值", example = "1")
    private Integer durationValue;
    
    @Schema(description = "时长单位", example = "MONTH")
    private String durationUnit;

    @Schema(description = "到期时间（编辑时可直接修改）")
    private LocalDateTime expiresAt;
    
    @Schema(description = "使用次数限制(0=不限)", example = "0")
    private Integer useLimit;
    
    @Schema(description = "解绑次数限制(0=不限)", example = "0")
    private Integer unbindLimit;
    
    @Schema(description = "可使用时间段-开始")
    private Boolean clearUseTimeRange;

    private LocalTime useTimeStart;
    
    @Schema(description = "可使用时间段-结束")
    private LocalTime useTimeEnd;
    
    @Schema(description = "是否验证设备", example = "true")
    private Boolean deviceCheckEnabled;
    
    @Schema(description = "是否验证IP", example = "false")
    private Boolean ipCheckEnabled;
    
    @Schema(description = "备注")
    private String remark;
    
    @Schema(description = "核心标记数据")
    private String coreData;
    
    @Schema(description = "扩展元数据")
    private Map<String, Object> metadata;

    @Schema(description = "绑定设备标识（编辑时可修改/清空）")
    private String bindDeviceId;

    @Schema(description = "绑定IP（编辑时可修改/清空）")
    private String bindIp;
}
