import com.google.gson.*;
import com.grapecity.documents.excel.*;
import java.io.ByteArrayOutputStream;
import java.util.*;

/**
 * Visitor-facing registers use the same authorized templates, source snapshots and calculation
 * history as the workbook.
 */
final class PayrollPortal {
  static void initialize(PayrollServer.Space space) {
    List<Payroll.Task> examples = new ArrayList<>();
    for (String id : Arrays.asList("attendance-v1", "partial-v1", "hourly-v1")) {
      Payroll.Template t = space.templates.get(id);
      if (!PayrollServer.can(space, t, "use") || !t.state.equals("已发布")) continue;
      Payroll.Model model = new Payroll.Model(t);
      boolean archived = id.equals("attendance-v1");
      Payroll.Task k = Payroll.task(model, archived ? "2026-10" : t.month, t.dept, t.people, false);
      k.name = archived ? "十月考勤收入核对" : id.equals("partial-v1") ? "十一月企业收入异常核对" : "十一月企业计时薪酬";
      if (!id.equals("hourly-v1")) k.history.add(Payroll.result(model, k));
      if (archived) k.confirmedVersion = 1;
      examples.add(k);
    }
    for (Payroll.Task k : examples) {
      space.tasks.put(k.id, k);
      PayrollServer.audit(space, "载入示例批次", k.id, k.rev);
    }
  }

  static JsonObject register(PayrollServer.Space s) {
    JsonArray results = new JsonArray(), imports = new JsonArray(), events = new JsonArray();
    Set<String> visible = new HashSet<>();
    for (Payroll.Template t : s.templates.values())
      if (PayrollServer.can(s, t, "manage")) visible.add(t.id);
    for (Payroll.Task k : s.tasks.values()) {
      Payroll.Template t = s.templates.get(k.template);
      if (!k.owner.equals(s.role) || !PayrollServer.can(s, t, "use")) continue;
      visible.add(k.id);
      for (JsonObject r : k.history) {
        JsonObject row = PayrollServer.summary(r);
        for (String key : Arrays.asList("version", "errors", "month", "at"))
          row.add(key, r.get(key));
        row.addProperty("task", k.id);
        row.addProperty("name", k.name);
        row.addProperty("current", r.get("input").getAsInt() == k.rev);
        row.addProperty("confirmed", r.get("version").getAsInt() == k.confirmedVersion);
        results.add(row);
      }
      for (JsonObject item : k.imports) {
        JsonObject row = item.deepCopy();
        row.addProperty("task", k.id);
        row.addProperty("name", k.name);
        imports.add(row);
      }
    }
    for (JsonObject e : s.log) if (visible.contains(e.get("id").getAsString())) events.add(e);
    return Payroll.obj("results", results, "imports", imports, "events", events);
  }

  static JsonObject dataset(PayrollServer.Space s, Payroll.Template t, JsonObject q) {
    PayrollServer.need(
        s.role.equals("operator") && PayrollServer.can(s, t, "use") && t.state.equals("已发布"));
    String month = PayrollServer.f(q, "month"), source = PayrollServer.f(q, "source");
    List<String> fields = Payroll.fields(t.profile).get(source);
    Payroll.check(
        fields != null && t.sheets.stream().anyMatch(sheet -> sheet.source.equals(source)),
        "该模板未关联此来源");
    Payroll.Task snapshot = Payroll.task(new Payroll.Model(t), month, t.dept, t.people, false);
    List<Map<String, Object>> rows = new ArrayList<>();
    for (Payroll.Person person : snapshot.people) {
      Map<String, Object> row = new LinkedHashMap<>();
      row.put("name", person.name);
      row.put("dept", person.dept);
      for (String key : fields) row.put(key, Payroll.sourceValue(person, month, key, t.profile));
      rows.add(row);
      if (source.equals("param")) break;
    }
    return Payroll.obj("fields", fields, "rows", rows);
  }

  static byte[] inputForm(Payroll.Template t, Payroll.Task k, Set<String> blocked)
      throws Exception {
    Workbook book = new Workbook();
    int n = 0;
    for (Payroll.Sheet source : t.sheets) {
      List<Payroll.Col> inputs = new ArrayList<>();
      for (Payroll.Col c : source.cols) if (c.canWrite() && !blocked.contains(c.id)) inputs.add(c);
      if (inputs.isEmpty() || source.source.equals("param")) continue;
      IWorksheet sheet = n++ == 0 ? book.getWorksheets().get(0) : book.getWorksheets().add();
      sheet.setName(source.name);
      sheet.getRange(0, 0).setValue("工号");
      sheet.getRange(0, 1).setValue("所属期");
      for (int i = 0; i < inputs.size(); i++) sheet.getRange(0, i + 2).setValue(inputs.get(i).name);
      for (int i = 0; i < k.people.size(); i++) {
        Payroll.Person person = k.people.get(i);
        sheet.getRange(i + 1, 0).setValue(person.key);
        sheet.getRange(i + 1, 1).setValue(k.month);
        for (int c = 0; c < inputs.size(); c++) {
          Object v = k.data.get(person.key).get(inputs.get(c).id);
          if (v != null) sheet.getRange(i + 1, c + 2).setValue(v);
        }
      }
      sheet.getUsedRange().getColumns().autoFit();
    }
    Payroll.check(n > 0, "此批次没有已授权的可补录字段");
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    book.save(bytes, SaveFileFormat.Xlsx);
    return bytes.toByteArray();
  }

  static byte[] export(Payroll.Template t, Payroll.Task k, JsonObject r) throws Exception {
    Workbook book = new Workbook();
    IWorksheet sheet = book.getWorksheets().get(0);
    sheet.setName("核对明细");
    List<String> fields = new ArrayList<>(),
        heads = new ArrayList<>(Arrays.asList("工号", "姓名", "部门"));
    for (String field : Payroll.ITEMS.keySet()) {
      if (!t.bindings.getOrDefault(field, "").isEmpty() && !t.hiddenItems.contains(field)) {
        fields.add(field);
        heads.add(Payroll.ITEMS.get(field));
      }
    }
    heads.add("核对状态");
    for (int i = 0; i < heads.size(); i++) sheet.getRange(0, i).setValue(heads.get(i));
    int line = 0;
    for (JsonElement item : r.getAsJsonArray("rows")) {
      JsonObject row = item.getAsJsonObject();
      int col = 0;
      line++;
      for (String key : Arrays.asList("key", "name", "dept"))
        sheet.getRange(line, col++).setValue(row.get(key).getAsString());
      for (String field : fields) {
        JsonElement value = row.getAsJsonObject("amounts").get(field);
        if (value != null && !value.isJsonNull())
          sheet.getRange(line, col).setValue(value.getAsDouble());
        col++;
      }
      sheet.getRange(line, col).setValue(row.getAsJsonArray("errors").size() == 0 ? "有效" : "异常");
    }
    sheet.getUsedRange().getColumns().autoFit();
    IWorksheet info = book.getWorksheets().add();
    info.setName("批次摘要");
    String[] labels = {"批次", "模板", "所属期", "计算版本", "有效人数", "异常人数", "有效收入", "实发合计"};
    Object[] values = {
      k.name,
      t.name + " V" + t.version,
      r.get("month").getAsString(),
      "R" + r.get("version"),
      r.get("valid").getAsInt(),
      r.get("errors").getAsInt(),
      r.get("total").getAsDouble(),
      r.get("netTotal").isJsonNull() ? "待配置" : r.get("netTotal").getAsDouble()
    };
    for (int i = 0; i < labels.length; i++) {
      info.getRange(i, 0).setValue(labels[i]);
      info.getRange(i, 1).setValue(values[i]);
    }
    info.getUsedRange().getColumns().autoFit();
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    book.save(bytes, SaveFileFormat.Xlsx);
    return bytes.toByteArray();
  }
}
