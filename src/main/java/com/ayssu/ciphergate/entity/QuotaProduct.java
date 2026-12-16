package com.ayssu.ciphergate.entity;

import com.baomidou.mybatisplus.annotation.*;
import lombok.Data;

import java.io.Serializable;
import java.time.LocalDateTime;

@Data
@TableName("quota_product")
public class QuotaProduct implements Serializable {

    private static final long serialVersionUID = 1L;

    @TableId(type = IdType.AUTO)
    private Long id;

    private String productCode;
    private String productName;
    private String productType;
    private Long quotaValue;
    private Long price;
    private String description;
    private Integer sortOrder;
    private Integer status;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
    // JsonSetter is shared by Jackson 2/3; databind-specific Jackson 2 annotations
    // alone do not validate Spring Boot 4's HTTP converter.
    @com.fasterxml.jackson.annotation.JsonSetter("price")
    public void readPrice(java.math.BigDecimal value) { price = value == null ? null : value.longValueExact(); }

    @com.fasterxml.jackson.annotation.JsonSetter("quotaValue")
    public void readQuotaValue(java.math.BigDecimal value) { quotaValue = value == null ? null : value.longValueExact(); }

}
