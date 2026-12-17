package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.mapper.AppUserMapper;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.portal.entity.ApplicationEpayConfig;
import com.ayssu.ciphergate.portal.entity.PortalPaymentOrder;
import com.ayssu.ciphergate.portal.entity.PortalPricingPlan;
import com.ayssu.ciphergate.portal.mapper.ApplicationEpayConfigMapper;
import com.ayssu.ciphergate.portal.mapper.PortalPaymentOrderMapper;
import com.ayssu.ciphergate.portal.mapper.PortalPricingPlanMapper;
import com.ayssu.ciphergate.portal.service.PortalPaymentService;
import com.ayssu.ciphergate.util.SkPaymentGateway;
import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class PortalPaymentResumeTest {
    private PortalPaymentOrderMapper orders;
    private PortalPricingPlanMapper plans;
    private ApplicationEpayConfigMapper configs;
    private ApplicationMapper apps;
    private AppUserMapper users;
    private SystemConfigService settings;
    private PortalPaymentService service;
    private PortalPaymentOrder order;
    private PortalPricingPlan plan;
    private ApplicationEpayConfig config;

    @BeforeAll static void metadata() {
        MybatisConfiguration configuration = new MybatisConfiguration();
        for (Class<?> type : new Class<?>[]{PortalPaymentOrder.class, PortalPricingPlan.class, ApplicationEpayConfig.class}) {
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(configuration, "portal-resume-test"), type);
        }
    }

    @BeforeEach @SuppressWarnings("unchecked") void setup() {
        orders = mock(PortalPaymentOrderMapper.class);
        plans = mock(PortalPricingPlanMapper.class);
        configs = mock(ApplicationEpayConfigMapper.class);
        apps = mock(ApplicationMapper.class);
        users = mock(AppUserMapper.class);
        settings = mock(SystemConfigService.class);
        service = new PortalPaymentService(orders, plans, configs, apps, users, settings);
        order = new PortalPaymentOrder();
        order.setId(1L); order.setOrderNo("ORIGINAL-01"); order.setAppUserId(7L); order.setAppId(10L); order.setPlanId(40L);
        order.setPlanName("月会员"); order.setDurationDays(30); order.setAmountFen(2900L); order.setPaymentChannel("alipay");
        order.setStatus(0); order.setStockReserved(true); order.setCreatedAt(LocalDateTime.now().minusMinutes(1));
        order.setPayUrl("https://payment.example.test/checkout/original");
        plan = new PortalPricingPlan(); plan.setId(40L); plan.setAppId(10L); plan.setStockRemaining(2);
        config = new ApplicationEpayConfig(); config.setAppId(10L); config.setEnabled(true);
        config.setEpayPid("merchant-001"); config.setEpayKey("test-secret"); config.setEpayUrl("https://payment.example.test");
        Application app = new Application(); app.setId(10L); app.setPortalPaymentEnabled(true);
        when(orders.selectOne(any(Wrapper.class))).thenReturn(order);
        when(orders.selectForUpdate(1L)).thenReturn(order);
        when(plans.selectForUpdate(40L)).thenReturn(plan);
        when(apps.selectById(10L)).thenReturn(app);
        when(configs.selectOne(any(Wrapper.class))).thenReturn(config);
        when(settings.getConfigValue("payment.portal.notify.url", "")).thenReturn("https://app.example.test/api/portal/payment/notify");
        when(settings.getConfigValue("payment.portal.return.url", "")).thenReturn("https://app.example.test/api/portal/payment/return");
    }

    @Test @SuppressWarnings("unchecked") void existingCheckoutPreservesEverySnapshotFieldAndNeverReservesOrContactsGateway() {
        PortalPaymentOrder before = copyOrder();
        try (var gateway = mockStatic(SkPaymentGateway.class)) {
            assertEquals(order.getPayUrl(), service.resumePayment(7L, 10L, "ORIGINAL-01"));
            gateway.verifyNoInteractions();
        }
        assertEquals(before, order);
        ArgumentCaptor<Wrapper<PortalPaymentOrder>> query = ArgumentCaptor.forClass(Wrapper.class);
        verify(orders).selectOne(query.capture());
        assertTrue(query.getValue().getSqlSegment().contains("app_user_id"));
        assertTrue(query.getValue().getSqlSegment().contains("app_id"));
        assertTrue(query.getValue().getSqlSegment().contains("order_no"));
        verify(orders, never()).insert(any(PortalPaymentOrder.class));
        verify(orders, never()).update(any(), any(Wrapper.class));
        verify(plans, never()).reserveStock(anyLong());
        verify(plans, never()).releaseStock(anyLong());
        verifyNoInteractions(users, settings);
        var locking = inOrder(plans, orders);
        locking.verify(orders).selectOne(any(Wrapper.class));
        locking.verify(plans).selectForUpdate(40L);
        locking.verify(orders).selectForUpdate(1L);
    }

    @Test void nullIdentityOrMissingOrderCannotReachInventoryOrGateway() {
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(null, 10L, "ORIGINAL-01"));
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, null, "ORIGINAL-01"));
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, " "));
        verifyNoInteractions(orders, plans, configs, apps);
        when(orders.selectOne(any())).thenReturn(null);
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "missing"));
        verifyNoInteractions(plans, configs, apps);
    }

    @Test void lockedOrderRechecksUserApplicationAndOrderNumber() {
        order.setAppUserId(8L);
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        order.setAppUserId(7L); order.setAppId(11L);
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        order.setAppId(10L); order.setOrderNo("OTHER");
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        verifyNoInteractions(configs, apps);
    }

    @ParameterizedTest @ValueSource(ints = {1, 2, 3, 4}) void nonPendingStatusesCannotResume(int status) {
        order.setStatus(status);
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        verifyNoInteractions(configs, apps);
    }

    @ParameterizedTest @ValueSource(ints = {30, 31}) void thirtyMinuteBoundaryAndExpiredOrdersCannotResume(int minutes) {
        order.setCreatedAt(LocalDateTime.now().minusMinutes(minutes));
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        verifyNoInteractions(configs, apps);
    }

    @Test void missingDateOrReservationNeverReopensAnInventoryReleasedOrder() {
        order.setCreatedAt(null);
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        order.setCreatedAt(LocalDateTime.now()); order.setStockReserved(false);
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        order.setStockReserved(true); when(plans.selectForUpdate(40L)).thenReturn(null);
        assertThrows(IllegalStateException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        verify(plans, never()).reserveStock(anyLong());
    }

    @Test void disabledApplicationMissingConfigOrInvalidAmountCannotResume() {
        Application app = new Application(); app.setPortalPaymentEnabled(false);
        when(apps.selectById(10L)).thenReturn(app);
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        app.setPortalPaymentEnabled(true); when(configs.selectOne(any())).thenReturn(null);
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        when(configs.selectOne(any())).thenReturn(config); order.setAmountFen(0L);
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
    }

    @ParameterizedTest @ValueSource(strings = {"", "   "}) void invalidMerchantCredentialsCannotReuseAFormerCheckout(String invalid) {
        config.setEpayPid(invalid);
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        config.setEpayPid("merchant-001"); config.setEpayKey(invalid);
        assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
    }

    @ParameterizedTest @ValueSource(strings = {"javascript:alert(1)", "//payment.example.test/checkout", "https://alice:secret@payment.example.test/checkout", "file:///tmp/a", "https:///missing-host"})
    void storedUnsafeCheckoutIsRejectedWithoutCreatingAnotherOrder(String checkout) {
        order.setPayUrl(checkout);
        try (var gateway = mockStatic(SkPaymentGateway.class)) {
            assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
            gateway.verifyNoInteractions();
        }
        verify(plans, never()).reserveStock(anyLong());
        verify(orders, never()).insert(any(PortalPaymentOrder.class));
    }

    @Test @SuppressWarnings("unchecked") void missingCheckoutReusesOriginalMerchantOrderAndOnlyPersistsTheResultingUrl() {
        order.setPayUrl(null);
        PortalPaymentOrder before = copyOrder();
        when(orders.update(isNull(), any(Wrapper.class))).thenReturn(1);
        try (var gateway = mockStatic(SkPaymentGateway.class)) {
            gateway.when(() -> SkPaymentGateway.createCheckout(eq(config.getEpayUrl()), anyMap(), eq(config.getEpayKey())))
                    .thenAnswer(call -> {
                        Map<String, String> fields = call.getArgument(1);
                        assertEquals("ORIGINAL-01", fields.get("out_trade_no"));
                        assertEquals("merchant-001", fields.get("pid"));
                        assertEquals("29.00", fields.get("money"));
                        assertEquals("月会员", fields.get("name"));
                        assertEquals("https://app.example.test/api/portal/payment/notify", fields.get("notify_url"));
                        return "https://payment.example.test/checkout/original";
                    });
            assertEquals("https://payment.example.test/checkout/original", service.resumePayment(7L, 10L, "ORIGINAL-01"));
            gateway.verify(() -> SkPaymentGateway.createCheckout(eq(config.getEpayUrl()), anyMap(), eq(config.getEpayKey())), times(1));
        }
        assertEquals(before, order);
        ArgumentCaptor<Wrapper<PortalPaymentOrder>> update = ArgumentCaptor.forClass(Wrapper.class);
        verify(orders).update(isNull(), update.capture());
        assertTrue(update.getValue().getSqlSegment().contains("status"));
        verify(plans, never()).reserveStock(anyLong());
        verify(plans, never()).releaseStock(anyLong());
        verify(orders, never()).insert(any(PortalPaymentOrder.class));
        verifyNoInteractions(users);
    }

    @Test @SuppressWarnings("unchecked") void invalidRemoteUrlOrFailedPersistenceCannotReportCheckoutSuccess() {
        order.setPayUrl(null);
        try (var gateway = mockStatic(SkPaymentGateway.class)) {
            gateway.when(() -> SkPaymentGateway.createCheckout(anyString(), anyMap(), anyString())).thenReturn("javascript:bad()");
            assertThrows(IllegalArgumentException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
            verify(orders, never()).update(any(), any(Wrapper.class));
            gateway.when(() -> SkPaymentGateway.createCheckout(anyString(), anyMap(), anyString())).thenReturn("https://payment.example.test/checkout/original");
            when(orders.update(isNull(), any(Wrapper.class))).thenReturn(0);
            assertThrows(IllegalStateException.class, () -> service.resumePayment(7L, 10L, "ORIGINAL-01"));
        }
    }

    @Test void applicationCallbacksTakePriorityWhenResumingTheOriginalOrder() {
        config.setNotifyUrl("https://merchant.example.test/custom-notify");
        config.setReturnUrl("https://merchant.example.test/custom-return");
        assertResumedCallbacks(config.getNotifyUrl(), config.getReturnUrl());
        verifyNoInteractions(settings);
    }

    @ParameterizedTest @ValueSource(strings = {"", "   ", "\t"})
    void blankApplicationCallbacksFallBackToSystemConfiguration(String blank) {
        config.setNotifyUrl(blank); config.setReturnUrl(blank);
        assertResumedCallbacks("https://app.example.test/api/portal/payment/notify", "https://app.example.test/api/portal/payment/return");
        verify(settings).getConfigValue("payment.portal.notify.url", "");
        verify(settings).getConfigValue("payment.portal.return.url", "");
    }

    @Test void callbackFallbackIsIndependentForEachField() {
        config.setNotifyUrl("https://merchant.example.test/custom-notify"); config.setReturnUrl(null);
        assertResumedCallbacks(config.getNotifyUrl(), "https://app.example.test/api/portal/payment/return");
        verify(settings, never()).getConfigValue("payment.portal.notify.url", "");
        verify(settings).getConfigValue("payment.portal.return.url", "");
    }

    private void assertResumedCallbacks(String notifyUrl, String returnUrl) {
        order.setPayUrl(null);
        PortalPaymentOrder before = copyOrder();
        when(orders.update(isNull(), any(Wrapper.class))).thenReturn(1);
        try (var gateway = mockStatic(SkPaymentGateway.class)) {
            gateway.when(() -> SkPaymentGateway.createCheckout(eq(config.getEpayUrl()), anyMap(), eq(config.getEpayKey())))
                .thenAnswer(call -> {
                    Map<String, String> fields = call.getArgument(1);
                    assertEquals(notifyUrl, fields.get("notify_url")); assertEquals(returnUrl, fields.get("return_url"));
                    assertEquals("ORIGINAL-01", fields.get("out_trade_no")); assertEquals("29.00", fields.get("money"));
                    return "https://payment.example.test/checkout/original";
                });
            assertEquals("https://payment.example.test/checkout/original", service.resumePayment(7L, 10L, "ORIGINAL-01"));
            gateway.verify(() -> SkPaymentGateway.createCheckout(eq(config.getEpayUrl()), anyMap(), eq(config.getEpayKey())), times(1));
        }
        assertEquals(before, order);
        verify(orders, never()).insert(any(PortalPaymentOrder.class));
        verify(plans, never()).reserveStock(anyLong()); verify(plans, never()).releaseStock(anyLong());
    }

    private PortalPaymentOrder copyOrder() {
        PortalPaymentOrder copy = new PortalPaymentOrder();
        org.springframework.beans.BeanUtils.copyProperties(order, copy);
        return copy;
    }
}
