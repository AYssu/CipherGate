package com.ayssu.ciphergate.service;

import com.ayssu.ciphergate.agent.*;
import com.ayssu.ciphergate.dto.LicenseImportResult;
import com.ayssu.ciphergate.entity.*;
import com.ayssu.ciphergate.mapper.*;
import com.ayssu.ciphergate.service.impl.LicenseKeyServiceImpl;
import com.ayssu.ciphergate.util.SecurityUtils;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.*;
import org.springframework.test.util.ReflectionTestUtils;
import java.io.ByteArrayOutputStream;
import java.util.Set;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class LicenseImportQuotaTest {
    LicenseKeyServiceImpl service;
    LicenseKeyMapper keys;
    LicenseBatchMapper batches;
    UserMembershipService membership;
    AgentAuthorizationService agents;
    @BeforeEach void setup() {
        com.baomidou.mybatisplus.core.metadata.TableInfoHelper.initTableInfo(new org.apache.ibatis.builder.MapperBuilderAssistant(new com.baomidou.mybatisplus.core.MybatisConfiguration(),"license-import"),LicenseKey.class);
        keys=mock(LicenseKeyMapper.class);batches=mock(LicenseBatchMapper.class);membership=mock(UserMembershipService.class);agents=mock(AgentAuthorizationService.class);
        var applications=mock(ApplicationMapper.class);var application=new Application();application.setId(4L);application.setOwnerId(9L);when(applications.selectById(4L)).thenReturn(application);
        var agent=new AppAgent();agent.setId(23L);when(agents.findEnabledAgentForUser(4L,7L)).thenReturn(agent);when(agents.getAgentPermissions(23L)).thenReturn(Set.of(AgentPermissionCodes.LICENSE_CREATE));
        service=new LicenseKeyServiceImpl(keys,batches,applications,mock(AppAgentMapper.class),mock(UserMapper.class),mock(SecurityUtils.class),agents,mock(GeoIpService.class),membership);
        ReflectionTestUtils.setField(service,"licenseKeyMapper",keys);ReflectionTestUtils.setField(service,"applicationMapper",applications);
        ReflectionTestUtils.setField(service,"userMembershipService",membership);ReflectionTestUtils.setField(service,"agentAuthorizationService",agents);
        ReflectionTestUtils.setField(service,"securityUtils",mock(SecurityUtils.class));ReflectionTestUtils.setField(service,"licenseBatchMapper",batches);
        when(keys.insert(any(LicenseKey.class))).thenReturn(1);
        when(batches.insert(any(LicenseBatch.class))).thenReturn(1);
        when(keys.update(isNull(), any())).thenReturn(1);
    }
    byte[] sheet() throws Exception {
        try(var book=new XSSFWorkbook();var bytes=new ByteArrayOutputStream()){
            var tab=book.createSheet();tab.createRow(0).createCell(0).setCellValue("卡密码");var row=tab.createRow(1);row.createCell(0).setCellValue("IMPORTTEST123");row.createCell(2).setCellValue("月卡");
            book.write(bytes);return bytes.toByteArray();
        }
    }
    @Test void deniedPlatformQuotaNeverInsertsOrConsumesAgentQuota() throws Exception {
        assertThrows(IllegalStateException.class,()->service.importLicenseKeys(sheet(),4L,7L));
        verify(membership).checkLicenseQuota(9L,1);verify(keys,never()).insert(any(LicenseKey.class));verify(agents,never()).consumeQuotaOrThrow(any(),anyString(),anyLong());
    }
    @Test void validAgentImportConsumesBothQuotasAndStoresAgentOwnership() throws Exception {
        when(membership.checkLicenseQuota(9L,1)).thenReturn(true);
        LicenseImportResult result=service.importLicenseKeys(sheet(),4L,7L);
        assertEquals(1,result.getSuccessCount());verify(membership).consumeLicenseQuota(9L,1);verify(agents).consumeQuotaOrThrow(23L,"MONTH",1L);
        verify(keys).insert(argThat((LicenseKey key)->Long.valueOf(23).equals(key.getAgentId())&&Long.valueOf(4).equals(key.getAppId())));
    }
    @Test void deniedAgentQuotaNeverInsertsOrReportsSuccess() throws Exception {
        when(membership.checkLicenseQuota(9L,1)).thenReturn(true);doThrow(new IllegalStateException("quota exhausted")).when(agents).consumeQuotaOrThrow(23L,"MONTH",1L);
        assertThrows(IllegalStateException.class,()->service.importLicenseKeys(sheet(),4L,7L));verify(keys,never()).insert(any(LicenseKey.class));verify(membership,never()).consumeLicenseQuota(anyLong(),anyLong());
    }
    @Test void failedInsertIsFatalSoOuterTransactionCanRollbackConsumption() throws Exception {
        when(membership.checkLicenseQuota(9L,1)).thenReturn(true);when(keys.insert(any(LicenseKey.class))).thenReturn(0);
        assertThrows(IllegalStateException.class,()->service.importLicenseKeys(sheet(),4L,7L));verify(membership,never()).consumeLicenseQuota(anyLong(),anyLong());
    }
    @Test void failedBatchInsertPropagatesInsteadOfReturningSuccessfulImport() throws Exception {
        when(membership.checkLicenseQuota(9L,1)).thenReturn(true);when(batches.insert(any(LicenseBatch.class))).thenReturn(0);
        assertThrows(IllegalStateException.class,()->service.importLicenseKeys(sheet(),4L,7L));
        verify(keys,never()).update(isNull(), any());
    }
    @Test void failedBatchAssociationPropagatesInsteadOfReturningSuccessfulImport() throws Exception {
        when(membership.checkLicenseQuota(9L,1)).thenReturn(true);when(keys.update(isNull(), any())).thenReturn(0);
        assertThrows(IllegalStateException.class,()->service.importLicenseKeys(sheet(),4L,7L));
    }
    @Test void failureItemsCanBeDeserializedForAnOperationReceiptReplay() throws Exception {
        var item = new com.fasterxml.jackson.databind.ObjectMapper().readValue(
                "{\"rowNumber\":2,\"keyCode\":\"REJECTEDKEY\",\"reason\":\"invalid\"}", LicenseImportResult.FailItem.class);
        assertEquals(2,item.getRowNumber());assertEquals("REJECTEDKEY",item.getKeyCode());assertEquals("invalid",item.getReason());
    }
}
