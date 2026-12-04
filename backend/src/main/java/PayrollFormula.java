import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Resolve whole-column lookup ranges inside the current payroll workbook. */
final class PayrollFormula {
  static final Pattern WHOLE = Pattern.compile("\\{#([a-zA-Z][a-zA-Z0-9_-]{0,63})\\}(?::\\{#([a-zA-Z][a-zA-Z0-9_-]{0,63})\\})?");
  static final Pattern TOKENS = Pattern.compile("VLOOKUP|YEAR|TODAY|" + Payroll.TOKEN.pattern());

  static List<Payroll.Col> columns(Payroll.Model model, Matcher range) {
    String first = range.group(1), last = range.group(2) == null ? first : range.group(2);
    Payroll.Sheet sheet = model.owners.get(first);
    Payroll.check(sheet != null && sheet == model.owners.get(last), "整列引用的字段已删除或不在同一张表");
    int start = model.offsets.get(first), end = model.offsets.get(last);
    Payroll.check(start <= end, "整列引用的起止位置无效");
    return sheet.cols.subList(start, end + 1);
  }

  static String address(Payroll.Model model, List<Payroll.Col> span) {
    Payroll.Col first = span.get(0), last = span.get(span.size()-1);
    return "'" + model.owners.get(first.id).name.replace("'", "''") + "'!$"
        + Payroll.letters(model.offsets.get(first.id)) + ":$" + Payroll.letters(model.offsets.get(last.id));
  }
}
