package com.ayssu.ciphergate.util;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.ss.util.CellRangeAddressList;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;

/** Keeps examples and instructions outside the sheet consumed by the importer. */
public final class LicenseImportTemplate {
    private LicenseImportTemplate() {}

    private static final String[] HEADERS = {
            "卡密（必填）", "应用（自动）", "类型（必填）", "状态（自动）", "绑定设备", "绑定IP",
            "使用次数限制", "解绑次数限制", "到期时间", "创建时间（自动）"
    };
    private static final int[] WIDTHS = {38, 24, 22, 22, 30, 24, 22, 22, 26, 26};
    private static final String[][] GUIDE = {
            {"卡密", "必填", "6–64 个字符，支持中文、字母、数字和常用符号；英文字母自动转大写，不支持空格或不可见字符。必须在系统中唯一。", "会员卡-中文#2027"},
            {"应用（自动）", "无需填写", "以导入窗口选择的应用为准，此列不会改变所属应用。", "在页面选择实际应用"},
            {"类型", "必填", "天卡、周卡、月卡、季卡、半年卡、年卡、永久卡；倍数写为 3天卡、2x月卡，自定义时长写为 72小时、45天。", "月卡 / 3天卡 / 72小时"},
            {"状态（自动）", "无需填写", "新导入的卡密统一为未使用。本列不导入历史状态；需要停用时，请在导入后操作。", "未使用（自动）"},
            {"绑定设备", "选填", "填写设备标识，留空表示不预先绑定。", "留空，或实际设备标识"},
            {"绑定IP", "选填", "填写需要预先绑定的 IP，留空表示不预先绑定；是否校验 IP 需另行设置。", "留空，或实际 IP"},
            {"使用次数限制", "选填", "填写非负整数；留空或 0 表示不限。兼容旧导出格式 0 / 5，斜杠后为上限，已使用次数不导入。", "0 / 5"},
            {"解绑次数限制", "选填", "填写非负整数；留空或 0 表示不限。兼容旧导出格式 0 / 3，已解绑次数不导入。", "3"},
            {"到期时间", "选填", "格式为 yyyy-MM-dd HH:mm:ss。留空时在首次激活后按类型计算有效期。", "2030-12-31 23:59:59"},
            {"创建时间（自动）", "无需填写", "导入成功时自动记录，不导入原文件中的创建时间。", "导入时生成"}
    };

    public static byte[] generate() {
        try (var book = new XSSFWorkbook(); var out = new ByteArrayOutputStream()) {
            var heading = style(book, IndexedColors.DARK_BLUE, true, IndexedColors.WHITE);
            var required = style(book, IndexedColors.LIGHT_CORNFLOWER_BLUE, true, IndexedColors.DARK_BLUE);
            var body = style(book, IndexedColors.WHITE, false, IndexedColors.BLACK);
            var alternate = style(book, IndexedColors.LIGHT_CORNFLOWER_BLUE, false, IndexedColors.BLACK);
            var automatic = style(book, IndexedColors.GREY_25_PERCENT, false, IndexedColors.GREY_80_PERCENT);
            body.setDataFormat(book.createDataFormat().getFormat("@"));
            alternate.setDataFormat(book.createDataFormat().getFormat("@"));

            Sheet data = book.createSheet("导入数据");
            header(data, HEADERS, heading, required);
            for (int col = 0; col < HEADERS.length; col++) {
                data.setColumnWidth(col, WIDTHS[col] * 256);
                data.setDefaultColumnStyle(col, isAutomatic(col) ? automatic : body);
                comment(data.getRow(0).getCell(col), GUIDE[col][1] + "：" + GUIDE[col][2]);
            }
            for (int row = 1; row <= 30; row++) {
                var line = data.createRow(row);
                line.setHeightInPoints(28);
                for (int col = 0; col < HEADERS.length; col++) {
                    line.createCell(col).setCellStyle(isAutomatic(col) ? automatic : row % 2 == 0 ? alternate : body);
                }
            }
            data.createFreezePane(1, 1);
            data.setAutoFilter(new CellRangeAddress(0, 30, 0, HEADERS.length - 1));
            data.setZoom(85);
            var helper = data.getDataValidationHelper();
            var types = helper.createExplicitListConstraint(new String[]{
                    "天卡", "周卡", "月卡", "季卡", "半年卡", "年卡", "永久卡", "3天卡", "2x月卡", "72小时", "45天"});
            var validation = helper.createValidation(types, new CellRangeAddressList(1, 50_000, 2, 2));
            validation.setShowErrorBox(false); // Other supported duration combinations may be typed freely.
            validation.createPromptBox("卡密类型", "可从列表选择，也可填写 5天卡、48小时等时长。");
            validation.setShowPromptBox(true);
            data.addValidationData(validation);

            Sheet examples = book.createSheet("填写示例");
            header(examples, HEADERS, heading, required);
            List<List<String>> rows = List.of(
                    List.of("会员卡-中文#2027", "使用页面选择", "月卡", "未使用（自动）", "", "", "0", "3", "", "自动记录"),
                    List.of("0000123456789012", "使用页面选择", "3天卡", "未使用（自动）", "", "", "5", "0", "", "自动记录"),
                    List.of("=VIP2027+体验!", "使用页面选择", "72小时", "未使用（自动）", "", "", "0 / 不限", "0 / 3", "2030-12-31 23:59:59", "自动记录"),
                    List.of("LIFE202700000004", "使用页面选择", "永久卡", "未使用（自动）", "", "", "0", "0", "", "自动记录")
            );
            for (int row = 0; row < rows.size(); row++) {
                var line = examples.createRow(row + 1);
                line.setHeightInPoints(32);
                for (int col = 0; col < HEADERS.length; col++) {
                    var cell = line.createCell(col);
                    cell.setCellValue(rows.get(row).get(col));
                    cell.setCellStyle(isAutomatic(col) ? automatic : row % 2 == 0 ? body : alternate);
                }
            }
            for (int col = 0; col < HEADERS.length; col++) examples.setColumnWidth(col, WIDTHS[col] * 256);
            examples.createFreezePane(1, 1);
            examples.setZoom(85);

            Sheet guide = book.createSheet("填写说明");
            header(guide, new String[]{"字段", "是否填写", "填写规则", "填写参考"}, heading, heading);
            String[][] notes = {
                    {"开始填写", "操作顺序", "先在页面选择应用；参照“填写示例”，只在第一个工作表“导入数据”填写真实数据。", "示例和说明不会导入"},
                    {"表格颜色", "填写提示", "浅蓝色表头为必填；灰色列由系统处理，无需填写。保留列的顺序和第一个工作表。", "卡密、类型为必填"},
                    {"状态参考", "系统状态", "未使用：尚未激活；使用中：已激活；已到期：有效期结束；已禁用：已被停用。", "导入统一为未使用"}
            };
            int rowIndex = 1;
            for (String[] row : notes) writeGuideRow(guide, rowIndex++, row, body, alternate);
            for (String[] row : GUIDE) writeGuideRow(guide, rowIndex++, row, body, alternate);
            int[] widths = {24, 18, 80, 34};
            for (int col = 0; col < widths.length; col++) guide.setColumnWidth(col, widths[col] * 256);
            guide.createFreezePane(0, 1);
            guide.setZoom(90);
            book.setActiveSheet(0);
            book.write(out);
            return out.toByteArray();
        } catch (IOException error) {
            throw new IllegalStateException("生成卡密导入模板失败", error);
        }
    }

    private static boolean isAutomatic(int col) { return col == 1 || col == 3 || col == 9; }

    private static CellStyle style(Workbook book, IndexedColors background, boolean bold, IndexedColors foreground) {
        var style = book.createCellStyle();
        style.setFillForegroundColor(background.getIndex());
        style.setFillPattern(FillPatternType.SOLID_FOREGROUND);
        style.setVerticalAlignment(VerticalAlignment.CENTER);
        style.setWrapText(true);
        var font = book.createFont();
        font.setFontName("Microsoft YaHei");
        font.setFontHeightInPoints((short) 11);
        font.setBold(bold);
        font.setColor(foreground.getIndex());
        style.setFont(font);
        return style;
    }

    private static void header(Sheet sheet, String[] labels, CellStyle heading, CellStyle required) {
        var row = sheet.createRow(0);
        row.setHeightInPoints(34);
        for (int col = 0; col < labels.length; col++) {
            var cell = row.createCell(col);
            cell.setCellValue(labels[col]);
            cell.setCellStyle(labels.length == HEADERS.length && (col == 0 || col == 2) ? required : heading);
        }
    }

    private static void writeGuideRow(Sheet sheet, int index, String[] values, CellStyle body, CellStyle alternate) {
        var row = sheet.createRow(index);
        row.setHeightInPoints(62);
        for (int col = 0; col < values.length; col++) {
            var cell = row.createCell(col);
            cell.setCellValue(values[col]);
            cell.setCellStyle(index % 2 == 0 ? alternate : body);
        }
    }

    private static void comment(Cell cell, String message) {
        var sheet = cell.getSheet();
        var helper = sheet.getWorkbook().getCreationHelper();
        var anchor = helper.createClientAnchor();
        anchor.setCol1(cell.getColumnIndex());
        anchor.setCol2(cell.getColumnIndex() + 4);
        anchor.setRow1(1);
        anchor.setRow2(6);
        var comment = sheet.createDrawingPatriarch().createCellComment(anchor);
        comment.setString(helper.createRichTextString(message));
        comment.setAuthor("CipherGate");
        cell.setCellComment(comment);
    }
}
