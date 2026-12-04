import static java.nio.charset.StandardCharsets.UTF_8;

import com.google.gson.*;
import com.grapecity.documents.excel.*;
import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;

/** Each visitor gets an independent, expiring in-memory demonstration workspace. */
public final class PayrollServer {
  static final Map<String, Space> spaces = new LinkedHashMap<>();

  static class Space {
    String role = "operator";
    boolean initialized;
    long touched = System.currentTimeMillis();
    Map<String, Payroll.Template> templates = new LinkedHashMap<>();
    Map<String,String> designerFiles = new HashMap<>();
    Set<String> designerNeedsSync = new HashSet<>();
    Map<String, Payroll.Task> tasks = new LinkedHashMap<>();
    Map<String, Map<String, List<String>>> access = new HashMap<>();
    Map<String, Set<String>> blockedInputs = new HashMap<>();
    List<JsonObject> log = new ArrayList<>();

    Space() {
      for (String resource : Arrays.asList("/seed.json", "/hourly.json", "/partial.json", "/store.json", "/attendance-original.json"))
      try (InputStream in = PayrollServer.class.getResourceAsStream(resource)) {
        Payroll.Template t =
            Payroll.JSON.fromJson(new InputStreamReader(in, UTF_8), Payroll.Template.class);
        templates.put(t.id, t);
        access.put(t.family, defaults());
      } catch (IOException e) {
        throw new IllegalStateException(e);
      }
      Payroll.Template enterprise = templates.get("hourly-v1").copy();
      enterprise.id = "team-hourly-v1";
      enterprise.family = "team-hourly";
      enterprise.name = "运营一部计时薪酬";
      enterprise.note = "按月核对运营一部的工时与实发，部门范围固定。";
      enterprise.dept = Payroll.DEPTS.get(0);
      enterprise.lockDept = true;
      templates.put(enterprise.id,enterprise);
      access.put(enterprise.family,defaults());
    }
  }

  static Map<String, List<String>> defaults() {
    Map<String, List<String>> a = new LinkedHashMap<>();
    a.put("operator", Arrays.asList("view", "use"));
    a.put("viewer", Arrays.asList("view"));
    a.put("editor", Arrays.asList("view", "edit"));
    a.put("admin", Arrays.asList("view", "edit", "manage"));
    return a;
  }

  static class Denied extends RuntimeException {}

  static boolean can(Space s, Payroll.Template t, String p) {
    return t != null
        && s.access.get(t.family).getOrDefault(s.role, Collections.emptyList()).contains(p);
  }

  static void need(boolean allowed) {
    if (!allowed) throw new Denied();
  }

  static synchronized Space space(HttpExchange x) {
    long now = System.currentTimeMillis();
    spaces.values().removeIf(s -> now - s.touched > 3600000);
    String cookies = Optional.ofNullable(x.getRequestHeaders().getFirst("Cookie")).orElse("");
    for (String cookie : cookies.split(";")) {
      String[] kv = cookie.trim().split("=", 2);
      if (kv.length == 2 && kv[0].equals("payroll_designer_demo") && spaces.containsKey(kv[1])) {
        Space s = spaces.get(kv[1]);
        s.touched = now;
        return s;
      }
    }
    Payroll.check(spaces.size() < 400, "体验工作区繁忙，请稍后再试");
    String key = Payroll.uid();
    Space s = new Space();
    spaces.put(key, s);
    x.getResponseHeaders()
        .add("Set-Cookie", "payroll_designer_demo=" + key + "; Path=/; HttpOnly; SameSite=Strict");
    return s;
  }

  static byte[] bytes(InputStream in, int max) throws IOException {
    ByteArrayOutputStream b = new ByteArrayOutputStream();
    byte[] chunk = new byte[8192];
    int n;
    while ((n = in.read(chunk)) != -1) {
      Payroll.check(b.size() + n <= max, "内容超过大小限制");
      b.write(chunk, 0, n);
    }
    return b.toByteArray();
  }

  static void send(HttpExchange x, int code, String type, byte[] b) throws IOException {
    x.getResponseHeaders().set("Content-Type", type);
    x.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
    x.sendResponseHeaders(code, b.length);
    try (OutputStream out = x.getResponseBody()) {
      out.write(b);
    }
  }

  static void json(HttpExchange x, int code, Object o) throws IOException {
    send(x, code, "application/json; charset=utf-8", Payroll.JSON.toJson(o).getBytes(UTF_8));
  }

  static String f(JsonObject q, String k) {
    return Payroll.str(q, k);
  }

  static void audit(Space s, String op, String id, int rev) {
    audit(s, op, id, rev, "成功");
  }

  static void audit(Space s, String op, String id, int rev, String outcome) {
    Payroll.Template modified = s.templates.get(id);
    if (modified != null && outcome.equals("成功")) {
      modified.modifiedBy = s.role;
      modified.modifiedAt = Payroll.stamp();
    }
    s.log.add(
        Payroll.obj(
            "actor",
            s.role,
            "action",
            op,
            "id",
            id,
            "revision",
            rev,
            "time",
            Payroll.stamp(),
            "result",
            outcome));
    if (s.log.size() > 200) s.log.remove(0);
  }

  static Payroll.Task task(Space s, JsonObject q) {
    Payroll.Task k = s.tasks.get(f(q, "task"));
    need(k != null && k.owner.equals(s.role) && can(s, s.templates.get(k.template), "use"));
    return k;
  }

  static JsonObject info(Payroll.Task k) {
    return Payroll.obj(
        "id",
        k.id,
        "template",
        k.template,
        "name", k.name,
        "importCount", k.imports.size(),
        "month",
        k.month,
        "dept",
        k.dept,
        "selection",
        k.selection,
        "lastErrors",
        k.history.isEmpty() ? 0 : k.history.get(k.history.size() - 1).get("errors").getAsInt(),
        "confirmedVersion", k.confirmedVersion,
        "confirmed", k.confirmedVersion == 0 ? null : summary(k.history.get(k.confirmedVersion-1)),
        "count",
        k.people.size(),
        "rev",
        k.rev,
        "created",
        k.created,
        "sources",
        k.sources,
        "times",
        k.times,
        "versions",
        k.history.size(),
        "lastInput",
        k.history.isEmpty() ? 0 : k.history.get(k.history.size() - 1).get("input").getAsInt());
  }

  static JsonObject summary(JsonObject result) {
    return Payroll.obj("input", result.get("input"), "valid", result.get("valid"), "total", result.get("total"), "netTotal", result.get("netTotal"));
  }

  static void revision(int rev, JsonObject q) {
    Payroll.check(q.has("rev") && rev == q.get("rev").getAsInt(), "输入版本已变化，请重新打开或预览");
  }

  static Object api(String op, Space s, JsonObject q) throws Exception {
    Payroll.Template t = s.templates.get(f(q, "template"));
    switch (op) {
      case "role":
        Payroll.check(defaults().containsKey(f(q, "role")), "角色无效");
        s.role = f(q, "role");
        return Payroll.obj("role", s.role);
      case "experience":
        if (!s.initialized && s.role.equals("operator")) {
          if (s.tasks.isEmpty()) PayrollPortal.initialize(s);
          s.initialized = true;
        }
        return api("home", s, q);
      case "register":
        return PayrollPortal.register(s);
      case "peopleOptions":
        need(s.role.equals("operator") && can(s,t,"use"));
        return Payroll.task(new Payroll.Model(t),f(q,"month"),f(q,"dept"),t.people,false).people;
      case "dataset":
        return PayrollPortal.dataset(s,t,q);
      case "home":
        {
          List<JsonObject> cards = new ArrayList<>(), tasks = new ArrayList<>();
          for (Payroll.Template v : s.templates.values())
            if (can(s, v, "view")
                && (!v.state.equals("草稿") || can(s, v, "edit") || can(s, v, "manage")))
              cards.add(
                  Payroll.obj(
                      "id",
                      v.id,
                      "name",
                      v.name,
                      "state",
                      v.state,
                      "version",
                      v.version,
                      "family",
                      v.family,
                      "sheets",
                      v.sheets.size(),
                      "sources", v.sheets.stream().map(sheet -> sheet.source).collect(java.util.stream.Collectors.toList()),
                      "month", v.month, "lockMonth", v.lockMonth, "modifiedBy", v.modifiedBy, "modifiedAt", v.modifiedAt, "calculationType", v.calculationType,
                      "note",
                      v.note,
                      "rights",
                      s.access.get(v.family).get(s.role)));
          for (Payroll.Task k : s.tasks.values())
            if (k.owner.equals(s.role) && can(s, s.templates.get(k.template), "use"))
              tasks.add(info(k));
          return Payroll.obj(
              "role",
              s.role,
              "templates",
              cards,
              "tasks",
              tasks,
              "depts",
              Payroll.DEPTS,
              "months",
              Payroll.MONTHS,
              "items",
              Payroll.ITEMS,
              "fields",
              Payroll.FIELDS, "storeFields", Payroll.STORE_FIELDS, "originalFields", Payroll.ORIGINAL_FIELDS, "numberFields", Payroll.NUMBER_FIELDS);
        }
      case "structure":
        need(
            can(s, t, "view")
                && (!t.state.equals("草稿") || can(s, t, "edit") || can(s, t, "manage")));
        return t;
      case "draft":
        {
          boolean fresh = t == null && f(q, "template").isEmpty();
          need(fresh ? (s.role.equals("editor") || s.role.equals("admin")) : can(s, t, "edit"));
          Payroll.check(s.templates.size() < 30, "每个体验工作区最多 30 个模板版本");
          if (!fresh && t.state.equals("草稿")) return t;
          Payroll.Template d =
              fresh ? Payroll.JSON.fromJson(q.get("definition"), Payroll.Template.class) : t.copy();
          if (fresh) {
            new Payroll.Model(d);
            d.family = Payroll.uid();
            d.version = 1;
            s.access.put(d.family, defaults());
          } else {
            for (Payroll.Template v : s.templates.values())
              if (v.family.equals(d.family) && v.state.equals("草稿")) return v;
            d.version =
                s.templates.values().stream()
                        .filter(v -> v.family.equals(d.family))
                        .mapToInt(v -> v.version)
                        .max()
                        .orElse(0)
                    + 1;
          }
          d.id = Payroll.uid();
          d.state = "草稿";
          d.rev = 1;
          d.publishedAt = "";
          d.publishedBy = "";
          if (!fresh && s.designerFiles.containsKey(t.id)) {
            s.designerFiles.put(d.id, s.designerFiles.get(t.id));
            if (s.designerNeedsSync.contains(t.id)) s.designerNeedsSync.add(d.id);
          }
          s.templates.put(d.id, d);
          audit(s, "创建草稿", d.id, 1);
          return d;
        }
      case "save":
        {
          need(can(s, t, "edit") && t.state.equals("草稿"));
          revision(t.rev, q);
          Payroll.Template d = Payroll.JSON.fromJson(q.get("definition"), Payroll.Template.class);
          Payroll.Model model = new Payroll.Model(d);
          if (q.has("workbook") && q.get("workbook").getAsBoolean()) {
            Set<String> checked = new HashSet<>();
            for (Payroll.Col col : model.cols.values()) model.visit(col,new HashSet<>(),checked);
          }
          d.family = t.family;
          d.id = t.id;
          d.state = t.state;
          d.version = t.version;
          d.rev = t.rev + 1;
          if (q.has("designerFile")) {
            String file = f(q,"designerFile");
            Payroll.check(file.startsWith("UEsDB") && file.length() <= 12 * 1024 * 1024, "Designer 工作簿格式或大小无效");
            s.designerFiles.put(d.id,file);
            s.designerNeedsSync.remove(d.id);
          } else if (s.designerFiles.containsKey(d.id)) {
            s.designerNeedsSync.add(d.id);
          }
          s.templates.put(d.id, d);
          audit(s, "保存配置", d.id, d.rev);
          return d;
        }
      case "templateSamples": {
        need(can(s,t,"edit") && t.state.equals("草稿"));
        revision(t.rev,q);
        if (q.has("structureOnly") && q.get("structureOnly").getAsBoolean())
          return Payroll.obj("designerFile",s.designerFiles.get(t.id));
        Payroll.Model m = new Payroll.Model(t);
        Payroll.Task sample = Payroll.sampleTask(m);
        List<Map<String,Object>> rows = new ArrayList<>();
        for (Payroll.Person person : sample.people) rows.add(sample.data.get(person.key));
        return Payroll.obj("rows",rows,"maxRows",sample.data.size(),"designerFile",s.designerFiles.get(t.id),
            "needsSync",s.designerNeedsSync.contains(t.id));
      }
      case "previewTemplateBook": {
        need(can(s,t,"edit") && t.state.equals("草稿"));
        revision(t.rev,q);
        Payroll.Model model = new Payroll.Model(t);
        for(Payroll.Col c:model.cols.values()) model.visit(c,new HashSet<>(),new HashSet<>());
        Workbook wb = Payroll.workbook(model, Payroll.sampleTask(model));
        Payroll.recalc(wb);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        wb.save(bytes,SaveFileFormat.Sjs);
        return bytes.toByteArray();
      }
      case "test":
      case "publish":
        {
          need(can(s, t, op.equals("publish") ? "manage" : "edit") && t.state.equals("草稿"));
          revision(t.rev, q);
          Payroll.Model m = new Payroll.Model(t);
          if (op.equals("test")) {
            Payroll.Col c = m.cols.get(f(q, "col"));
            Payroll.check(c != null && c.mode.equals("formula"), "请选择公式列");
            m.visit(c, new HashSet<>(), new HashSet<>());
            Payroll.Task sample = Payroll.sampleTask(m);
            Workbook w = Payroll.workbook(m, sample);
            Payroll.recalc(w);
            List<Object> values = new ArrayList<>();
            for (int row = 0; row < sample.people.size(); row++) values.add(Payroll.value(w,m,c,row));
            return Payroll.obj(
                "values", values,
                "formula",
                m.formula(c, 2, sample.people.size()),
                "value",
                Payroll.value(w, m, c, 0),
                "key",
                sample.people.get(0).key);
          }
          m.validate();
          Payroll.check(!f(q, "note").trim().isEmpty(), "请填写版本说明");
          Payroll.check(
              s.access.get(t.family).values().stream().anyMatch(p -> p.contains("use")),
              "至少授权一个使用角色");
          Payroll.Task sample = Payroll.sampleTask(m);
          Workbook probe = Payroll.workbook(m, sample);
          Payroll.recalc(probe);
          for (Payroll.Col c : m.cols.values())
            if (c.mode.equals("formula")) {
              Object v = Payroll.value(probe, m, c, 0);
              Payroll.check(
                  v != null
                      && !v.toString().startsWith("#")
                      && (c.type.equals("text") || v instanceof Number),
                  m.location(c.id) + " 未通过样例类型或公式校验");
            }
          t.note = f(q, "note");
          t.state = "已发布";
          t.publishedBy = s.role;
          t.publishedAt = Payroll.stamp();
          t.rev++;
          audit(s, "发布核对模板", t.id, t.rev);
          return t;
        }
      case "inputRights":
        need(can(s,t,"manage"));
        return s.blockedInputs.getOrDefault(t.family,Collections.emptySet());
      case "saveInputRights": {
        need(can(s,t,"manage"));
        Payroll.Model model = new Payroll.Model(t);
        Set<String> denied = new HashSet<>(s.blockedInputs.getOrDefault(t.family,Collections.emptySet()));
        for (Payroll.Col col : model.cols.values()) if(col.canWrite()) denied.remove(col.id);
        for (JsonElement e:q.getAsJsonArray("denied")) {
          Payroll.Col col = model.cols.get(e.getAsString());
          Payroll.check(col != null && col.canWrite(),"该列不支持补录");
          denied.add(col.id);
        }
        s.blockedInputs.put(t.family,denied);
        audit(s,"保存补录字段权限",t.id,t.rev);
        return Payroll.obj("saved",true);
      }
      case "grants":
        need(can(s, t, "manage"));
        return s.access.get(t.family);
      case "authorize":
        {
          need(can(s, t, "manage"));
          Map<String, List<String>> next = new LinkedHashMap<>();
          JsonObject a = q.getAsJsonObject("grants");
          for (String role : defaults().keySet()) {
            List<String> rights = new ArrayList<>();
            for (JsonElement e : a.getAsJsonArray(role)) {
              String r = e.getAsString();
              Payroll.check(Arrays.asList("view", "use", "edit", "manage").contains(r), "未知权限");
              rights.add(r);
            }
            next.put(role, rights);
          }
          Payroll.check(
              next.get("admin").contains("manage") && next.get("admin").contains("view"),
              "须保留模板管理员入口");
          s.access.put(t.family, next);
          audit(s, "更新授权", t.id, t.rev);
          return next;
        }
      case "disable":
        need(can(s, t, "manage"));
        revision(t.rev, q);
        Payroll.check(t.state.equals("已发布"), "仅可停用已发布版本");
        t.state = "停用";
        t.rev++;
        audit(s, "停用版本", t.id, t.rev);
        return t;
      case "newTask":
        {
          need(s.role.equals("operator") && can(s, t, "use") && t.state.equals("已发布"));
          Payroll.check(s.tasks.size() < 20, "每个体验工作区最多创建 20 个任务");
          Payroll.Task k =
              Payroll.task(
                  new Payroll.Model(t),
                  f(q, "month"),
                  f(q, "dept"),
                  f(q, "people"),
                  q.has("simulate") && q.get("simulate").getAsBoolean());
          k.name = f(q,"name").trim();
          if (k.name.isEmpty()) k.name = k.month + " · " + t.name;
          Payroll.check(k.name.length() <= 80, "批次名称最多 80 字");
          s.tasks.put(k.id, k);
          audit(s, "加载任务快照", k.id, k.rev);
          return info(k);
        }
      case "audit":
        need(can(s, t, "manage"));
        Map<String, Set<String>> blockedInputs = new HashMap<>();
    List<JsonObject> log = new ArrayList<>();
        for (JsonObject e : s.log) if (f(e, "id").equals(t.id)) log.add(e);
        return log;
      default:
        break;
    }
    Payroll.Task k = task(s, q);
    t = s.templates.get(k.template);
    Payroll.Model m = new Payroll.Model(t);
    Set<String> blocked = s.blockedInputs.getOrDefault(t.family,Collections.emptySet());
    switch (op) {
      case "inputForm":
        return PayrollPortal.inputForm(t,k,blocked);
      case "task":
        return Payroll.obj(
            "task", info(k), "people", k.people, "definition", t, "imports", k.imports, "blockedInputs", blocked, "inputColumns", m.inputColumns(blocked));
      case "retry":
        {
          revision(k.rev, q);
          Payroll.Sheet sheet = m.sheets.get(f(q, "sheet"));
          Payroll.check(sheet != null && "加载失败".equals(k.sources.get(sheet.id)), "仅可重试失败来源");
          Payroll.load(k, sheet, false);
          k.rev++;
          audit(s, "重试来源", k.id, k.rev);
          return info(k);
        }
      case "scope":
        {
          revision(k.rev, q);
          Payroll.Task changed =
              Payroll.task(m, f(q, "month"), f(q, "dept"), f(q, "people"), false);
          if (changed.month.equals(k.month))
            for (Payroll.Person p : changed.people)
              if (k.data.containsKey(p.key))
                for (Payroll.Col c : m.cols.values())
                  if (c.canWrite() && k.data.get(p.key).containsKey(c.id))
                    changed.data.get(p.key).put(c.id, k.data.get(p.key).get(c.id));
          if (changed.month.equals(k.month))
            for (String key : k.origins.keySet())
              if (changed.data.containsKey(key.split("/")[0])) {
                changed.origins.put(key, k.origins.get(key));
                changed.editedAt.put(key, k.editedAt.get(key));
              }
          k.origins = changed.origins;
          k.editedAt = changed.editedAt;
          k.data = changed.data;
          k.people = changed.people;
          k.month = changed.month;
          k.dept = changed.dept;
          k.selection = changed.selection;
          k.sources = changed.sources;
          k.times = changed.times;
          k.rev++;
          audit(s, "变更范围", k.id, k.rev);
          return info(k);
        }
      case "exportResult":
        {
          int v = q.get("version").getAsInt();
          Payroll.check(v > 0 && v <= k.history.size(), "计算版本不存在");
          return PayrollPortal.export(t,k,k.history.get(v-1));
        }
      case "book":
        {
          Workbook w = Payroll.displayWorkbook(m, k);
          ByteArrayOutputStream out = new ByteArrayOutputStream();
          w.save(out, SaveFileFormat.Sjs);
          return out.toByteArray();
        }
      case "edit":
        {
          revision(k.rev, q);
          List<JsonObject> changes = new ArrayList<>();
          for (JsonElement e : q.getAsJsonArray("changes")) {
            JsonObject ch = e.getAsJsonObject();
            need(!blocked.contains(f(ch,"col")));
            checkEdit(k, m, ch);
            ch.addProperty("origin", "工作台手工补录");
            changes.add(ch);
          }
          apply(k, changes);
          audit(s, "编辑输入", k.id, k.rev);
          return info(k);
        }
      case "preview":
        return preview(k, m, q, blocked);
      case "commit":
        {
          revision(k.rev, q);
          Payroll.check(
              k.plan != null
                  && f(k.plan, "token").equals(f(q, "token"))
                  && k.plan.get("rev").getAsInt() == k.rev,
              "预览已失效，请重新匹配");
          List<JsonObject> changes = new ArrayList<>();
          for (JsonElement row : k.plan.getAsJsonArray("changes")) {
            JsonObject c = row.getAsJsonObject();
            need(!blocked.contains(f(c,"col")));
            checkEdit(k, m, c);
            changes.add(c);
          }
          Payroll.check(!changes.isEmpty(), "没有可提交记录");
          JsonObject record =
              Payroll.obj(
                  "at",
                  Payroll.stamp(),
                  "count",
                  changes.size(),
                  "source",
                  f(k.plan, "source"),
                  "target",
                  f(k.plan, "target"));
          apply(k, changes);
          k.imports.add(record);
          audit(s, "确认导入", k.id, k.rev);
          return info(k);
        }
      case "calculate":
        {
          revision(k.rev, q);
          if (!k.history.isEmpty()
              && k.history.get(k.history.size() - 1).get("input").getAsInt() == k.rev)
            return info(k);
          Payroll.check(k.history.size() < 25, "单任务最多保留 25 个计算版本");
          m.validate();
          JsonObject r = Payroll.result(m, k);
          k.history.add(r);
          audit(s, "主动计算", k.id, k.rev);
          return info(k);
        }
      case "refresh":
        revision(k.rev, q);
        return Payroll.result(m, k);
      case "confirmResult":
        {
          revision(k.rev, q);
          int v = q.get("version").getAsInt();
          Payroll.check(v > 0 && v <= k.history.size(), "计算版本不存在");
          k.confirmedVersion = v;
          audit(s, "结果回填 R" + v, k.id, k.rev);
          return info(k);
        }
      case "result":
        {
          int v = q.get("version").getAsInt();
          Payroll.check(v > 0 && v <= k.history.size(), "计算版本不存在");
          return k.history.get(v - 1);
        }
      default:
        throw new IllegalArgumentException("未知操作");
    }
  }

  static void checkEdit(Payroll.Task k, Payroll.Model m, JsonObject ch) {
    Payroll.Col c = m.cols.get(f(ch, "col"));
    need(
        c != null
            && c.canWrite()
            && k.data.containsKey(f(ch, "key"))
            && !m.owners.get(c.id).source.equals("param"));
    JsonElement v = ch.get("value");
    Payroll.check(v != null && (v.isJsonNull() || v.isJsonPrimitive()), "数据类型错误");
    if (!v.isJsonNull()) {
      if (c.type.equals("number"))
        Payroll.check(
            v.getAsJsonPrimitive().isNumber()
                && Double.isFinite(v.getAsDouble())
                && Math.abs(v.getAsDouble()) <= 1e9,
            "请输入有效数值");
      else
        Payroll.check(
            v.getAsJsonPrimitive().isString()
                && v.getAsString().length() <= 100
                && !v.getAsString().startsWith("="),
            "请输入普通文本");
    }
  }

  static void apply(Payroll.Task k, List<JsonObject> changes) {
    for (JsonObject ch : changes) {
      JsonElement v = ch.get("value");
      Object value =
          v.isJsonNull()
              ? null
              : v.getAsJsonPrimitive().isNumber() ? v.getAsDouble() : v.getAsString();
      k.data.get(f(ch, "key")).put(f(ch, "col"), value);
      String identity = f(ch, "key") + "/" + f(ch, "col");
      k.origins.put(identity, f(ch, "origin"));
      k.editedAt.put(identity, Payroll.stamp());
    }
    if (!changes.isEmpty()) {
      k.rev++;
      k.plan = null;
    }
  }

  static JsonObject preview(Payroll.Task k, Payroll.Model m, JsonObject q, Set<String> blocked) {
    revision(k.rev, q);
    Payroll.Sheet sheet = m.sheets.get(f(q, "target"));
    Payroll.check(sheet != null, "目标工作表不存在");
    JsonArray records = q.getAsJsonArray("rows");
    Payroll.check(records.size() <= 500, "最多预览 500 行");
    boolean replace = q.get("overwrite").getAsBoolean();
    List<JsonObject> diffs = new ArrayList<>(), changes = new ArrayList<>();
    Map<String, Integer> counts = new HashMap<>();
    for (JsonElement e : records) {
      JsonObject row = e.getAsJsonObject();
      counts.merge(f(row, "key") + "/" + f(row, "month"), 1, Integer::sum);
    }
    for (JsonElement e : records) {
      JsonObject row = e.getAsJsonObject();
      String key = f(row, "key"), period = f(row, "month"), reason = "";
      Map<String, Object> current = k.data.get(key);
      if (!period.equals(k.month)) reason = "所属期不符";
      else if (current == null) reason = "工号不在任务范围";
      else if (counts.get(key + "/" + period) > 1) reason = "同一工号和月份重复";
      int startDiff = diffs.size(), startChange = changes.size();
      boolean rowError = false;
      for (Map.Entry<String, JsonElement> entry : row.getAsJsonObject("values").entrySet()) {
        String id = entry.getKey(), issue = reason, status;
        Payroll.Col c = m.cols.get(id);
        JsonElement value = entry.getValue();
        JsonObject change = Payroll.obj("key", key, "col", id, "value", value);
        if (c == null || blocked.contains(id) || m.owners.get(id) != sheet || !c.canWrite()) issue = "映射目标不可写";
        if (issue.isEmpty())
          try {
            checkEdit(k, m, change);
          } catch (RuntimeException ex) {
            issue = "数值或文本类型错误";
          }
        Object before = current == null ? null : current.get(id);
        if (!issue.isEmpty()) {
          status = "异常";
          rowError = true;
        } else if (value.isJsonNull()) {
          status = "跳过";
          issue = "空单元格";
        } else if (before != null && Payroll.JSON.toJsonTree(before).equals(value)) {
          status = "跳过";
          issue = "数据一致";
        } else if (before != null && !replace) {
          status = "跳过";
          issue = "已有值，需确认覆盖";
        } else {
          status = before == null ? "新增" : "更新";
          String srcCol =
              row.has("sourceCols") ? Payroll.str(row.getAsJsonObject("sourceCols"), id) : "";
          change.addProperty("origin", f(q, "source") + "!" + srcCol + f(row, "row"));
          changes.add(change);
        }
        diffs.add(
            Payroll.obj(
                "row",
                row.get("row"),
                "key",
                current == null ? "范围外" : key,
                "col",
                c == null ? "未知" : c.name,
                "sourceCol",
                row.getAsJsonObject("sourceCols") == null
                    ? ""
                    : Payroll.str(row.getAsJsonObject("sourceCols"), id),
                "before",
                before,
                "after",
                current == null ? null : value,
                "status",
                status,
                "reason",
                issue));
      }
      if (rowError) {
        changes.subList(startChange, changes.size()).clear();
        for (JsonObject diff : diffs.subList(startDiff, diffs.size()))
          if (Arrays.asList("新增", "更新").contains(f(diff, "status"))) {
            diff.addProperty("status", "跳过");
            diff.addProperty("reason", "同一行含异常，整行跳过");
          }
      }
    }
    k.plan =
        Payroll.obj(
            "token",
            Payroll.uid(),
            "rev",
            k.rev,
            "source",
            f(q, "source"),
            "target",
            sheet.name,
            "changes",
            changes);
    return Payroll.obj("token", f(k.plan, "token"), "count", changes.size(), "diffs", diffs);
  }

  static void handle(HttpExchange x) throws IOException {
    String path = x.getRequestURI().getPath();
    try {
      if (path.startsWith("/api/")) {
        x.getResponseHeaders().set("Cache-Control", "no-store");
        Payroll.check(
            x.getRequestMethod().equals("POST")
                && "application/json".equals(x.getRequestHeaders().getFirst("Content-Type")),
            "请使用 JSON 请求");
        JsonObject q =
            JsonParser.parseString(new String(bytes(x.getRequestBody(), (path.equals("/api/save") ? 16 : 1) * 1024 * 1024), UTF_8))
                .getAsJsonObject();
        Space s = space(x);
        synchronized (s) {
          String op = path.substring(5);
          Object result;
          try {
            result = api(op, s, q);
          } catch (RuntimeException failure) {
            String id = f(q, "task");
            if (!s.tasks.containsKey(id)) id = f(q, "template");
            if (s.tasks.containsKey(id) || s.templates.containsKey(id))
              audit(
                  s,
                  op,
                  id,
                  s.tasks.containsKey(id) ? s.tasks.get(id).rev : s.templates.get(id).rev,
                  "未完成");
            throw failure;
          }
          if (result instanceof byte[]) send(x, 200, "application/octet-stream", (byte[]) result);
          else json(x, 200, result);
        }
      } else {
        if (path.equals("/")) path = "/index.html";
        if (path.equals("/runtime.js")) {
          send(
              x,
              200,
              "application/javascript",
              ("window.spreadLicense="
                      + Payroll.JSON.toJson(System.getenv("SPREADJS_LICENSE_KEY"))
                      + ";window.designerLicense=" + Payroll.JSON.toJson(System.getenv("DESIGNER_LICENSE_KEY")) + ";")
                  .getBytes(UTF_8));
          return;
        }
        if (path.contains("..") || !path.matches("/[a-zA-Z0-9/_.-]+\\.(html|js|css|xlsx|md|jpg|woff2)")) {
          json(x, 404, Payroll.obj("error", "页面不存在"));
          return;
        }
        try (InputStream in = PayrollServer.class.getResourceAsStream("/web" + path)) {
          if (in == null) {
            json(x, 404, Payroll.obj("error", "文件不存在"));
            return;
          }
          String ct =
              path.endsWith(".js")
                  ? "application/javascript"
                  : path.endsWith(".css")
                      ? "text/css"
                      : path.endsWith(".woff2") ? "font/woff2" : path.endsWith(".jpg") ? "image/jpeg" : path.endsWith(".html")
                          ? "text/html; charset=utf-8"
                          : "application/octet-stream";
          send(x, 200, ct, bytes(in, 32 * 1024 * 1024));
        }
      }
    } catch (Denied d) {
      json(x, 403, Payroll.obj("error", "当前角色无权访问此对象或字段"));
    } catch (IllegalArgumentException | IllegalStateException e) {
      json(x, 422, Payroll.obj("error", e.getMessage() == null ? "数据格式错误" : e.getMessage()));
    } catch (Exception e) {
      json(x, 500, Payroll.obj("error", "操作未完成，请检查模板配置后重试"));
    } finally {
      x.close();
    }
  }

  public static void main(String[] args) throws Exception {
    String license = System.getenv("GCEXCEL_LICENSE_KEY");
    if (license != null && !license.isEmpty()) Workbook.SetLicenseKey(license);
    int port = Integer.parseInt(System.getenv().getOrDefault("PORT", "18139"));
    HttpServer server =
        HttpServer.create(
            new InetSocketAddress(System.getenv().getOrDefault("BIND_HOST", "127.0.0.1"), port),
            64);
    server.createContext("/", PayrollServer::handle);
    server.setExecutor(Executors.newFixedThreadPool(8));
    server.start();
    System.out.println("月度算薪示例 http://127.0.0.1:" + port + "/");
    new CountDownLatch(1).await();
  }
}
