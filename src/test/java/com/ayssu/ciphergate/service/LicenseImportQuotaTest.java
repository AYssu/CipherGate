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
            var tab=book.createSheet();tab.createRow(0).createCell(0).setCellValue("卡密");var row=tab.createRow(1);row.createCell(0).setCellValue("IMPORTTEST123");row.createCell(2).setCellValue("月卡");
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
    byte[] importRow(String code, String type, String useLimit, String unbindLimit) throws Exception {
        try (var book = new XSSFWorkbook(); var bytes = new ByteArrayOutputStream()) {
            var tab = book.createSheet("导入数据");
            tab.createRow(0).createCell(0).setCellValue("卡密");
            var row = tab.createRow(1);
            row.createCell(0).setCellValue(code);
            row.createCell(1).setCellValue("不会改变目标应用");
            row.createCell(2).setCellValue(type);
            row.createCell(3).setCellValue("使用中");
            row.createCell(6).setCellValue(useLimit);
            row.createCell(7).setCellValue(unbindLimit);
            book.write(bytes);
            return bytes.toByteArray();
        }
    }

    @Test void importedDeviceBindingHasAnActivationTimeAndExpiry() throws Exception {
        when(membership.checkLicenseQuota(9L, 1)).thenReturn(true);
        byte[] input;
        try (var book = new XSSFWorkbook(new java.io.ByteArrayInputStream(sheet()));
             var output = new ByteArrayOutputStream()) {
            book.getSheetAt(0).getRow(1).createCell(4).setCellValue("existing-device");
            book.write(output);
            input = output.toByteArray();
        }
        assertEquals(1, service.importLicenseKeys(input, 4L, 7L).getSuccessCount());
        verify(keys).insert(argThat((LicenseKey key) -> key.getStatus() == 2
                && "existing-device".equals(key.getBindDeviceId())
                && key.getFirstUsedAt() != null
                && key.getFirstUsedAt().plusMonths(1).equals(key.getExpiresAt())));
    }

    @Test void anUnfilledTemplateDoesNotImportExamplesOrConsumeQuota() {
        var result = service.importLicenseKeys(service.generateImportTemplate(), 4L, 7L);
        assertEquals(0, result.getTotalRows());
        assertEquals(0, result.getFailCount());
        assertEquals(0, result.getSuccessCount());
        verifyNoInteractions(membership);
        verify(keys, never()).insert(any(LicenseKey.class));
    }

    @Test void numericLimitsLeadingZerosAndAutomaticFieldsFollowTheTemplate() throws Exception {
        when(membership.checkLicenseQuota(9L, 1)).thenReturn(true);
        var result = service.importLicenseKeys(importRow("0000123456789012", "2x半年卡", "5", "0 / 3"), 4L, 7L);
        assertEquals(1, result.getSuccessCount());
        verify(keys).insert(argThat((LicenseKey key) -> key.getKeyCode().equals("0000123456789012")
                && key.getUseLimit() == 5 && key.getUnbindLimit() == 3 && key.getUseCount() == 0
                && key.getStatus() == 1 && key.getAppId() == 4L && key.getDurationValue() == 2
                && key.getKeyType().equals("HALF_YEAR")));
    }

    @Test void allTemplateExamplesCanBeCopiedIntoTheDataSheet() throws Exception {
        byte[] bytes;
        try (var book = new XSSFWorkbook(new java.io.ByteArrayInputStream(service.generateImportTemplate()));
             var out = new ByteArrayOutputStream()) {
            var data = book.getSheetAt(0);
            var examples = book.getSheetAt(1);
            for (int i = 1; i <= examples.getLastRowNum(); i++) {
                var row = data.getRow(i);
                for (int col = 0; col < 10; col++) row.getCell(col).setCellValue(examples.getRow(i).getCell(col).getStringCellValue());
            }
            book.write(out);
            bytes = out.toByteArray();
        }
        when(membership.checkLicenseQuota(9L, 4)).thenReturn(true);
        var result = service.importLicenseKeys(bytes, 4L, 7L);
        assertEquals(4, result.getSuccessCount(), result.getFailItems().toString());
        assertEquals(0, result.getFailCount());
        verify(keys, times(4)).insert(any(LicenseKey.class));
        verify(membership).consumeLicenseQuota(9L, 4);
    }

    @Test void invalidCharactersDurationsAndLimitsDoNotConsumeQuota() throws Exception {
        for (String[] row : new String[][] {
                {"中文 卡密测试", "月卡", "0", "0"}, {"ABC\t123", "月卡", "0", "0"},
                {"ABCDE", "月卡", "0", "0"}, {"A".repeat(65), "月卡", "0", "0"},
                {"VALIDKEY", "0天卡", "0", "0"}, {"VALIDKEY", "-1小时", "0", "0"},
                {"VALIDKEY", "自定义", "0", "0"}, {"VALIDKEY", "月卡", "-1", "0"},
                {"VALIDKEY", "月卡", "0 / -2", "0"}, {"VALIDKEY", "月卡", "0", "3.5"}}) {
            var result = service.importLicenseKeys(importRow(row[0], row[1], row[2], row[3]), 4L, 7L);
            assertEquals(0, result.getSuccessCount());
            assertEquals(1, result.getFailCount());
            assertEquals(2, result.getFailItems().get(0).getRowNumber());
        }
        verifyNoInteractions(membership);
        verify(keys, never()).insert(any(LicenseKey.class));
    }

    @Test void formulaLookingTextRemainsTextButActualExcelFormulasAreRejected() throws Exception {
        when(membership.checkLicenseQuota(9L, 1)).thenReturn(true);
        var result = service.importLicenseKeys(importRow("=VIP2027+中文!", "月卡", "0", "0"), 4L, 7L);
        assertEquals(1, result.getSuccessCount());
        verify(keys).insert(argThat((LicenseKey key) -> key.getKeyCode().equals("=VIP2027+中文!")));
        byte[] formula;
        try (var book = new XSSFWorkbook(new java.io.ByteArrayInputStream(importRow("123456", "月卡", "0", "0")));
             var out = new ByteArrayOutputStream()) {
            book.getSheetAt(0).getRow(1).getCell(0).setCellFormula("1+23456");
            book.write(out);
            formula = out.toByteArray();
        }
        var rejected = service.importLicenseKeys(formula, 4L, 7L);
        assertEquals(0, rejected.getSuccessCount());
        assertTrue(rejected.getFailItems().get(0).getReason().contains("公式"));
    }

    @Test void exportedPunctuationKeysAreTextCellsAndCanBeImportedAgain() throws Exception {
        when(agents.isOwner(4L, 9L)).thenReturn(true);
        var key = new LicenseKey(); key.setKeyCode("=中文会员#A&B<>"); key.setAppId(4L); key.setKeyType("MONTH"); key.setStatus(1);
        when(keys.selectList(any())).thenReturn(java.util.List.of(key));
        var query = new com.ayssu.ciphergate.dto.LicenseKeyQueryDTO(); query.setAppId(4L);
        byte[] bytes = service.exportLicenseKeysExcel(query, 9L);
        try (var book = new XSSFWorkbook(new java.io.ByteArrayInputStream(bytes))) {
            var cell = book.getSheetAt(0).getRow(1).getCell(0);
            assertEquals(org.apache.poi.ss.usermodel.CellType.STRING, cell.getCellType());
            assertEquals(key.getKeyCode(), cell.getStringCellValue());
            assertTrue(book.getSheetAt(0).getColumnWidth(8) >= 26 * 256);
        }
        when(membership.checkLicenseQuota(9L, 1)).thenReturn(true);
        var imported = service.importLicenseKeys(bytes, 4L, 7L);
        assertEquals(1, imported.getSuccessCount(), imported.getFailItems().toString());
    }

    @Test void generatedLengthsIncludePrefixAndRejectInvalidBounds() {
        when(membership.checkLicenseQuota(9L, 1)).thenReturn(true);
        var dto = new com.ayssu.ciphergate.dto.LicenseKeyDTO();
        dto.setAppId(4L);
        dto.setKeyType("MONTH");
        dto.setKeyCode("VIP");
        for (int length : new int[]{5, 32}) {
            dto.setKeyLength(length);
            String code = service.createLicenseKey(dto, 7L).getKeyCode();
            assertEquals(length, code.length());
            assertTrue(code.startsWith("VIP"));
        }
        for (int length : new int[]{4, 33}) {
            dto.setKeyLength(length);
            assertThrows(IllegalArgumentException.class, () -> service.createLicenseKey(dto, 7L));
        }
        dto.setKeyLength(5);
        dto.setKeyCode("ABCDE");
        assertThrows(IllegalArgumentException.class, () -> service.createLicenseKey(dto, 7L));
    }

    @Test void customKeyRulesKeepPrefixesAndFullKeysDistinct() {
        when(membership.checkLicenseQuota(9L, 1)).thenReturn(true);
        for (String code : new String[] {"", "vip", "中#文", "中文卡密#9", "a".repeat(6), "z".repeat(64)}) {
            var dto = new com.ayssu.ciphergate.dto.LicenseKeyDTO();
            dto.setAppId(4L); dto.setKeyType("MONTH"); dto.setKeyCode(code);
            var key = service.createLicenseKey(dto, 7L);
            if (code.length() < 6) {
                assertEquals(16, com.ayssu.ciphergate.util.LicenseKeyCodePolicy.length(key.getKeyCode()));
                assertTrue(key.getKeyCode().startsWith(code.toUpperCase(java.util.Locale.ROOT)));
            } else assertEquals(code.toUpperCase(java.util.Locale.ROOT), key.getKeyCode());
        }
        for (String code : new String[] {"中文 卡密", "ABC\t123", "a".repeat(65)}) {
            var dto = new com.ayssu.ciphergate.dto.LicenseKeyDTO();
            dto.setAppId(4L); dto.setKeyType("MONTH"); dto.setKeyCode(code);
            assertThrows(RuntimeException.class, () -> service.createLicenseKey(dto, 7L));
        }
    }

    @Test void failureItemsCanBeDeserializedForAnOperationReceiptReplay() throws Exception {
        var item = new com.fasterxml.jackson.databind.ObjectMapper().readValue(
                "{\"rowNumber\":2,\"keyCode\":\"REJECTEDKEY\",\"reason\":\"invalid\"}", LicenseImportResult.FailItem.class);
        assertEquals(2,item.getRowNumber());assertEquals("REJECTEDKEY",item.getKeyCode());assertEquals("invalid",item.getReason());
    }
}
