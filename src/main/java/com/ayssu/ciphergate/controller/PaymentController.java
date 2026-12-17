package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.common.Result;
import com.ayssu.ciphergate.config.EpayConfig;
import com.ayssu.ciphergate.entity.PaymentOrder;
import com.ayssu.ciphergate.entity.QuotaProduct;
import com.ayssu.ciphergate.entity.User;
import com.ayssu.ciphergate.service.EpayService;
import com.ayssu.ciphergate.service.PaymentOrderService;
import com.ayssu.ciphergate.service.QuotaProductService;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.Map;

@Slf4j
@RestController
@RequestMapping("/api/payment")
@RequiredArgsConstructor
@Tag(name = "支付管理", description = "用户端支付和订单接口")
public class PaymentController {

    private final PaymentOrderService paymentOrderService;
    private final EpayService epayService;
    private final EpayConfig epayConfig;
    private final QuotaProductService quotaProductService;

    @PostMapping("/create")
    @Operation(summary = "余额购买额度")
    public Result<Map<String, Object>> createOrder(
            @RequestParam Long productId,
            @RequestParam(defaultValue = "1") int quantity,
            @RequestHeader(value = "Idempotency-Key", required = false) String requestKey,
            HttpSession session) {
        User user = (User) session.getAttribute("user");
        if (user == null) {
            return Result.error(401, "未登录");
        }
        try {
            PaymentOrder order = paymentOrderService.createOrder(user.getId(), productId, quantity, requestKey);
            Map<String, Object> data = new HashMap<>();
            data.put("order", order);
            data.put("payUrl", null);
            return Result.success("购买成功", data);
        } catch (IllegalArgumentException e) {
            return Result.badRequest(e.getMessage());
        } catch (RuntimeException e) {
            if (java.util.Set.of("余额不足","商品不存在或已下架","支付系统未配置").contains(e.getMessage() == null ? "" : e.getMessage()))
                return Result.badRequest(e.getMessage());
            log.error("支付操作未能完成",e);
            return Result.error("支付操作未能完成，请查询订单状态后重试");
        }
    }

    @PostMapping("/recharge")
    @Operation(summary = "充值余额（易支付）")
    public Result<Map<String, Object>> recharge(
            @RequestParam Long amount,
            @RequestHeader(value = "Idempotency-Key", required = false) String requestKey,
            HttpSession session) {
        User user = (User) session.getAttribute("user");
        if (user == null) {
            return Result.error(401, "未登录");
        }
        try {
            PaymentOrder order = paymentOrderService.createRechargeOrder(user.getId(), amount, requestKey);
            String orderNo = order.getOrderNo();
            String payUrl = order.getPayUrl();
            Map<String, Object> data = new HashMap<>();
            data.put("orderNo", orderNo);
            data.put("payUrl", Integer.valueOf(1).equals(order.getStatus()) ? null : payUrl);
            data.put("status",order.getStatus());
            return Result.success(data);
        } catch (IllegalArgumentException e) {
            return Result.badRequest(e.getMessage());
        } catch (RuntimeException e) {
            if (java.util.Set.of("余额不足","商品不存在或已下架","支付系统未配置").contains(e.getMessage() == null ? "" : e.getMessage()))
                return Result.badRequest(e.getMessage());
            log.error("支付操作未能完成",e);
            return Result.error("支付操作未能完成，请查询订单状态后重试");
        }
    }

    @GetMapping("/orders")
    @Operation(summary = "我的订单列表")
    public Result<Page<PaymentOrder>> getMyOrders(
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int size,
            HttpSession session) {
        User user = (User) session.getAttribute("user");
        if (user == null) {
            return Result.error(401, "未登录");
        }
        return Result.success(paymentOrderService.getUserOrders(user.getId(), page, size));
    }

    @PostMapping("/orders/{orderNo}/pay")
    @Operation(summary = "继续支付本人未过期的余额充值订单")
    public Result<Map<String, String>> resumePayment(@PathVariable String orderNo, HttpSession session) {
        User user = (User) session.getAttribute("user");
        if (user == null) return Result.error(401, "未登录");
        try { return Result.success(Map.of("payUrl", paymentOrderService.resumeRecharge(user.getId(), orderNo))); }
        catch (IllegalArgumentException exception) { return Result.badRequest(exception.getMessage()); }
    }

    @GetMapping("/orders/{orderNo}")
    @Operation(summary = "订单详情")
    public Result<PaymentOrder> getOrderDetail(@PathVariable String orderNo, HttpSession session) {
        User user = (User) session.getAttribute("user");
        if (user == null) {
            return Result.error(401, "未登录");
        }
        PaymentOrder order = paymentOrderService.getByOrderNo(orderNo);
        if (order == null) {
            return Result.error("订单不存在");
        }
        if (!order.getUserId().equals(user.getId())) {
            return Result.error(403, "无权查看此订单");
        }
        return Result.success(order);
    }

    @RequestMapping(value = "/notify", method = {RequestMethod.GET, RequestMethod.POST})
    @Operation(summary = "易支付异步回调")
    public Result<String> paymentNotify(HttpServletRequest request) {
        Map<String, String> params = new HashMap<>();
        request.getParameterMap().forEach((key, values) -> {
            if (values.length > 0) params.put(key, values[0]);
        });

        log.info("收到支付异步通知");

        try {
            if (!epayService.verifyNotifySign(params)) {
                log.warn("回调签名验证失败");
                return Result.error("签名验证失败");
            }

            epayService.handleNotify(params);
            return Result.success("success");
        } catch (Exception e) {
            log.error("易支付回调处理异常", e);
            return Result.error("处理失败");
        }
    }

    @GetMapping("/return")
    @Operation(summary = "支付同步回调")
    public org.springframework.http.ResponseEntity<String> paymentReturn(HttpServletRequest request) {
        Map<String, String> params = new HashMap<>();
        request.getParameterMap().forEach((key, values) -> { if (values.length > 0) params.put(key, values[0]); });
        if (!epayService.verifyReturnSign(params))
            return org.springframework.http.ResponseEntity.badRequest().body("支付回调校验失败，请在订单页查询状态");
        try { epayService.handleReturn(params); }
        catch (RuntimeException exception) {
            log.warn("支付同步回调未完成，请查询订单状态", exception);
            return org.springframework.http.ResponseEntity.badRequest().body("支付状态待核对，请在订单页查询");
        }
        // The order page reads verified persisted status; a browser return alone is never proof of payment.
        java.net.URI location = java.net.URI.create("/user/orders");
        try {
            var configured = java.net.URI.create(epayConfig.getSuccessRedirectUrl());
            if ((!configured.isAbsolute() && configured.getRawAuthority() == null && configured.getPath().startsWith("/") && !configured.toString().startsWith("//"))
                    || (java.util.Set.of("https", "http").contains(configured.getScheme() == null ? "" : configured.getScheme())
                    && configured.getHost() != null && configured.getUserInfo() == null)) location = configured;
        } catch (RuntimeException ignored) { /* Invalid configuration falls back to our own order page. */ }
        return org.springframework.http.ResponseEntity.status(org.springframework.http.HttpStatus.SEE_OTHER).location(location).build();
    }
}
