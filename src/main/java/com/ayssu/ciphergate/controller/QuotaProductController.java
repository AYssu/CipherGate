package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.annotation.RequirePermission;
import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.entity.QuotaProduct;
import com.ayssu.ciphergate.service.QuotaProductService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@Slf4j
@RestController
@RequestMapping("/api/quota-products")
@RequiredArgsConstructor
@Tag(name = "额度商品管理", description = "超级管理员管理额度商品")
public class QuotaProductController {

    private final QuotaProductService quotaProductService;

    @org.springframework.beans.factory.annotation.Autowired
    private com.ayssu.ciphergate.mapper.MembershipLevelMapper membershipLevelMapper;

    @GetMapping
    @RequirePermission("QUOTA_PRODUCT_LIST")
    @Operation(summary = "获取额度商品列表")
    public Result<List<QuotaProduct>> getProducts() {
        return Result.success(quotaProductService.lambdaQuery().orderByAsc(QuotaProduct::getSortOrder).orderByAsc(QuotaProduct::getId).list());
    }

    /**
     * 获取额度商品列表（登录用户可用，用于购买）
     */
    @GetMapping("/public")
    @Operation(summary = "获取额度商品列表（登录用户可用）")
    public Result<List<QuotaProduct>> getProductsPublic() {
        return Result.success(quotaProductService.getActiveProducts());
    }

    @GetMapping("/{id}")
    @RequirePermission("QUOTA_PRODUCT_LIST")
    @Operation(summary = "获取额度商品详情")
    public Result<QuotaProduct> getProductById(@PathVariable Long id) {
        QuotaProduct product = quotaProductService.getById(id);
        if (product == null) {
            return Result.error("商品不存在");
        }
        return Result.success(product);
    }

    @PostMapping
    @RequirePermission("QUOTA_PRODUCT_CREATE")
    @Operation(summary = "创建额度商品")
    public Result<String> createProduct(@RequestBody QuotaProduct product) {
        validateProduct(product);
        product.setId(null);
        if (!quotaProductService.save(product)) throw new IllegalStateException("商品保存失败");
        return Result.success("创建成功");
    }

    @PutMapping("/{id}")
    @RequirePermission("QUOTA_PRODUCT_UPDATE")
    @Operation(summary = "更新额度商品")
    public Result<String> updateProduct(@PathVariable Long id, @RequestBody QuotaProduct product) {
        if (quotaProductService.getById(id) == null) return Result.notFound("商品不存在");
        validateProduct(product);
        product.setId(id);
        if (!quotaProductService.updateById(product)) throw new IllegalStateException("商品保存失败");
        return Result.success("更新成功");
    }

    @DeleteMapping("/{id}")
    @RequirePermission("QUOTA_PRODUCT_DELETE")
    @Operation(summary = "删除额度商品")
    public Result<String> deleteProduct(@PathVariable Long id) {
        if (!quotaProductService.removeById(id)) return Result.notFound("商品不存在");
        return Result.success("删除成功");
    }
    private void validateProduct(QuotaProduct product) {
        if (product == null || product.getProductCode() == null || !product.getProductCode().matches("[A-Za-z0-9_-]{1,50}"))
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "商品编码须为1-50位字母、数字、下划线或横线");
        if (product.getProductName() == null || product.getProductName().isBlank() || product.getProductName().length() > 100)
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "请填写商品名称（最多100字）");
        if (!java.util.Set.of("APP_QUOTA","LICENSE_QUOTA","USER_REGISTER_QUOTA","TRAFFIC_QUOTA","MEMBERSHIP").contains(product.getProductType() == null ? "" : product.getProductType()))
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "商品类型无效");
        if (product.getPrice() == null || product.getPrice() <= 0 || product.getPrice() > 9007199254740991L)
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "价格须为大于0的整数分");
        if (product.getQuotaValue() == null || product.getQuotaValue() <= 0 || product.getQuotaValue() > 9007199254740991L)
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "额度须为大于0的整数");
        if (product.getDescription() != null && product.getDescription().length() > 500) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "商品说明最多500字");
        if (product.getStatus() == null) product.setStatus(1);
        if (product.getStatus() != 0 && product.getStatus() != 1) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "商品状态无效");
        if ("MEMBERSHIP".equals(product.getProductType())) {
            var level = membershipLevelMapper.selectById(product.getQuotaValue());
            if (level == null || !Integer.valueOf(1).equals(level.getStatus())) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST, "请选择有效的会员等级");
        }
    }
}
