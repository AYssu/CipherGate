package com.ayssu.ciphergate.thirdparty.service;

import com.ayssu.ciphergate.entity.Application;
import com.ayssu.ciphergate.mapper.ApplicationMapper;
import com.ayssu.ciphergate.thirdparty.dto.AppNoticeRequest;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ThirdPartyNoticeUpdateUrlTest {
    @Test
    void configuredUrlIsReturnedForAnOlderClientWithoutAnUploadedPackage() {
        var apps = mock(ApplicationMapper.class);
        var app = new Application();
        app.setCurrentVersion("2.0.0");
        app.setMinVersion("1.0.0");
        app.setUpdateUrl("https://example.test/updates");
        when(apps.selectById(1L)).thenReturn(app);
        var service = new ThirdPartyNoticeService(apps, null, null, null);
        var request = new AppNoticeRequest();

        request.setVersion("1.5.0");
        var response = service.getNotice(1L, request, null);
        assertEquals("https://example.test/updates", response.getUpdateUrl());
        assertNull(response.getUpdateDownloadUrl());

        request.setVersion("2.0.0");
        assertNull(service.getNotice(1L, request, null).getUpdateUrl());
    }
}
