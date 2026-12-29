package com.ayssu.ciphergate.entity;

import com.baomidou.mybatisplus.annotation.*;
import com.baomidou.mybatisplus.extension.handlers.JacksonTypeHandler;
import lombok.Data;

import java.io.Serializable;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Map;

/**
 * 应用实体类
 */
@Data
@TableName(value = "application", autoResultMap = true)
public class Application implements Serializable {
    
    private static final long serialVersionUID = 1L;
    
    @TableId(type = IdType.AUTO)
    private Long id;
    
    /**
     * 所属用户ID
     */
    private Long ownerId;
    
    /**
     * 应用名称
     */
    private String appName;
    
    /**
     * API密钥
     */
    private String appKey;
    
    /**
     * API密钥(加密存储)
     */
    private String appSecret;
    
    /**
     * 应用描述
     */
    private String description;

    private String registrationEmailDomains;
    
    /**
     * 应用公告
     */
    private String notice;
    
    /**
     * 更新公告
     */
    private String updateNotice;
    
    /**
     * 更新文件存储Key(MinIO)
     */
    private String updateFileStorageKey;
    
    /**
     * 应用分类
     */
    private String category;
    
    /**
     * 标签(逗号分隔)
     */
    private String tags;
    
    /**
     * 应用图标
     */
    private String iconUrl;
    
    /**
     * 业务模式: 1=付费, 2=免费, 3=试用+付费
     */
    private Integer businessModel;
    
    /**
     * 状态: 1=正常, 2=维护, 3=停用
     */
    private Integer status;
    
    /**
     * 加密插件标识
     */
    private String encryptionPlugin;
    
    /**
     * 加密配置参数(JSON)
     */
    @TableField(typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> encryptionConfig;
    
    /**
     * 功能开关配置(JSON)
     */
    @TableField(typeHandler = JacksonTypeHandler.class)
    private Map<String, Object> features;
    
    /**
     * 流量限制(字节)
     */
    private Long trafficLimit;
    
    /**
     * 已使用流量
     */
    private Long trafficUsed;
    
    /**
     * 当前版本号
     */
    private String currentVersion;
    
    /**
     * 最低支持版本
     */
    private String minVersion;

    /**
     * 解绑扣时模式：NONE（默认）、PERCENT（按剩余时长百分比）、HOURS（固定扣小时）
     */
    private String unbindTimeDeductMode;

    /**
     * 扣时数值：PERCENT 为 0–100；HOURS 为小时数（可小数）；NONE 时忽略
     */
    private BigDecimal unbindTimeDeductValue;

    /**
     * 解绑冷却时间（小时）：0 表示不限制；仅影响三方换绑接口。
     */
    private Integer unbindCooldownHours;

    @com.fasterxml.jackson.annotation.JsonIgnore
    private String cardRelayIps;

    /**
     * 终端用户门户支付功能是否开启
     */
    private Boolean portalPaymentEnabled;

    /**
     * 支付成功后跳转地址
     */
    private String portalReturnUrl;

    /**
     * 创建时间
     */
    private LocalDateTime createdAt;
    
    /**
     * 更新时间
     */
    private LocalDateTime updatedAt;
    
    /**
     * 逻辑删除: 0=未删除, 1=已删除
     */
    @TableLogic
    private Integer deleted;
    
    /**
     * 所属用户名称（非数据库字段）
     */
    @TableField(exist = false)
    private String ownerName;
}
