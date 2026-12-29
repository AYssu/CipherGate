package com.ayssu.ciphergate.util;

import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;

import static org.junit.jupiter.api.Assertions.*;

class LicenseImportTemplateTest {
    @Test void blankImportSheetCannotAccidentallyImportTheExamples() throws Exception {
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(LicenseImportTemplate.generate()))) {
            assertEquals(3, book.getNumberOfSheets());
            assertEquals("导入数据", book.getSheetAt(0).getSheetName());
            assertEquals("填写示例", book.getSheetAt(1).getSheetName());
            assertEquals("填写说明", book.getSheetAt(2).getSheetName());
            var data = book.getSheetAt(0);
            assertEquals("卡密（必填）", data.getRow(0).getCell(0).getStringCellValue());
            for (int row = 1; row <= data.getLastRowNum(); row++) {
                for (var cell : data.getRow(row)) assertEquals(CellType.BLANK, cell.getCellType());
            }
            assertEquals("0000123456789012", book.getSheetAt(1).getRow(2).getCell(0).getStringCellValue());
            assertEquals("@", data.getRow(1).getCell(0).getCellStyle().getDataFormatString());
        }
    }

    @Test void requiredFieldsSystemFieldsAndDateFormatsAreVisibleWithoutGuessing() throws Exception {
        try (var book = new XSSFWorkbook(new ByteArrayInputStream(LicenseImportTemplate.generate()))) {
            var data = book.getSheetAt(0);
            assertNotNull(data.getPaneInformation());
            assertTrue(data.getColumnWidth(0) >= 38 * 256);
            assertTrue(data.getColumnWidth(8) >= 26 * 256);
            assertNotNull(data.getRow(0).getCell(3).getCellComment());
            assertTrue(data.getRow(0).getCell(3).getCellComment().getString().getString().contains("有绑定设备的卡密按已激活处理"));
            assertTrue(data.getRow(0).getCell(1).getCellComment().getString().getString().contains("导入窗口"));
            assertEquals(data.getRow(1).getCell(0).getCellStyle().getFillForegroundColor(), data.getRow(1).getCell(1).getCellStyle().getFillForegroundColor());
            assertEquals(data.getRow(1).getCell(0).getCellStyle().getFillForegroundColor(), data.getRow(2).getCell(0).getCellStyle().getFillForegroundColor());
            assertEquals(data.getRow(0).getCell(0).getCellStyle().getFillForegroundColor(), data.getRow(0).getCell(1).getCellStyle().getFillForegroundColor());
            assertTrue(data.getDataValidations().get(0).getValidationConstraint().getExplicitListValues().length >= 7);
            assertEquals("2030-12-31 23:59:59", book.getSheetAt(1).getRow(3).getCell(8).getStringCellValue());
        }
    }
}
