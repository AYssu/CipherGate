package com.ayssu.ciphergate.controller;

import com.ayssu.ciphergate.config.EpayConfig;
import com.ayssu.ciphergate.service.*;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PaymentReturnRecoveryTest {
    private final EpayService gateway = mock(EpayService.class);
    private final EpayConfig config = mock(EpayConfig.class);
    private final PaymentController controller = new PaymentController(mock(PaymentOrderService.class),gateway,config,mock(QuotaProductService.class));
    @Test void failedSignatureDoesNotRenderSuccessOrExecuteReturn() {
        var response=controller.paymentReturn(new MockHttpServletRequest());
        assertEquals(400,response.getStatusCode().value());
        assertFalse(response.getBody().contains("支付成功"));
        verify(gateway,never()).handleReturn(anyMap());
    }
    @Test void verifiedReturnRedirectsToStatusPageWithoutRenderingConfiguredHtml() {
        when(gateway.verifyReturnSign(anyMap())).thenReturn(true);
        when(config.getSuccessRedirectUrl()).thenReturn("/user/orders");
        var request=new MockHttpServletRequest();request.setParameter("trade_status","PENDING");
        var response=controller.paymentReturn(request);
        assertEquals(303,response.getStatusCode().value());
        assertEquals("/user/orders",response.getHeaders().getLocation().toString());
        assertNull(response.getBody());
        verify(gateway).handleReturn(Map.of("trade_status","PENDING"));
    }
    @Test void invalidRedirectAndFailedCallbackNeverClaimPaymentSucceeded() {
        when(gateway.verifyReturnSign(anyMap())).thenReturn(true);
        for(String redirect:new String[]{"javascript:alert(1)","///evil.example/path","//evil.example/path","<script>","https://user:password@evil.example"}) {
            when(config.getSuccessRedirectUrl()).thenReturn(redirect);
            assertEquals("/user/orders",controller.paymentReturn(new MockHttpServletRequest()).getHeaders().getLocation().toString());
        }
        doThrow(new IllegalArgumentException("amount mismatch")).when(gateway).handleReturn(anyMap());
        var failed=controller.paymentReturn(new MockHttpServletRequest());
        assertEquals(400,failed.getStatusCode().value());assertNull(failed.getHeaders().getLocation());
        assertFalse(failed.getBody().contains("支付成功"));
    }
}
