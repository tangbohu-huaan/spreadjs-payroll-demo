import com.google.gson.*;
import com.grapecity.documents.excel.*;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.YearMonth;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Template definition, authorized synthetic sources and row-aligned GcExcel workbooks. */
final class Payroll {
  static final Gson JSON = new GsonBuilder().serializeNulls().create();
  static final String NOW = "2026-11";
  static final List<String> MONTHS = Arrays.asList("2026-10", NOW, "2026-12");
  static final List<String> DEPTS = Arrays.asList("运营一部", "运营二部");
  static final Map<String, String> ITEMS = new LinkedHashMap<>();
  static final Map<String, List<String>> FIELDS = new LinkedHashMap<>();

  static final Map<String, List<String>> STORE_FIELDS = new LinkedHashMap<>();
  static final Map<String, List<String>> ORIGINAL_FIELDS = new LinkedHashMap<>();
  static final List<String> NUMBER_FIELDS = Arrays.asList("rate", "heat", "hours", "actual", "days", "value",
      "hireDate", "jobCode", "serviceYears", "flexible", "sales", "turns", "reviews", "loss", "tax", "otherDed", "night", "holiday", "weekend");

  static {
    ITEMS.put("base", "基础收入");
    ITEMS.put("heat", "高温补贴");
    ITEMS.put("subtotal", "已配置收入小计／应发");
    ITEMS.put("net", "实发金额");
    ITEMS.put("tax", "应扣税额");
    FIELDS.put("staff", Arrays.asList("key", "name", "dept", "job"));
    FIELDS.put("salary", Arrays.asList("key", "month", "rate", "heat"));
    FIELDS.put("att", Arrays.asList("key", "month", "days", "actual", "hours"));
    FIELDS.put("param", Arrays.asList("parameter", "value", "note"));
    FIELDS.put("flow", Arrays.asList("key", "month", "recordState", "reason"));
    STORE_FIELDS.putAll(FIELDS);
    STORE_FIELDS.put("staff", Arrays.asList("key", "name", "dept", "job", "jobCode", "serviceYears", "flexible"));
    STORE_FIELDS.put("salary", Arrays.asList("key", "month", "rate", "heat", "sales", "turns", "reviews", "loss", "tax", "otherDed"));
    STORE_FIELDS.put("att", Arrays.asList("key", "month", "days", "actual", "hours", "night", "holiday", "weekend"));
    ORIGINAL_FIELDS.putAll(STORE_FIELDS);
    ORIGINAL_FIELDS.put("staff", Arrays.asList("key", "name", "dept", "job", "document", "documentType", "phone", "card", "hireDate", "healthExpiry"));
    ORIGINAL_FIELDS.put("salary", Arrays.asList("key", "name", "document", "documentType", "dept", "employment", "job", "rate", "turns", "loss", "reviews", "sales", "heat"));
    ORIGINAL_FIELDS.put("att", Arrays.asList("key", "name", "month", "weekend", "holiday", "days", "actual", "documentType", "document", "hours"));
  }

  static class Col {
    String id = "", name = "", type = "number", mode = "pending", field = "", expr = "";
    boolean writable;
    JsonElement layout;
    String firstFormula;

    boolean canWrite() {
      if (Arrays.asList("工号", "员工ID", "证件号码", "所属期", "考勤月份").contains(name)
          || Arrays.asList("key", "month").contains(field)) return false;
      return mode.equals("manual") || mode.equals("source") && writable && type.equals("number");
    }
  }

  static class Sheet {
    String id = "", name = "", source = "";
    List<Col> cols = new ArrayList<>();
    String tableName;
    List<Map<String,Object>> parameterRows;
    List<Double> rowHeights = new ArrayList<>();
  }

  static class Template {
    String profile = "attendance", calculationType = "income";
    List<String> requiredItems = new ArrayList<>(), hiddenItems = new ArrayList<>();
    String id = "",
        family = "",
        name = "",
        main = "",
        state = "",
        month = NOW,
        dept = "全部",
        people = "",
        note = "",
        publishedBy = "",
        publishedAt = "";
    String modifiedBy = "system", modifiedAt = "";
    int version, rev;
    boolean scrub, lockMonth, lockDept, lockPeople;
    List<Sheet> sheets = new ArrayList<>();
    Map<String, List<Object>> sampleData = new LinkedHashMap<>();
    Map<String, String> bindings = new LinkedHashMap<>();

    Template copy() {
      return JSON.fromJson(JSON.toJson(this), Template.class);
    }
  }

  static class Person {
    String key, dept, name, job;
    int index;

    Person(int i) {
      index = i;
      key = String.format(Locale.ROOT, "E%03d", i);
      dept = DEPTS.get(i % 3 == 2 ? 1 : 0);
      name = (i == 1 || i == 2) ? "示例成员甲" : "成员 " + String.format(Locale.ROOT, "%02d", i);
      job = i % 4 == 0 ? "班组长" : "运营员";
    }
  }

  static class Task {
    String profile, name = "";
    int confirmedVersion;
    String id = uid(), template, month, dept, selection, created = stamp(), owner = "operator";
    List<Person> people = new ArrayList<>();
    Map<String, Map<String, Object>> data = new LinkedHashMap<>();
    Map<String, String> origins = new HashMap<>(), editedAt = new HashMap<>();
    Map<String, String> sources = new LinkedHashMap<>(), times = new LinkedHashMap<>();
    List<JsonObject> history = new ArrayList<>(), imports = new ArrayList<>();
    int rev = 1;
    JsonObject plan;
  }

  static String uid() {
    return UUID.randomUUID().toString();
  }

  static String stamp() {
    return Instant.now().toString();
  }

  static void check(boolean ok, String message) {
    if (!ok) throw new IllegalArgumentException(message);
  }

  static String letters(int index) {
    String out = "";
    for (int n = index + 1; n > 0; n = (n - 1) / 26) out = (char) ('A' + (n - 1) % 26) + out;
    return out;
  }

  static JsonObject obj(Object... pairs) {
    JsonObject o = new JsonObject();
    for (int i = 0; i < pairs.length; i += 2)
      o.add((String) pairs[i], JSON.toJsonTree(pairs[i + 1]));
    return o;
  }

  static String str(JsonObject o, String k) {
    return o.has(k) && !o.get(k).isJsonNull() ? o.get(k).getAsString() : "";
  }

  static final Pattern REF = Pattern.compile("\\{(@?)([a-zA-Z][a-zA-Z0-9_-]{0,63})\\}");
  static final Pattern TOKEN =
      Pattern.compile(
          "ROUNDUP|ROUNDDOWN|ROUND|SUM|AVERAGE|COUNT|MIN|MAX|IFERROR|IF|AND|OR|NOT|ABS|INT|MOD|XLOOKUP|INDEX|MATCH|TRUE|FALSE|\"(?:[^\"{}]|\"\")*\"|[0-9]+(?:\\.[0-9]+)?|[+*/(),=<>%-]|\\s+");

  static class Model {
    Template t;
    Map<String, Col> cols = new LinkedHashMap<>();
    Map<String, Sheet> owners = new HashMap<>(), sheets = new LinkedHashMap<>();
    Map<String, Integer> offsets = new HashMap<>();

    Model(Template t) {
      this.t = t;
      check(t.name != null && !t.name.trim().isEmpty() && t.name.length() <= 60, "请输入 1–60 字的模板名称");
      check(t.sheets != null && !t.sheets.isEmpty() && t.sheets.size() <= 12, "模板支持 1–12 张工作表");
      Set<String> names = new HashSet<>();
      for (Sheet s : t.sheets) {
        check(
            s.id.matches("[a-zA-Z][a-zA-Z0-9_-]{0,63}") && sheets.put(s.id, s) == null,
            "工作表标识重复或无效");
        check(
            !s.name.trim().isEmpty()
                && s.name.length() <= 31
                && !s.name.matches(".*[\\\\/:?*\\[\\]].*")
                && !s.name.equalsIgnoreCase("Evaluation Version")
                && names.add(s.name.toLowerCase(Locale.ROOT)),
            "工作表名称无效或重复");
        check(s.cols != null && !s.cols.isEmpty() && s.cols.size() <= 100, "每张表支持 1–100 列");
        if (s.parameterRows != null) {
          check(s.source.equals("param") && !s.parameterRows.isEmpty() && s.parameterRows.size() <= 100, "参数表支持 1–100 行参数");
          for (Map<String,Object> row : s.parameterRows)
            check(row != null && row.values().stream().allMatch(v -> v == null || v instanceof Number || v instanceof String), "参数须为数字或普通文本");
        }
        Set<String> heads = new HashSet<>();
        for (int i = 0; i < s.cols.size(); i++) {
          Col c = s.cols.get(i);
          check(
              c.id.matches("[a-zA-Z][a-zA-Z0-9_-]{0,63}") && cols.put(c.id, c) == null, "列标识重复或无效");
          check(
              !c.name.trim().isEmpty() && c.name.length() <= 80 && heads.add(c.name),
              "空表头或重复表头：" + s.name);
          check(
              Arrays.asList("text", "number").contains(c.type)
                  && Arrays.asList("manual", "formula", "source", "pending").contains(c.mode),
              "列规则无效");
          owners.put(c.id, s);
          offsets.put(c.id, i);
        }
      }
      check(t.sampleData != null, "试算数据无效");
      for (List<Object> sample : t.sampleData.values()) {
        check(sample != null && sample.size() <= 100, "模板试算最多 100 行");
        for (Object v : sample) check(v == null || v instanceof Number || v instanceof String && ((String)v).length() <= 1000, "试算输入须为数字或普通文本");
      }
      check(sheets.containsKey(t.main), "须选择唯一工资主表");
    }

    Map<String, String> inputColumns(Set<String> blocked) {
      Map<String, String> inputs = new LinkedHashMap<>();
      for (Col c : cols.values()) {
        if (owners.get(c.id).source.equals("param")) continue;
        Col target = c;
        if (c.mode.equals("formula")) {
          Matcher alias = REF.matcher(c.expr.trim());
          if (!alias.matches() || !alias.group(1).isEmpty()) continue;
          target = cols.get(alias.group(2));
        }
        if (target != null && target.canWrite() && !owners.get(target.id).source.equals("param")
            && !blocked.contains(target.id)) inputs.put(c.id, target.id);
      }
      return inputs;
    }

    String location(String id) {
      return owners.get(id).name + "!" + letters(offsets.get(id));
    }

    String formula(Col c, int row, int count) {
      Matcher range = PayrollFormula.WHOLE.matcher(c.expr);
      StringBuffer expanded = new StringBuffer();
      while (range.find()) range.appendReplacement(expanded, Matcher.quoteReplacement(PayrollFormula.address(this,PayrollFormula.columns(this,range))));
      range.appendTail(expanded);
      Matcher m = REF.matcher(expanded);
      StringBuffer out = new StringBuffer();
      while (m.find()) {
        String id = m.group(2);
        check(cols.containsKey(id), "引用的列已删除");
        Sheet target = owners.get(id);
        int r = target.source.equals("param") ? 2 : row;
        String p = "'" + target.name.replace("'", "''") + "'!", l = letters(offsets.get(id));
        String addr =
            m.group(1).isEmpty()
                ? p + l + r
                : p + "$" + l + "$2:$" + l + "$" + (target.source.equals("param") ? 2 : count + 1);
        m.appendReplacement(out, Matcher.quoteReplacement(addr));
      }
      m.appendTail(out);
      return "=" + out;
    }

    void visit(Col c, Set<String> stack, Set<String> done) {
      if (!c.mode.equals("formula") || done.contains(c.id)) return;
      check(stack.add(c.id), location(c.id) + " 形成循环引用");
      check(
          c.expr != null && !c.expr.isEmpty() && c.expr.length() <= 600,
          location(c.id) + " 缺少公式或公式过长");
      Matcher ranges = PayrollFormula.WHOLE.matcher(c.expr);
      while (ranges.find()) {
        for (Col dep : PayrollFormula.columns(this,ranges)) visit(dep, stack, done);
      }
      String tokens = REF.matcher(ranges.replaceAll("1")).replaceAll("1");
      Matcher lex = PayrollFormula.TOKENS.matcher(tokens);
      int pos = 0;
      while (lex.find()) {
        check(lex.start() == pos, location(c.id) + " 包含不支持的函数或引用");
        pos = lex.end();
      }
      check(pos == tokens.length(), location(c.id) + " 包含不支持的函数或引用");
      Matcher refs = REF.matcher(c.expr);
      while (refs.find()) {
        Col dep = cols.get(refs.group(2));
        check(dep != null && !dep.mode.equals("pending"), location(c.id) + " 引用已删除或待配置的列");
        visit(dep, stack, done);
      }
      if (c.expr.contains("{@")) {
        Matcher lookup =
            Pattern.compile("XLOOKUP\\(\\{([\\w-]+)\\},\\{@([\\w-]+)\\},\\{@([\\w-]+)\\}\\)")
                .matcher(c.expr.replaceAll("\\s+", ""));
        check(lookup.matches(), location(c.id) + " 整列查询须使用三参数精确 XLOOKUP");
        Col key = cols.get(lookup.group(1));
        while (key.mode.equals("formula")) {
          Matcher alias = REF.matcher(key.expr);
          check(alias.matches() && alias.group(1).isEmpty(), location(c.id) + " 查询键须引用员工工号");
          key = cols.get(alias.group(2));
        }
        Col lookupKey = cols.get(lookup.group(2));
        check(
            key.mode.equals("source")
                && key.field.equals("key")
                && lookupKey.mode.equals("source")
                && lookupKey.field.equals("key")
                && owners.get(lookupKey.id) == owners.get(lookup.group(3)),
            location(c.id) + " 须按同一来源的员工工号精确查询");
      }
      done.add(c.id);
      stack.remove(c.id);
    }

    void validate() {
      check(t.scrub, "须确认明细已清除");
      check(MONTHS.contains(t.month), "默认所属期不在演示数据范围");
      check(t.dept.equals("全部") || DEPTS.contains(t.dept), "模板部门超出可用范围");
      Set<String> done = new HashSet<>();
      for (Sheet s : t.sheets) {
        check(s.source.isEmpty() || FIELDS.containsKey(s.source), s.name + " 关联来源不可用");
        for (Col c : s.cols) {
          if (c.mode.equals("source")) {
            check(
                fields(t.profile).getOrDefault(s.source, Collections.emptyList()).contains(c.field),
                location(c.id) + " 来源字段失效");
            check(c.type.equals(fieldType(c.field)), location(c.id) + " 来源字段类型不符");
          }
          visit(c, new HashSet<>(), done);
        }
      }
      check(Arrays.asList("income", "net", "afterTax").contains(t.calculationType), "请选择有效计算类型");
      check(t.requiredItems != null && t.hiddenItems != null && ITEMS.keySet().containsAll(t.requiredItems) && ITEMS.keySet().containsAll(t.hiddenItems), "字典项已失效");
      Set<String> required = new HashSet<>(t.requiredItems);
      required.add("subtotal");
      if (!t.calculationType.equals("income")) required.add("net");
      if (t.calculationType.equals("afterTax")) required.add("tax");
      Set<String> bound = new HashSet<>();
      for (String item : ITEMS.keySet()) {
        String id = t.bindings.get(item);
        if (!required.contains(item) && (id == null || id.isEmpty())) continue;
        Col c = cols.get(id);
        check(
            c != null
                && owners.get(id).id.equals(t.main)
                && c.type.equals("number")
                && !c.mode.equals("pending")
                && bound.add(id),
            ITEMS.get(item) + " 尚未绑定到独立、有效的主表数值列");
      }
    }
  }

  static Map<String, List<String>> fields(String profile) {
    if ("attendance-original".equals(profile)) return ORIGINAL_FIELDS;
    return "store".equals(profile) ? STORE_FIELDS : FIELDS;
  }

  static String fieldType(String field) {
    return NUMBER_FIELDS.contains(field)
        ? "number"
        : "text";
  }

  static boolean enterpriseRoster(String profile) {
    return "hourly".equals(profile) || "partial".equals(profile);
  }

  static int rosterSize(String profile) {
    return enterpriseRoster(profile) || "store".equals(profile) || "attendance-original".equals(profile) ? 100 : 99;
  }

  static Object sourceValue(Person p, String month, String field, String profile) {
    int i = p.index, shift = YearMonth.parse(month).getMonthValue() - 11;
    if ("attendance-original".equals(profile)) {
      String serial = String.format(Locale.ROOT, "%03d", i);
      switch (field) {
        case "document": return "DEMO-ID-" + serial;
        case "documentType": return "演示证件";
        case "phone": return "DEMO-PHONE-" + serial;
        case "card": return "DEMO-CARD-" + serial;
        case "healthExpiry": return "2027-12-31";
        case "hireDate": return 43831 + (i - 1) * 15;
        case "employment": return i % 5 == 0 ? "灵活用工" : "全日制用工";
        case "heat": return 60 + i % 4 * 10;
        case "name": return "模拟成员 " + String.format(Locale.ROOT, "%02d", i);
        case "loss": return 1 + i % 7;
        default: break;
      }
    }
    if ("store".equals(profile) || "attendance-original".equals(profile)) {
      // Synthetic period-specific source data. Tax is an approved input, not a tax calculation.
      int role = 1 + (i - 1) % 3;
      int days = 19 + (i - 1) % 4;
      switch (field) {
        case "job": return Arrays.asList("服务员", "收银员", "后厨").get(role - 1);
        case "jobCode": return role;
        case "serviceYears": return i % 9;
        case "flexible": return i % 5 == 0 ? 1 : 0;
        case "rate": return 30 + 5 * ((i - 1) % 6) + shift;
        case "actual": return days;
        case "hours": return days * 8;
        case "sales": return 400 + 125 * (i % 13) + shift * 25;
        case "turns": return (32 + i % 29 + shift) / 10.0;
        case "reviews": return 30 + (i * 7 + shift) % 38;
        case "loss": return (2 + (i - 1) % 7) / 100.0;
        case "heat": return 0;
        case "tax": return 50 + (i % 8) * 15 + shift;
        case "otherDed": return i % 9 == 0 ? 40 : 0;
        case "night": return (i + 6 + shift) % 9;
        case "holiday": return i % 7 == 0 ? 8 : 0;
        case "weekend": return i % 3 * 4;
        default: break;
      }
    }
    if (enterpriseRoster(profile)) {
      int workdays = 19 + (i - 1) % 4;
      if (field.equals("rate")) return 30 + 5 * ((i - 1) % 6) + shift;
      if (field.equals("actual")) return workdays;
      if (field.equals("hours")) {
        if ("partial".equals(profile) && month.equals(NOW) && (i == 3 || i == 37 || i == 82))
          return null;
        int hours = workdays * 8 + shift;
        if ("hourly".equals(profile) && month.equals(NOW) && i == 2) hours--;
        return hours;
      }
    }
    switch (field) {
      case "key":
        return p.key;
      case "name":
        return p.name;
      case "dept":
        return p.dept;
      case "job":
        return p.job;
      case "month":
        return month;
      case "rate":
        return 25 + i % 8 + shift;
      case "heat":
        return i % 5 == 0 ? 0 : 60 + i % 4 * 10;
      case "days":
        return 22;
      case "actual":
        return 18 + i % 5;
      case "hours":
        return i == 3 && month.equals(NOW) ? null : (18 + i % 5) * 8 + shift;
      case "parameter":
        return "展示精度";
      case "value":
        return 2;
      case "note":
        return "收入核对金额的小数位数";
      case "recordState":
        return i % 4 == 0 ? "已确认" : "无记录";
      case "reason":
        return i % 4 == 0 ? "" : "本期没有示例记录";
      default:
        return null;
    }
  }

  static Task task(Model m, String month, String dept, String selection, boolean simulate) {
    Template t = m.t;
    check(MONTHS.contains(month) && (!t.lockMonth || t.month.equals(month)), "所属期无效或已锁定");
    check(dept.equals("全部") || DEPTS.contains(dept), "部门超出授权范围");
    check(t.dept.equals("全部") || t.dept.equals(dept), "超出模板部门范围");
    check(!t.lockDept || t.dept.equals(dept), "部门已锁定");
    Set<String> allowed = keys(t.people), selected = keys(selection);
    check(!t.lockPeople || allowed.equals(selected), "人员范围已锁定");
    Task task = new Task();
    task.template = t.id;
    task.profile = t.profile;
    task.month = month;
    task.dept = dept;
    task.selection = selection;
    for (int i = 1; i <= rosterSize(t.profile); i++) {
      Person p = new Person(i);
      if ((dept.equals("全部") || dept.equals(p.dept))
          && (allowed.isEmpty() || allowed.contains(p.key))
          && (selected.isEmpty() || selected.contains(p.key))) {
        if ("attendance-original".equals(t.profile)) {
          p.name = (String)sourceValue(p, month, "name", t.profile);
          p.job = (String)sourceValue(p, month, "job", t.profile);
        }
        task.people.add(p);
        task.data.put(p.key, new LinkedHashMap<>());
      }
    }
    check(!task.people.isEmpty(), "模板、任务和授权人员范围的交集为空");
    for (Sheet s : t.sheets) {
      if (!s.source.isEmpty()) load(task, s, simulate && s.source.equals("att"));
      for (Person p : task.people)
        for (Col c : s.cols)
          if (c.name.equals("补录金额") && c.mode.equals("manual")) task.data.get(p.key).put(c.id, 0);
    }
    return task;
  }

  static Task sampleTask(Model m) {
    Task sample = task(m, m.t.month, m.t.dept, m.t.people, false);
    int count = m.t.sampleData.values().stream().mapToInt(List::size).max().orElse(50);
    int limit = Math.min(sample.people.size(), Math.max(1, Math.min(100, count)));
    sample.people = new ArrayList<>(sample.people.subList(0, limit));
    for (int r = 0; r < limit; r++) {
      Map<String, Object> row = sample.data.get(sample.people.get(r).key);
      for (Map.Entry<String, List<Object>> entry : m.t.sampleData.entrySet())
        if (r < entry.getValue().size()) row.put(entry.getKey(), entry.getValue().get(r));
    }
    return sample;
  }

  static Set<String> keys(String text) {
    Set<String> ids = new LinkedHashSet<>();
    for (String key : text.trim().split("[,，\\s]+"))
      if (!key.isEmpty()) {
        check(key.matches("E\\d{3}"), "人员范围请填写示例工号，如 E001");
        ids.add(key);
      }
    return ids;
  }

  static void load(Task task, Sheet s, boolean fail) {
    task.sources.put(s.id, fail ? "加载失败" : "已加载");
    task.times.put(s.id, stamp());
    if (fail) return;
    // Match independently ordered source records to the selected period and employee key.
    Map<String, Map<String, Object>> byKey = new HashMap<>();
    for (int i = rosterSize(task.profile); i >= 1; i--) {
      Person p = new Person(i);
      Map<String, Object> record = new HashMap<>();
      for (Col c : s.cols)
        if (c.mode.equals("source")) record.put(c.id, sourceValue(p, task.month, c.field, task.profile));
      byKey.put(task.month + "/" + p.key, record);
    }
    for (Person p : task.people)
      for (Map.Entry<String, Object> e : byKey.get(task.month + "/" + p.key).entrySet()) {
        if (!task.origins.containsKey(p.key + "/" + e.getKey()))
          task.data.get(p.key).put(e.getKey(), e.getValue());
      }
  }

  static Workbook workbook(Model m, Task task) {
    Workbook w = new Workbook();
    w.setEnableCalculation(false);
    for (int n = 0; n < m.t.sheets.size(); n++) {
      Sheet s = m.t.sheets.get(n);
      IWorksheet ws = n == 0 ? w.getWorksheets().get(0) : w.getWorksheets().add();
      ws.setName(s.name);
    }
    for (Sheet s : m.t.sheets) {
      IWorksheet ws = w.getWorksheets().get(s.name);
      int size = s.parameterRows != null ? s.parameterRows.size() : s.source.equals("param") ? 1 : task.people.size();
      for (int c = 0; c < s.cols.size(); c++) {
        Col col = s.cols.get(c);
        ws.getRange(0, c).setValue(col.name);
        for (int r = 0; r < size; r++) {
          IRange cell = ws.getRange(r + 1, c);
          Object v = s.parameterRows == null ? task.data.get(task.people.get(r).key).get(col.id) : s.parameterRows.get(r).get(col.id);
          if (col.mode.equals("formula"))
            cell.setFormula(m.formula(col, r + 2, task.people.size()));
          else if (v != null) cell.setValue(v);
        }
      }
    }
    return w;
  }

  // Build a read model for SpreadJS. A task edit changes inputs, while output values
  // come exclusively from the result matching this exact input revision.
  static Workbook displayWorkbook(Model m, Task task) {
    Workbook w = workbook(m, task);
    JsonObject snapshot = task.history.isEmpty() ? null : task.history.get(task.history.size() - 1);
    boolean current = snapshot != null && snapshot.get("input").getAsInt() == task.rev;
    for (int r = 0; r < task.people.size(); r++) {
      Map<String, Object> inputs = task.data.get(task.people.get(r).key);
      Map<String, JsonElement> calculated = new HashMap<>();
      if (current) {
        JsonObject line = snapshot.getAsJsonArray("rows").get(r).getAsJsonObject();
        if (line.getAsJsonArray("errors").size() == 0)
          for (JsonElement entry : line.getAsJsonArray("trace")) {
            JsonObject e = entry.getAsJsonObject();
            calculated.put(str(e, "id"), e.get("value"));
          }
      }
      for (Col c : m.cols.values())
        if (c.mode.equals("formula")) {
          Sheet sheet = m.owners.get(c.id);
          if (sheet.source.equals("param") && r != 0) continue;
          Matcher alias = REF.matcher(c.expr);
          Object v = null;
          if (alias.matches() && alias.group(1).isEmpty()) v = inputs.get(alias.group(2));
          JsonElement stored = calculated.get(c.id);
          if (stored != null && !stored.isJsonNull())
            v =
                stored.getAsJsonPrimitive().isNumber()
                    ? stored.getAsDouble()
                    : stored.getAsString();
          if (v != null)
            w.getWorksheets().get(sheet.name).getRange(r + 1, m.offsets.get(c.id)).setValue(v);
        }
    }
    return w;
  }

  static void recalc(Workbook w) {
    w.setEnableCalculation(true);
    w.dirty();
    w.calculate();
    w.waitForCalculationToFinish();
  }

  static Object value(Workbook w, Model m, Col c, int r) {
    Object v =
        w.getWorksheets()
            .get(m.owners.get(c.id).name)
            .getRange(m.owners.get(c.id).source.equals("param") ? 1 : r + 1, m.offsets.get(c.id))
            .getValue();
    return v instanceof CalcError ? "#" + v.toString() : v;
  }

  static void trace(Workbook w, Model m, Col c, int r, Task task, Map<String, JsonObject> trace) {
    if (trace.containsKey(c.id)) return;
    Object v = value(w, m, c, r);
    Sheet s = m.owners.get(c.id);
    String loc = m.location(c.id) + (s.source.equals("param") ? 2 : r + 2);
    String identity = task.people.get(r).key + "/" + c.id;
    trace.put(
        c.id,
        obj(
            "id",
            c.id,
            "sheet",
            s.id,
            "cell",
            loc,
            "label",
            c.name,
            "value",
            v,
            "mode",
            c.mode,
            "source",
            s.source,
            "origin",
            task.origins.get(identity),
            "time",
            task.editedAt.getOrDefault(identity, task.times.get(s.id)),
            "formula",
            c.mode.equals("formula") ? m.formula(c, r + 2, task.people.size()) : ""));
    Matcher ranges = PayrollFormula.WHOLE.matcher(c.expr);
    while (ranges.find()) {
      String range = PayrollFormula.address(m, PayrollFormula.columns(m,ranges));
      trace.putIfAbsent(range, obj("id",range,"sheet",m.owners.get(ranges.group(1)).id,
          "cell",range,"label",range,"mode","range","value","整列引用","formula","",
          "source",m.owners.get(ranges.group(1)).source));
    }
    Matcher refs = REF.matcher(c.expr);
    while (refs.find()) trace(w, m, m.cols.get(refs.group(2)), r, task, trace);
  }

  static JsonObject result(Model m, Task task) {
    check(!task.sources.containsValue("加载失败"), "请重试失败的必需来源");
    Workbook w = workbook(m, task);
    recalc(w);
    List<JsonObject> rows = new ArrayList<>();
    BigDecimal sum = BigDecimal.ZERO, netSum = BigDecimal.ZERO;
    int valid = 0;
    for (int r = 0; r < task.people.size(); r++) {
      Person p = task.people.get(r);
      Map<String, JsonObject> evidence = new LinkedHashMap<>();
      Map<String, Object> amounts = new LinkedHashMap<>();
      for (String item : ITEMS.keySet()) {
        Col c = m.cols.get(m.t.bindings.get(item));
        if (c != null) {
          trace(w, m, c, r, task, evidence);
          amounts.put(item, value(w, m, c, r));
        }
      }
      List<JsonObject> errors = new ArrayList<>();
      for (JsonObject e : evidence.values()) {
        if (str(e, "mode").equals("range")) continue;
        Col c = m.cols.get(str(e, "id"));
        JsonElement v = e.get("value");
        if (v.isJsonNull()
            || (c.type.equals("number")
                && (!v.isJsonPrimitive() || !v.getAsJsonPrimitive().isNumber()))
            || str(e, "value").startsWith("#"))
          errors.add(
              obj(
                  "id",
                  c.id,
                  "sheet",
                  m.owners.get(c.id).id,
                  "cell",
                  str(e, "cell"),
                  "reason",
                  c.name + (v.isJsonNull() ? "缺少本期数据" : "类型或公式结果异常")));
      }
      if (errors.isEmpty()) {
        valid++;
        if (amounts.containsKey("net")) netSum = netSum.add(new BigDecimal(amounts.get("net").toString()).setScale(2, RoundingMode.HALF_UP));
        sum =
            sum.add(
                new BigDecimal(amounts.get("subtotal").toString())
                    .setScale(2, RoundingMode.HALF_UP));
      }
      rows.add(
          obj(
              "key",
              p.key,
              "name",
              p.name,
              "dept",
              p.dept,
              "amounts",
              errors.isEmpty() ? amounts : Collections.emptyMap(),
              "errors",
              errors,
              "trace",
              evidence.values()));
    }
    return obj(
        "month",
        task.month,
        "dept",
        task.dept,
        "version",
        task.history.size() + 1,
        "input",
        task.rev,
        "at",
        stamp(),
        "rows",
        rows,
        "valid",
        valid,
        "errors",
        rows.size() - valid,
        "templateVersion", m.t.version, "sourceTimes", task.times,
        "netTotal", m.cols.containsKey(m.t.bindings.get("net")) ? netSum : null,
        "total",
        sum);
  }
}
