import {columnRule} from "./formula-rules.js";
import {loadEngine} from "./tasks.js";
import {
  $,
  esc,
  tag,
  field,
  input,
  select,
  opt,
  btn,
  top,
  table,
  panel,
  foot,
  box,
  check,
  val,
  on,
  view,
  modal,
  hide,
  go,
  tell,
  api,
  actions,
  store,
  letter,
  srcNames,
  labels,
  modes,
  rights,
  roles,
  date,
  run,
} from "./ui.js";
let draft,
  incoming = [],
  seed, attendanceSeed,
  step = 0,
  sheetId,
  colId,
  grants,
  replaceable = [];
const fieldsFor = profile => profile === "attendance-original" ? store.home.originalFields : profile === "store" ? store.home.storeFields : store.home.fields;
const uuid = (prefix) => prefix + crypto.randomUUID();
function allCols(t) {
  return t.sheets.flatMap((s) => s.cols.map((c, i) => ({ c, s, i })));
}
function exprLabel(expr) {
  return expr.replace(/\{([@#]?)([\w-]+)\}/g, (match, whole, id) => {
    const ref = allCols(draft).find((x) => x.c.id === id);
    return ref ? "[" + whole + ref.s.name + "." + ref.c.name + "]" : match;
  });
}
function exprIds(expr) {
  return expr
    .trim()
    .replace(/^=/, "")
    .replace(/\[([@#]?)([^\]]+)\]/g, (match, whole, name) => {
      const ref = allCols(draft).find(
        (x) => x.s.name + "." + x.c.name === name,
      );
      if (!ref) throw Error("引用失效 " + match);
      return "{" + whole + ref.c.id + "}";
    });
}
export async function importTemplate() {
  if (!["editor", "admin"].includes(store.home.role))
    throw Error("请切换至模板制作人或管理员");
  incoming = [];
  replaceable = store.home.templates.filter(t => t.state === "草稿" && t.rights.includes("edit"));
  attendanceSeed = null;
  const sample = store.home.templates.find((t) => t.id === "attendance-v1");
  if (sample) attendanceSeed = await api("structure", { template: sample.id });
  view(
    top("导入模板结构", "选择工作簿，核对表头并指定唯一工资主表。") +
      panel(
        "Excel 工作簿",
        '<div class="actions"><label class="button">选择 XLSX / CSV 文件 <input type="file" accept=".xlsx,.csv" id="tplfile" hidden></label>' +
          btn("使用示例工作簿", "loadTemplate") + btn("加载双表公式样例", "loadTrial") + btn("加载门店综合模板", "loadStore") +
          '<a href="/samples/attendance-template.xlsx" download>下载结构样表</a> <a href="/samples/formula-trial.xlsx" download>下载公式样表</a></div><div id="importpreview"></div>',
      ),
  );
  $("#tplfile").onchange = () =>
    run(async () => {
      const f = $("#tplfile").files[0];
      if (f) await readTemplate(f);
    });
}
async function readTemplate(file) {
  incoming = [];
  $("#importpreview").innerHTML = "";
  incoming = await readExcel(file);
  const valid = incoming.filter((s) => !s.issues.length);
  seed = attendanceSeed;
  const presetId = valid.some(s => s.name === "门店薪酬汇总") ? "store-v1"
    : valid.some(s => s.name === "算薪算税聚合表" && s.formulas.length === 32) ? "attendance-original-v1" : "";
  if (store.home.templates.some(t => t.id === presetId)) {
    const candidate = await api("structure", {template:presetId});
    if (candidate.sheets.every(s => {
      const input = valid.find(i => i.name === s.name);
      return input && s.cols.length === input.headers.length && s.cols.every((c,i) => c.name === input.headers[i]);
    })) seed = candidate;
  }
  $("#importpreview").innerHTML =
    '<div class="divider"></div><div class="grid">' +
    field("模板名称", input("tplname", seed && seed !== attendanceSeed ? seed.name : "月度考勤核对")) +
    field("导入内容", select("importMode", [["headers","仅导入表头"],["samples","保留试算数据与首行公式"]], seed?.profile === "attendance-original" ? "samples" : "headers")) +
    field("创建方式", select("replaceDraft", [["","新建草稿"], ...replaceable.map(t=>[t.id,"覆盖草稿 · "+t.name+" · "+t.sheets+" 表"])], "")) +
    field(
      "工资主表",
      select(
        "mainPick",
        valid.map((s) => s.name),
        valid[0]?.name,
      ),
    ) +
    "</div>" +
    table(
      ["保留", "工作表", "结构预览"],
      incoming.map((s, i) => [
        '<input type="checkbox" id="keep' +
          i +
          '" ' +
          (s.issues.length ? "disabled" : "checked") +
          ' aria-label="保留 ' +
          esc(s.name) +
          '">',
        esc(s.name),
        s.issues.length
          ? esc(s.issues.join("；"))
          : "<details><summary>" +
            s.headers.length + " 列 · 共 " + s.recordCount + " 行 · 试算 " + Math.min(s.recordCount,50) + " 行 · 查看表头</summary>" +
            esc(s.headers.join(" / ")) +
            "</details>" +
            esc(s.warnings.join(" ")),
      ]),
    ) +
    box(
      "仅表头模式清除文件明细。保留模式在本会话保存各表前 50 行试算输入，并将支持的首行公式转换为列规则。正式批次按授权人员与月份重新加载。",
    ) +
    check("scrub", "我已核对导入范围，保留模式下仅提供虚构试算数据") +
    foot(
      btn("取消", "center") + btn("确认结构并建草稿", "createDraft", "primary"),
    );
}
actions.loadTrial = async () => readTemplate(await (await fetch("/samples/formula-trial.xlsx")).blob());
actions.loadStore = async () => readTemplate(await (await fetch("/samples/store-payroll.xlsx")).blob());

function importFormula(formula, owner, sheets, tables) {
  // The store sample joins monthly source tables by employee key. The server performs
  // that same join when loading each snapshot, so a matched source column is row-aligned.
  if (seed?.profile === "store" && owner.name === "门店薪酬汇总") {
    formula = formula.replace(/INDEX\('([^']+)'!([A-Z]{1,3})\$2:\2\$101,MATCH\(\$A2,'\1'!A\$2:A\$101,0\)\)/g,
      (expr, name, column) => {
        const source = sheets.find(s => s.name === name);
        return ["att", "salary"].includes(source?.source) && source.cols[0].field === "key"
          ? "'" + name + "'!" + column + "2" : expr;
      });
  }
  return columnRule(formula,owner,{sheets},2,50,tables);
}
actions.loadTemplate = async () =>
  readTemplate(await (await fetch("/samples/attendance-template.xlsx")).blob());
actions.createDraft = async () => {
  if (!on("scrub")) throw Error("请先确认工作簿的导入范围");
  const chosen = incoming.filter((s, i) => on("keep" + i));
  if (!chosen.some((s) => s.name === val("mainPick")))
    throw Error("主表必须保留");
  const preserve = val("importMode") === "samples";
  const preset = preserve && seed?.profile === "attendance-original";
  const basis = !preserve && seed?.profile === "attendance-original" ? attendanceSeed : seed;
  const idMap = new Map(),
    matches = new Map();
  const sheets = chosen.map((s) => {
    const orig = basis?.sheets.find((x) => x.name === s.name);
    return {
      id: uuid("s"),
      name: s.name,
      source: preset || seed?.profile === "store" ? orig?.source || "" : "",
      tableName: preset ? s.tables[0]?.name : undefined,
      cols: s.headers.map((name) => {
        const old = orig?.cols.find((c) => c.name === name),
          id = uuid("c");
        if (old) {
          idMap.set(old.id, id);
          matches.set(id, old);
        }
        return {
          id,
          name,
          type: old?.type ?? "number",
          mode: old?.mode ?? "pending",
          field: old?.field ?? "",
          expr: "",
          writable: old?.writable ?? false,
        };
      }),
    };
  });
  for (const { c } of allCols({ sheets })) {
    const old = matches.get(c.id);
    if (old)
      c.expr = old.expr.replace(
        /\{([@#]?)([\w-]+)\}/g,
        (_, range, id) => "{" + range + (idMap.get(id) || id) + "}",
      );
  }
  const bindings = Object.fromEntries(
    Object.entries(basis?.bindings ?? {})
      .filter(([, v]) => idMap.has(v))
      .map(([k, v]) => [k, idMap.get(v)]),
  );
  const tables = chosen.flatMap(input=>input.tables || []);
  const sampleData = {};
  if (preserve) {
    for (const [i, sheet] of sheets.entries()) {
      const input = chosen[i];
      for (const [j, col] of sheet.cols.entries()) {
        if (input.formulas.includes(j)) {
          try {
            if (!input.firstFormulas?.[j]) throw Error("首个数据行缺少公式");
            col.expr = importFormula(input.firstFormulas[j], sheet, sheets, tables);
            if (preset) col.firstFormula = input.firstFormulas[j];
            if (!preset && input.formulaTypes?.[j]) col.type = input.formulaTypes[j];
          } catch (error) {
            throw Error(sheet.name + "!" + letter(j) + "2 · " + error.message + "。可选择仅导入表头后手工配置。");
          }
          col.mode = "formula";
        } else {
          if (preset && col.mode === "formula") {
            col.mode = "manual";
            col.expr = "";
          }
          const values = Array.from({length:Math.min(50,input.recordCount)}, () => null);
          for (const row of input.rows) {
            if (row.row > 51) continue;
            const value = row.values[j];
            if (value != null && typeof value === "object") throw Error(sheet.name + "!" + letter(j) + row.row + " 包含错误值");
            values[row.row-2] = value ?? null;
          }
          if (preset && sheet.source === "param") {
            sheet.parameterRows ??= Array.from({length:values.length}, () => ({}));
            values.forEach((v,r) => sheet.parameterRows[r][col.id]=v);
          } else if (seed?.profile === "store" && sheet.source === "param") {
            if (typeof values[0] !== "number" || !Number.isFinite(values[0]))
              throw Error(sheet.name + "!" + letter(j) + "2 须为数值参数");
            col.expr = String(values[0]);
          } else sampleData[col.id] = values;
          if (col.mode === "pending") {
            col.mode = "manual";
            col.type = values.some(v=>typeof v === "string") ? "text" : "number";
          }
        }
      }
    }
  }
  const definition = {
      name: val("tplname"),
      ...(preset || seed?.profile === "store" ? {profile:seed.profile, calculationType:seed.calculationType} : {}),
      sheets,
      main: sheets.find((s) => s.name === val("mainPick")).id,
      bindings,
      month: "2026-11",
      dept: "全部",
      people: "",
      scrub: true,
      note: preset ? seed.note : "",
      sampleData,
    };
  const target = val("replaceDraft");
  if (target) {
    const previous = await api("structure", {template:target});
    modal("覆盖草稿 " + previous.name,
      box("将替换原有 " + previous.sheets.length + " 张表及其字段绑定、筛选规则和试算数据。新结构为 " + sheets.length + " 张表。") +
      foot(btn("取消","close") + btn("确认覆盖","replaceStructure","primary")));
    actions.replaceStructure = async () => {
      const saved = await api("save",{template:target, rev:previous.rev,definition});
      hide(); go("edit", saved.id);
    };
    return;
  }
  draft = await api("draft", {definition});
  go("edit", draft.id);
};
function candidate(s) {
  const n = s.name + " " + s.cols.map((c) => c.name).join(" ");
  if (s.id === draft.main) return "";
  if (/参数名称|参数表/.test(n)) return "param";
  if (/考勤统计|实际出勤/.test(n)) return "att";
  if (/薪资表|高温补贴/.test(n)) return "salary";
  if (/员工信息|员工档案|岗位/.test(n)) return "staff";
  if (/记录状态|流程/.test(n)) return "flow";
  return "";
}
export async function editor(id) {
  draft = await api("structure", { template: id });
  if (
    draft.state !== "草稿" ||
    !store.home.templates.find((t) => t.id === id)?.rights.includes("edit")
  )
    throw Error("当前版本不可编辑");
  step = 0;
  sheetId = draft.main;
  colId = draft.sheets.find((s) => s.id === sheetId).cols[0].id;
  draw();
}
const steps = ["关联来源", "列函数", "薪酬项绑定", "筛选规则"];
function draw() {
  const body = [sources, columns, bindings, filters][step]();
  view(
    top(
      draft.name + " · V" + draft.version,
      "模板草稿 · 保存配置后可由管理员校验并发布。",
      btn("编辑工作簿", "editDraftBook", "primary") + btn("试算工作簿", "templateBook") + btn("查看结构", "structure", "", draft.id),
    ) +
      '<div class="steps">' +
      steps
        .map((s, i) => btn(i + 1 + "　" + s, "step", step === i ? "on" : "", i))
        .join("") +
      "</div>" +
      panel(steps[step], body) +
      foot(
        btn("保存草稿", "save") +
          (step < 3
            ? btn("保存并继续", "next", "primary")
            : store.home.role === "admin"
              ? btn("权限与发布", "toManage", "primary")
              : btn("完成配置", "finish", "primary")),
      ),
  );
  if (step === 1) {
    $("#sheetSel").onchange = () =>
      run(async () => {
        captureCol();
        sheetId = val("sheetSel");
        colId = draft.sheets.find((s) => s.id === sheetId).cols[0].id;
        draw();
      });
    $("#colSel").onchange = () =>
      run(async () => {
        const id = val("colSel");
        captureCol();
        colId = id;
        draw();
      });
    $("#mode").onchange = () => {
      captureCol();
      draw();
    };
  }
}
function sources() {
  return (
    box(
      "根据工作表名称和表头推荐候选。确认关联后，系统会在任务中按工号与所属期加载合成数据。",
    ) +
    table(
      ["工作表", "推荐理由", "关联来源"],
      draft.sheets.map((s, i) => {
        const rec = candidate(s);
        return [
          esc(s.name),
          rec ? "表名或字段匹配「" + srcNames[rec] + "」" : "可排除或手动选择",
          select("source" + i, Object.entries(srcNames), s.source) +
            (rec ? " " + btn("采用推荐", "recommend", "link", i) : ""),
        ];
      }),
    )
  );
}
actions.recommend = (i) => {
  $("#source" + i).value = candidate(draft.sheets[Number(i)]);
};
function selected() {
  const s = draft.sheets.find((s) => s.id === sheetId);
  return { s, c: s.cols.find((c) => c.id === colId) };
}
function columns() {
  const { s, c } = selected();
  const refChoices = allCols(draft)
    .filter((x) => x.c.id !== c.id && x.c.mode !== "pending")
    .map((x) => [
      "[" + x.s.name + "." + x.c.name + "]",
      x.s.name + " · " + x.c.name,
    ]);
  let config = "";
  if (c.mode === "formula")
    config =
      field(
        "公式",
        '<textarea rows="3" id="expression" placeholder="ROUND([表名.时薪]*[表名.工时],2)">' +
          esc(exprLabel(c.expr)) +
          "</textarea>",
      ) +
      '<div class="actions gap">' +
      select("refpick", refChoices, "") +
      btn("插入列引用", "insertRef") +
      btn("样例试算", "probe") + btn("预览整列填充", "fillPreview") +
      "</div><small>支持四则运算、ROUND、SUM、IF、IFERROR、XLOOKUP、INDEX、MATCH 等。用 [@表名.列名] 引用整列数据区。</small>";
  if (c.mode === "source")
    config =
      field(
        "来源字段",
        select(
          "sourceField",
          [
            ["", "请选择"],
            ...(fieldsFor(draft.profile)[s.source] || []).map((v) => [v, labels[v]]),
          ],
          c.field,
        ),
      ) +
      (s.source !== "param" && c.type === "number"
        ? check("writable", "允许经办人修改或导入本字段", c.writable)
        : "");
  return (
    '<div class="column-headers" role="group" aria-label="选择工作表列">' +
    s.cols.map((column,index) => btn(letter(index) + "　" + column.name, "pickColumn", column.id === c.id ? "chosen" : "",column.id)).join("") +
    '</div><div class="grid">' +
    field(
      "工作表",
      select(
        "sheetSel",
        draft.sheets.map((s) => [s.id, s.name]),
        s.id,
      ),
    ) +
    field(
      "目标列",
      select(
        "colSel",
        s.cols.map((c, i) => [c.id, letter(i) + " · " + c.name]),
        c.id,
      ),
    ) +
    '</div><div class="divider"></div><div class="grid">' +
    field("列名", input("colName", c.name)) +
    field("规则类型", select("mode", Object.entries(modes), c.mode)) +
    field(
      "字段类型",
      select(
        "ctype",
        [
          ["number", "数值"],
          ["text", "文本"],
        ],
        c.type,
      ),
    ) +
    '</div><div class="gap">' +
    config +
    '</div><div class="actions">' +
    btn("在此前插列", "addCol") +
    btn("向左移动", "moveCol") +
    btn("删除此列", "removeCol") +
    "</div>"
  );
}
function captureCol() {
  const { c } = selected();
  const old = c.mode;
  c.name = val("colName").trim();
  if (!c.name) throw Error("列名不能为空");
  c.type = val("ctype");
  if (old === "formula" && $("#expression"))
    c.expr = exprIds(val("expression"));
  if (old === "source" && $("#sourceField")) {
    c.field = val("sourceField");
    c.writable = on("writable");
  }
  c.mode = val("mode");
  if (c.mode !== "formula") c.expr = "";
}
function bindings() {
  const s = draft.sheets.find((s) => s.id === draft.main);
  return (
    field("计算类型", select("calculationType", [["income","收入核对"],["net","虚构实发试算"],["afterTax","含税试算"]], draft.calculationType)) +
    box("收入小计必填。实发试算须绑定实发列，含税试算还须绑定税额列；实际制度由模板制作人配置。") +
    btn("匹配同名字段", "matchBindings") +
    table(
      ["薪酬字典项", "精度", "主表输出列", "发布校验", "人员明细"],
      Object.entries(store.home.items).map(([key, name]) => [
        esc(name) + (key === "subtotal" ? " · 必填" : ""),
        "数值 · 2 位",
        select(
          "bind" + key,
          [
            ["", "未绑定"],
            ...s.cols
              .filter((c) => c.type === "number" && c.mode !== "pending")
              .map((c) => [c.id, letter(s.cols.indexOf(c)) + " · " + c.name]),
          ],
          draft.bindings[key],
        ),
        key === "subtotal" ? "必填" : check("required"+key,"必填", draft.requiredItems?.includes(key)),
        check("visible"+key,"展示", !draft.hiddenItems?.includes(key)),
      ]),
    )
  );
}
actions.matchBindings = () => {
  const sheet = draft.sheets.find(s=>s.id===draft.main);
  for (const [item,label] of Object.entries(store.home.items)) {
    const names = item === "subtotal" ? ["应发金额","已配置收入小计"] : [label];
    const column = sheet.cols.find(c=>names.includes(c.name) && c.type==="number" && c.mode !== "pending");
    if (column) $("#bind"+item).value = column.id;
  }
};
function filters() {
  return (
    '<div class="grid">' +
    field(
      "默认所属期（必填）",
      select("defaultMonth", store.home.months, draft.month),
    ) +
    field(
      "部门范围（必填）",
      select("defaultDept", ["全部", ...store.home.depts], draft.dept),
    ) +
    field(
      "指定人员（留空使用授权范围）",
      input("defaultPeople", draft.people, "E001,E002"),
    ) +
    '</div><div class="checks gap">' +
    check("lockMonth", "锁定所属期", draft.lockMonth) +
    check("lockDept", "锁定部门", draft.lockDept) +
    check("lockPeople", "锁定人员", draft.lockPeople) +
    "</div>" +
    table(
      ["来源", "筛选条件"],
      draft.sheets
        .filter((s) => s.source)
        .map((s) => [
          esc(s.name),
          ["salary", "att", "flow"].includes(s.source)
            ? "任务所属期 × 授权人员"
            : "任务快照时点",
        ]),
    ) +
    '<p class="note gap">人员范围取模板预设、任务选择与当前数据授权的交集。</p>'
  );
}
function capture() {
  if (step === 0) {
    draft.sheets.forEach((s, i) => {
      s.source = val("source" + i);
      for (const c of s.cols) {
        const match = (fieldsFor(draft.profile)[s.source] || []).find(
          (f) => labels[f] === c.name,
        );
        if (match && c.mode === "pending") {
          c.mode = "source";
          c.field = match;
          c.type = store.home.numberFields.includes(match)
            ? "number"
            : "text";
        }
      }
    });
  } else if (step === 1) captureCol();
  else if (step === 2) {
    draft.calculationType = val("calculationType");
    draft.requiredItems = [];
    draft.hiddenItems = [];
    for (const k of Object.keys(store.home.items)) {
      draft.bindings[k] = val("bind" + k);
      if (on("required"+k)) draft.requiredItems.push(k);
      if (!on("visible"+k)) draft.hiddenItems.push(k);
    }
  } else {
    draft.month = val("defaultMonth");
    draft.dept = val("defaultDept");
    draft.people = val("defaultPeople");
    for (const k of ["lockMonth", "lockDept", "lockPeople"]) draft[k] = on(k);
  }
}
async function save() {
  capture();
  draft = await api("save", {
    template: draft.id,
    rev: draft.rev,
    definition: draft,
  });
}
Object.assign(actions, {
  step: async (id) => {
    await save();
    step = Number(id);
    draw();
  },
  save: async () => {
    await save();
    draw();
    tell("草稿已保存");
  },
  next: async () => {
    await save();
    step++;
    draw();
  },
  finish: async () => {
    await save();
    go("templates");
  },
  editDraftBook: async () => {await save();go("design",draft.id);},
  toManage: async () => {
    await save();
    go("manage", draft.id);
  },
  pickColumn: id => {
    captureCol();
    colId = id;
    draw();
    document.querySelector(".column-headers .chosen")?.scrollIntoView({block:"nearest",inline:"nearest"});
  },
  insertRef: () => {
    const el = $("#expression");
    el.setRangeText(val("refpick"), el.selectionStart, el.selectionEnd, "end");
    el.focus();
  },
  fillPreview: async () => {
    await save();
    const r = await api("test", {template:draft.id, col:colId, rev:draft.rev});
    modal("整列填充预览", box("仅更新模板的试算副本。将按选定列规则覆盖 " + r.values.length + " 个试算行。") +
      table(["数据行","新值"],r.values.map((v,i)=>[i+2,esc(v ?? "空")])) +
      foot(btn("取消","close") + btn("执行试算填充","applyFill","primary")));
    actions.applyFill = async () => {
      draft.sampleData[colId] = r.values;
      draft = await api("save",{template:draft.id, rev:draft.rev,definition:draft});
      hide(); tell("已填充试算副本");
    };
  },
  probe: async () => {
    await save();
    const r = await api("test", {
      template: draft.id,
      col: colId,
      rev: draft.rev,
    });
    modal(
      "合成样例试算",
      box("首行 " + r.key + " · 样例结果 " + r.value + " · 试算 " + r.values.length + " 行") +
        "<code>" +
        esc(r.formula) +
        "</code>",
    );
  },
  addCol: () => {
    captureCol();
    const { s, c } = selected(),
      d = {
        id: uuid("c"),
        name: "新增列" + (s.cols.length + 1),
        type: "number",
        mode: "manual",
        field: "",
        expr: "",
        writable: false,
      };
    s.cols.splice(s.cols.indexOf(c), 0, d);
    colId = d.id;
    draw();
  },
  moveCol: () => {
    captureCol();
    const { s, c } = selected(),
      i = s.cols.indexOf(c);
    if (i) {
      s.cols.splice(i, 1);
      s.cols.splice(i - 1, 0, c);
    }
    draw();
  },
  removeCol: () => {
    const { s, c } = selected();
    if (s.cols.length < 2) throw Error("请至少保留一列");
    modal(
      "删除列 " + c.name,
      box("关联公式和薪酬项将标记失效，修复后才能发布。") +
        foot(
          btn("取消", "close") + btn("删除草稿列", "confirmDelete", "primary"),
        ),
    );
  },
  confirmDelete: () => {
    const { s, c } = selected();
    s.cols.splice(s.cols.indexOf(c), 1);
    colId = s.cols[0].id;
    hide();
    draw();
  },
});
export async function structure(id) {
  const t = await api("structure", { template: id });
  view(
    top(
      t.name + " · V" + t.version,
      "模板结构预览 · 不含任务明细。",
      btn("返回模板中心", "center"),
    ) +
      panel(
        "工作表",
        t.sheets
          .map(
            (s) =>
              "<details><summary>" +
              esc(s.name) +
              "　" +
              s.cols.length +
              " 列　" +
              (s.id === t.main ? "工资主表" : srcNames[s.source]) +
              "</summary>" +
              table(
                ["坐标", "字段", "规则"],
                s.cols.map((c, i) => [letter(i), esc(c.name), modes[c.mode]]),
              ) +
              "</details>",
          )
          .join(""),
      ) +
      panel(
        "版本说明",
        esc(t.note || "草稿") +
          (t.publishedAt
            ? '<p class="note">' +
              date(t.publishedAt) +
              " · " +
              roles[t.publishedBy] +
              "</p>"
            : ""),
      ),
  );
}
function isInputColumn(c) {
  return !["key","month"].includes(c.field) &&
    !["工号","员工ID","证件号码","所属期","考勤月份"].includes(c.name) &&
    (c.mode === "manual" || c.mode === "source" && c.type === "number" && c.writable);
}
export async function manage(id) {
  draft = await api("structure", { template: id });
  grants = await api("grants", { template: id });
  const [audit,denied] = await Promise.all([api("audit",{template:id}),api("inputRights",{template:id})]);
  const editable = allCols(draft).filter(({s,c}) => s.source !== "param" && isInputColumn(c));
  view(
    top(
      "权限与发布",
      draft.name + " · V" + draft.version + " · " + draft.state,
      (store.home.templates.find(t=>t.id===id)?.rights.includes("edit") ? btn("打开编辑","openDesign","primary",id) : "") + btn("返回模板中心", "center"),
    ) +
      panel(
        "模板访问权限",
        table(
          ["演示角色", ...Object.values(rights)],
          Object.entries(roles).map(([r, n]) => [
            n,
            ...Object.keys(rights).map(
              (p) =>
                '<input aria-label="' +
                n +
                " " +
                rights[p] +
                '" id="g_' +
                r +
                "_" +
                p +
                '" type="checkbox" ' +
                (grants[r].includes(p) ? "checked" : "") +
                ">",
            ),
          ]),
        ) +
          '<p class="note gap">人员与工资字段权限独立校验。仅经办人拥有本演示组织的数据权限。</p>' +
          foot(btn("保存授权", "grant", "primary")),
      ) +
      panel("工作簿数据编辑范围",editable.length ?
        table(["工作表","可补录字段","允许经办人写入"],editable.map(({s,c})=>[esc(s.name),esc(c.name),
          '<input data-input-right type="checkbox" aria-label="允许补录 '+esc(c.name)+'" value="'+esc(c.id)+'" '+(denied.includes(c.id)?"":"checked")+'>'])) +
        foot(btn("保存字段权限","saveInputRights","primary")) : box("当前模板没有手填列或可补录的来源字段。")) +
      panel(
        "版本发布",
        draft.state === "草稿"
          ? box(
              "发布前检查主表、列规则、核对项、期间与授权。此版本仅用于收入核对。",
            ) +
              field(
                "版本说明",
                input("releaseNote", draft.note, "描述本次规则或来源变更"),
              ) +
              foot(btn("校验并发布", "publish", "primary"))
          : esc(draft.note) +
              (draft.state === "已发布"
                ? foot(btn("停用此版本", "disable"))
                : ""),
      ) +
      panel(
        "版本操作记录",
        audit.length
          ? table(
              ["时点", "角色", "操作", "结果"],
              audit
                .slice()
                .reverse()
                .map((e) => [
                  date(e.time),
                  roles[e.actor],
                  esc(e.action),
                  esc(e.result),
                ]),
            )
          : '<p class="muted">此版本暂无操作记录。</p>',
      ),
  );
}
actions.templateBook = async () => {
  await save();
  const file=await api("previewTemplateBook",{template:draft.id,rev:draft.rev},true);
  await loadEngine();
  modal(draft.name+" · 工作簿制作",'<div class="preview-workspace"><div><label>数据集与引用</label>'+
    draft.sheets.map(s=>'<p>'+btn(s.name,"selectSampleSheet","link",s.id)+'<small>'+esc(srcNames[s.source]||"工作簿数据")+' · '+s.cols.length+' 列</small></p>').join("")+
    '</div><div id="templateGrid"></div></div>'+
    '<p class="note" id="sampleStatus" role="status">正在加载试算工作簿…</p>' +
    foot(btn("保存试算输入","saveSampleInputs") + btn("配置所选列","configureCell","primary")));
  const dialog=$("#dialog");
  dialog.classList.add("wide-dialog");
  const controls = [...dialog.querySelectorAll("button[data-act]:not([data-act=close])")];
  controls.forEach(control => control.disabled = true);
  const book=new GC.Spread.Sheets.Workbook($("#templateGrid"),{sheetCount:1,newTabVisible:false});
  dialog.addEventListener("close",()=>{book.destroy();dialog.classList.remove("wide-dialog")},{once:true});
  try {
    await new Promise((resolve,reject)=>book.open(new File([file],"template.sjs"),resolve,()=>reject(Error("工作簿打开失败"))));
    const inputs = [];
    const S = GC.Spread.Sheets;
    const mainGrid = book.getSheetFromName(draft.sheets.find(s => s.id === draft.main).name);
    const sampleRows = mainGrid.getUsedRange(S.UsedRangeType.data).rowCount - 1;
    for (const sheet of draft.sheets){
      const grid=book.getSheetFromName(sheet.name);
      grid.options.isProtected=true;
      grid.frozenRowCount(1); grid.setColumnCount(sheet.cols.length);
      grid.getRange(0,0,1,sheet.cols.length).backColor("#f4e9f1").foreColor("#691548");
      const used = grid.getUsedRange(S.UsedRangeType.data);
      const rows = sheet.source === "param" ? sheet.parameterRows?.length ?? 1 : Math.min(50, Math.max(1, sampleRows, used.row + used.rowCount - 1));
      grid.setRowCount(rows + 1);
      grid.options.clipBoardOptions = S.ClipboardPasteOptions.values;
      sheet.cols.forEach((c,i) => {
        grid.setColumnWidth(i,Math.max(95,c.name.length*15+22));
        if (!rows || sheet.source === "param" || !isInputColumn(c)) return;
        grid.getRange(1,i,rows,1).locked(false).backColor("#e9f3ff");
        const values = Array.from({length:rows}, (_,r) => grid.getValue(r+1,i) ?? null);
        inputs.push({grid, column:c, index:i, values});
      });
    }
    book.options.newTabVisible=false; book.options.tabEditable=false;
    book.setActiveSheet(draft.sheets.find(s=>s.id===sheetId)?.name||draft.sheets[0].name);
    book.refresh();
    actions.selectSampleSheet = id => {
      const sheet = draft.sheets.find(s => s.id === id);
      book.setActiveSheet(sheet.name);
      const grid = book.getActiveSheet();
      const input = inputs.find(i => i.grid === grid);
      grid.setActiveCell(1,input?.index ?? 0);
      book.focus();
    };
    async function saveSamples() {
      book.getActiveSheet().endEdit();
      const data = {...draft.sampleData};
      const changes = [];
      for (const input of inputs) {
        const {grid,column,index,values} = input;
        const updated = values.map((value,r) => {
          const next = grid.getValue(r+1,index) ?? null;
          if (grid.getFormula(r+1,index) || (next != null && (column.type === "number"
              ? typeof next !== "number" || !Number.isFinite(next)
              : typeof next !== "string" || next.startsWith("="))))
            throw Error(grid.name()+"!"+letter(index)+(r+2)+" 请输入有效"+(column.type==="number"?"数值":"文本"));
          return next;
        });
        if (updated.some((v,r)=>v!==values[r])) {
          data[column.id] = updated;
          changes.push([input,updated]);
        }
      }
      if (changes.length) {
        draft = await api("save",{template:draft.id,rev:draft.rev,definition:{...draft,sampleData:data}});
        for (const [input,values] of changes) input.values=values;
      }
    }
    actions.saveSampleInputs=async()=>{
      try {
        await saveSamples();
        $("#sampleStatus").textContent = "试算输入已保存";
      } catch (error) {
        $("#sampleStatus").textContent = error.message;
        throw error;
      }
    };
    actions.configureCell=async()=>{
      await saveSamples();
      const sh=book.getActiveSheet(), sheet=draft.sheets.find(s=>s.name===sh.name());
      const column=sheet?.cols[sh.getActiveColumnIndex()];
      if (!column) throw Error("请选择业务工作表中的一列");
      sheetId=sheet.id; colId=column.id; step=1; hide(); draw();
    };
    controls.forEach(control => control.disabled = false);
    $("#sampleStatus").textContent = "选择左侧的考勤或薪资表，在蓝色输入格修改或粘贴数据，再保存试算输入。";
  } catch (error) { hide(); throw error; }
};
actions.saveInputRights = async () => {
  const denied=[...document.querySelectorAll("[data-input-right]")].filter(el=>!el.checked).map(el=>el.value);
  await api("saveInputRights",{template:draft.id,denied});
  tell("补录字段权限已保存，对使用此模板的批次生效");
};
actions.grant = async () => {
  for (const r of Object.keys(roles))
    grants[r] = Object.keys(rights).filter((p) => on("g_" + r + "_" + p));
  await api("authorize", { template: draft.id, grants });
  await manage(draft.id);
  tell("模板授权已更新");
};
actions.publish = async () => {
  await api("publish", {
    template: draft.id,
    rev: draft.rev,
    note: val("releaseNote"),
  });
  await manage(draft.id);
  tell("核对模板已发布");
};
actions.disable = () =>
  modal(
    "停用模板版本",
    box("停用后不能新建任务。既有任务继续使用固定版本。") +
      foot(btn("取消", "close") + btn("确认停用", "confirmDisable", "primary")),
  );
actions.confirmDisable = async () => {
  await api("disable", { template: draft.id, rev: draft.rev });
  hide();
  await manage(draft.id);
};
