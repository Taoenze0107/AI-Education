"""Readable classroom headers retain the same bounded importer contract."""

import base64
import csv
import io
import math
import unittest
import zipfile
from xml.sax.saxutils import escape

from app.anomaly_import import parse_tabular_upload


def parse_table(headers, rows, *, xlsx=False):
    if xlsx:
        sheet_rows = []
        for row in [headers, *rows]:
            cells = "".join(
                f'<c t="inlineStr"><is><t>{escape(str(value))}</t></is></c>'
                for value in row
            )
            sheet_rows.append(f"<row>{cells}</row>")
        content = io.BytesIO()
        with zipfile.ZipFile(content, "w", compression=zipfile.ZIP_DEFLATED) as workbook:
            workbook.writestr(
                "xl/worksheets/sheet1.xml",
                '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                f'<sheetData>{"".join(sheet_rows)}</sheetData></worksheet>',
            )
        payload = content.getvalue()
        filename = "课堂读数.xlsx"
    else:
        content = io.StringIO()
        writer = csv.writer(content)
        writer.writerows([headers, *rows])
        payload = content.getvalue().encode("utf-8-sig")
        filename = "课堂读数.csv"
    return parse_tabular_upload(filename, base64.b64encode(payload).decode("ascii"))


class ReadingImportHeaderTests(unittest.TestCase):
    def test_chinese_csv_and_xlsx_headers_group_sort_and_preserve_missing_reading(self):
        for xlsx in (False, True):
            for voltage, current, group, point in (
                ("电压（V）", "电流（mA）", "实验组", "序号"),
                ("电压(V)", "电流(mA)", "组别", "测量序号"),
                (" 电压 / V ", " 电流 / mA ", "组别", "测量序号"),
            ):
                with self.subTest(xlsx=xlsx, voltage=voltage, current=current):
                    runs = parse_table(
                        [group, point, voltage, current, "参考电阻（Ω）"],
                        [["甲组", 2, 2, "", 250], ["乙组", 1, 3, 12, 250], ["甲组", 1, 1, 4, 250]],
                        xlsx=xlsx,
                    )
                    self.assertEqual(runs, [
                        {"run_id": "甲组", "voltage_V": [1.0, 2.0], "current_mA": [4.0, None],
                         "metadata": {"expected_resistance_ohm": 250.0}},
                        {"run_id": "乙组", "voltage_V": [3.0], "current_mA": [12.0],
                         "metadata": {"expected_resistance_ohm": 250.0}},
                    ])

    def test_ampere_headers_convert_to_milliamperes_once_and_preserve_missing_cells(self):
        for xlsx in (False, True):
            for current in ("current_A", "i_a", "电流_a", "电流（A）", "电流(A)", "电流 / A"):
                with self.subTest(xlsx=xlsx, current=current):
                    run = parse_table(
                        ["电压（V）", current], [[1, "0.004"], [2, ""], [3, "0.012"]], xlsx=xlsx,
                    )[0]
                    self.assertEqual(run["voltage_V"], [1.0, 2.0, 3.0])
                    self.assertEqual(run["current_mA"], [4.0, None, 12.0])
                    self.assertTrue(all(math.isfinite(value) for value in run["current_mA"] if value is not None))

    def test_previous_machine_and_bare_chinese_headers_remain_supported(self):
        for voltage, current in (
            ("voltage_V", "current_mA"), ("voltage", "current"),
            ("u_v", "i_ma"), ("电压_v", "电流_ma"), ("电压", "电流"),
        ):
            with self.subTest(voltage=voltage, current=current):
                run = parse_table(
                    ["run_id", "point_index", voltage, current, "expected_resistance_ohm"],
                    [["run-a", 2, 2, 8, 250], ["run-a", 1, 1, 4, 250]],
                )[0]
                self.assertEqual(run, {
                    "run_id": "run-a", "voltage_V": [1.0, 2.0], "current_mA": [4.0, 8.0],
                    "metadata": {"expected_resistance_ohm": 250.0},
                })

    def test_previous_group_point_and_resistance_aliases_remain_supported(self):
        for group, point, resistance in (
            ("run", "point", "resistance_ohm"),
            ("组号", "测量点", "参考电阻_ohm"),
            ("实验组", "序号", "参考电阻"),
        ):
            with self.subTest(group=group, point=point, resistance=resistance):
                run = parse_table(
                    [group, point, "voltage_V", "current_mA", resistance],
                    [["甲组", 2, 2, 8, 250], ["甲组", 1, 1, 4, 250]],
                )[0]
                self.assertEqual(run["run_id"], "甲组")
                self.assertEqual(run["voltage_V"], [1.0, 2.0])
                self.assertEqual(run["metadata"], {"expected_resistance_ohm": 250.0})

    def test_duplicate_canonical_columns_are_rejected_in_csv_and_xlsx(self):
        for xlsx in (False, True):
            for first, second in (
                ("电压（V）", "voltage_V"), ("电流（mA）", "current_mA"),
                ("实验组", "组别"), ("序号", "测量序号"),
                ("参考电阻（Ω）", "expected_resistance_ohm"),
                ("电压（V）", "电压（V）"),
            ):
                with self.subTest(xlsx=xlsx, first=first, second=second):
                    with self.assertRaisesRegex(ValueError, "多列.*只保留一列"):
                        parse_table([first, second], [[1, 4]], xlsx=xlsx)

    def test_simultaneous_ampere_and_milliampere_columns_are_ambiguous(self):
        for xlsx in (False, True):
            for values in ([1, "0.004", 4], [1, "", 4], [1, "0.004", ""]):
                with self.subTest(xlsx=xlsx, values=values):
                    with self.assertRaisesRegex(ValueError, "同时包含 mA 和 A.*只保留一列"):
                        parse_table(["电压（V）", "电流（A）", "电流（mA）"], [values], xlsx=xlsx)

    def test_unsupported_current_units_have_an_actionable_error_even_with_valid_current(self):
        for header in ("电流（μA）", "电流μA", "电流（µA）", "电流/uA", "current_uA", "电流（kA）"):
            with self.subTest(header=header):
                with self.assertRaisesRegex(ValueError, "电流单位不受支持.*换算为 mA 或 A.*修改表头"):
                    parse_table(["电压（V）", "电流（mA）", header], [[1, 4, 4000]])

    def test_other_explicit_unsupported_units_are_not_silently_ignored(self):
        for header, label in (("电压（kV）", "电压"), ("参考电阻（kΩ）", "参考电阻")):
            with self.subTest(header=header):
                with self.assertRaisesRegex(ValueError, label + "单位不受支持"):
                    parse_table(["电压（V）", "电流（mA）", header], [[1, 4, 1]])

    def test_missing_columns_explain_readable_headers_and_default_units(self):
        with self.assertRaisesRegex(ValueError, "电压（V）.*电流（mA）.*按 V、mA 读取"):
            parse_table(["时间", "温度"], [[1, 4]])

    def test_unknown_notes_column_does_not_change_the_returned_contract(self):
        runs = parse_table(["电压（V）", "电流（mA）", "备注"], [[1, 4, "读数稳定"]])
        self.assertEqual(runs, [{
            "run_id": "导入实验组 1", "voltage_V": [1.0], "current_mA": [4.0], "metadata": {},
        }])


if __name__ == "__main__":
    unittest.main()
