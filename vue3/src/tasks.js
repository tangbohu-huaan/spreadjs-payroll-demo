import {applyTemplateLayout} from "./template-layout.js";
import {
  $,
  esc,
  tag,
  field,
  input,
  select,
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
  downloadFile,
  actions,
  store,
  date,
  money,
  srcNames,
  modes,
  run,
  letter,
} from "./ui.js";
let ctx,
  spread,
  designer,
  releaseRibbonLayout,
  previewShown = false,
  baseline = [],
  pendingSave = Promise.resolve(),
  timer,
  engine,
  focusCell,
  imported = [],
  plan,
  report,
  filter = "全部",
  showVersion;
function canWrite(c) {
  return ctx.inputColumns[c.id] === c.id;
}
function scopeForm(t, k) {
  const members = k?.selection ?? t.people;
  return (
    '<div class="grid">' +
    field(
      "算薪所属期",
      select("month", store.home.months, k?.month || t.month, t.lockMonth),
    ) +
    field(
      "部门",
      select(
        "dept",
        t.dept === "全部" ? ["全部", ...store.home.depts] : [t.dept],
        k?.dept || t.dept,
        t.lockDept,
      ),
    ) +
    field(
      "工号范围（可选）",
      input("people", members, "如 E001,E003；留空选全部", t.lockPeople),
    ) +
    "</div>" +
    (!t.lockPeople ? btn("按人员选择","pickStaff") + '<div id="staffPicker"></div>' : "")
  );
}
actions.pickStaff = async () => {
  const candidates=await api("peopleOptions",{template:ctx.definition.id,month:val("month"),dept:val("dept")});
  const chosen=new Set(val("people").split(/[,，\s]+/).filter(Boolean));
  const host=$("#staffPicker");
  host.innerHTML='<div class="person-picker">'+input("staffSearch","","工号、姓名或部门")+
    '<div id="personList"></div><div class="actions"><button id="staffAll">选择搜索结果</button><button id="staffClear">清除选择</button><button id="staffApply" class="primary">应用选择</button></div></div>';
  const visible=()=>candidates.filter(p=>(p.key+p.name+p.dept).includes(val("staffSearch")));
  function draw() {
    $("#personList").innerHTML=visible().map(p=>'<label><input type="checkbox" value="'+esc(p.key)+'" '+(chosen.has(p.key)?"checked":"")+'> '+esc(p.key+"　"+p.name+"　"+p.dept)+'</label>').join("") || "没有匹配人员";
  }
  $("#staffSearch").oninput=draw;
  $("#personList").onchange=e=>{const el=e.target;if(el.checked)chosen.add(el.value);else chosen.delete(el.value)};
  $("#staffAll").onclick=()=>{visible().forEach(p=>chosen.add(p.key));draw()};
  $("#staffClear").onclick=()=>{chosen.clear();draw()};
  $("#staffApply").onclick=()=>{$("#people").value=candidates.filter(p=>chosen.has(p.key)).map(p=>p.key).join(",");host.innerHTML=""};
  draw();
};
export async function newTask(id) {
  const t = await api("structure", { template: id });
  if (
    store.home.role !== "operator" ||
    !store.home.templates.find((t) => t.id === id)?.rights.includes("use") ||
    t.state !== "已发布"
  )
    throw Error("当前角色或版本不能创建算薪任务");
  ctx = { definition: t };
  view(
    top("新建算薪任务", t.name + " · 固定模板版本 V" + t.version) +
      panel(
        "期间与人员范围",
        field("批次名称",input("batchName",t.month+" · "+t.name,"填写批次名称")) + scopeForm(t) +
          box("员工按工号匹配。月度考勤与薪资只加载所选所属期的数据。") +
          "<details><summary>来源重试演示</summary>" +
          check("simulate", "首次加载时模拟月考勤来源失败") +
          "</details>" +
          foot(
            btn("取消", "center") +
              btn("创建并加载数据", "makeTask", "primary"),
          ),
      ) +
      panel(
        "将加载的来源",
        table(
          ["工作表", "关联来源", "条件"],
          t.sheets
            .filter((s) => s.source)
            .map((s) => [
              esc(s.name),
              srcNames[s.source],
              ["salary", "att", "flow"].includes(s.source)
                ? "当期记录"
                : "快照",
            ]),
        ),
      ),
  );
}
actions.makeTask = async () => {
  if (!val("batchName").trim() || val("batchName").trim().length>80) throw Error("请填写 1–80 字的批次名称");
  const k = await api("newTask", {
    name: val("batchName"), template: ctx.definition.id,
    month: val("month"),
    dept: val("dept"),
    people: val("people"),
    simulate: on("simulate"),
  });
  go("work", k.id);
};
function q() {
  return { task: ctx.task.id, rev: ctx.task.rev };
}
function state(k) {
  return Object.values(k.sources).includes("加载失败")
    ? "待补数据"
    : k.versions
      ? k.rev === k.lastInput
        ? k.lastErrors
          ? "完成有异常"
          : "计算完成"
        : "待重算 · 历史结果已过期"
      : "待主动计算";
}
function taskHead(title, actions) {
  const t = ctx.definition,
    k = ctx.task;
  return top(
    title,
    t.name +
      " · V" +
      t.version +
      "　/　" +
      k.month +
      "　/　" +
      k.dept +
      "　/　" +
      k.count +
      " 人",
    actions,
  );
}
function sources() {
  const k = ctx.task;
  return (
    table(
      ["工作表", "所属期 / 时点", "状态", "条数", "更新时间", "操作"],
      ctx.definition.sheets
        .filter((s) => s.source)
        .map((s) => [
          esc(s.name),
          ["salary", "att", "flow"].includes(s.source) ? k.month : "任务快照",
          tag(k.sources[s.id], k.sources[s.id] === "加载失败" ? "warn" : ""),
          k.sources[s.id] === "加载失败"
            ? 0
            : s.source === "param"
              ? s.parameterRows?.length ?? 1
              : k.count,
          date(k.times[s.id]),
          k.sources[s.id] === "加载失败"
            ? btn("重试该来源", "retry", "link", s.id)
            : "—",
        ]),
    )
  );
}
export async function loadEngine() {
  if (engine) return engine;
  engine = (async () => {
    for (const name of [
      "gc.spread.sheets.all.min.js",
      "gc.spread.sheets.io.min.js",
      "gc.spread.sheets.resources.zh.min.js",
      "gc.spread.sheets.shapes.min.js",
      "gc.spread.sheets.charts.min.js",
      "gc.spread.sheets.print.min.js",
      "gc.spread.sheets.pdf.min.js",
      "gc.spread.sheets.barcode.min.js",
      "gc.spread.sheets.datacharts.min.js",
      "gc.spread.sheets.slicers.min.js",
      "gc.spread.pivot.pivottables.min.js",
      "gc.spread.sheets.tablesheet.min.js",
      "gc.spread.sheets.ganttsheet.min.js",
      "gc.spread.report.reportsheet.min.js",
      "gc.spread.sheets.formulapanel.min.js",
      "gc.spread.sheets.designer.resource.cn.min.js",
      "gc.spread.sheets.designer.all.min.js",
    ])
      await new Promise((res, rej) => {
        const s = document.createElement("script");
        s.src = "/vendor/" + name;
        s.onload = res;
        s.onerror = () => rej(Error("SpreadJS 组件加载失败"));
        document.head.append(s);
      });
    if (window.spreadLicense)
      GC.Spread.Sheets.LicenseKey = window.spreadLicense;
    GC.Spread.Common.CultureManager.culture("zh-cn");
    if (window.designerLicense) GC.Spread.Sheets.Designer.LicenseKey = window.designerLicense;
  })();
  try {
    await engine;
  } catch (e) {
    engine = null;
    throw e;
  }
}
// The native ribbon remains available from its tabs in short landscape windows.
export function fitDesignerRibbon(control) {
  const shortWindow = matchMedia("(max-height: 620px)");
  let previous;
  function fit() {
    if (shortWindow.matches) {
      previous = control.getData("isRibbonCollapse");
      control.setData("isRibbonCollapse", true);
    } else if (previous !== undefined) {
      control.setData("isRibbonCollapse", previous);
      previous = undefined;
    }
  }
  fit();
  shortWindow.addEventListener("change", fit);
  return () => shortWindow.removeEventListener("change", fit);
}
async function persist() {
  if (!spread) return;
  const updates = new Map();
  for (const cell of baseline) {
    const value = cell.sheet.getValue(cell.row, cell.index) ?? null;
    if (cell.sheet.getFormula(cell.row, cell.index))
      throw Error("输入格仅支持数值或文本，请撤销公式或改为粘贴值");
    if (value === cell.value) continue;
    if (value !== null && (cell.type === "number"
        ? typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e9
        : typeof value !== "string" || value.length > 100 || value.startsWith("=")))
      throw Error(cell.sheet.name() + "!" + letter(cell.index) + (cell.row + 1) +
        (cell.type === "number" ? " 须填写有效数值" : " 须填写 100 字以内的普通文本"));
    const previous = updates.get(cell.address);
    if (previous && previous.value !== value)
      throw Error("同一员工的汇总和来源输入不同，请核对后保存");
    updates.set(cell.address, {key: cell.key, col: cell.col, value});
  }
  if (updates.size) {
    const hadResult = ctx.task.versions > 0 && ctx.task.lastInput === ctx.task.rev;
    // Take a snapshot before the request so a newer edit made while saving
    // stays in the grid and is sent with the next input revision.
    const affected = baseline.filter(cell => updates.has(cell.address));
    const submitted = affected.map(cell => cell.sheet.getValue(cell.row, cell.index) ?? null);
    ctx.task = await api("edit", { ...q(), changes: [...updates.values()] });
    spread.suspendEvent();
    spread.suspendPaint();
    try {
      affected.forEach((cell,i) => {
        const value = updates.get(cell.address).value;
        const current = cell.sheet.getValue(cell.row, cell.index) ?? null;
        if (current === submitted[i] && current !== value)
          cell.sheet.setValue(cell.row, cell.index, value);
        cell.value = value;
      });
      if (hadResult || previewShown) {
        for (const sheet of ctx.definition.sheets) {
          if (sheet.source === "param") continue;
          const grid = spread.getSheetFromName(sheet.name);
          sheet.cols.forEach((column, index) => {
            const alias = /^\{([\w-]+)\}$/.exec(column.expr);
            const directInput = alias && ctx.definition.sheets.some(s =>
              s.cols.some(c => c.id === alias[1] && c.mode !== "formula"));
            if (column.mode === "formula" && !directInput)
              grid.clear(1, index, grid.getRowCount() - 1, 1,
                GC.Spread.Sheets.SheetArea.viewport, GC.Spread.Sheets.StorageType.data);
          });
        }
      }
      previewShown = false;
    } finally {
      spread.resumePaint();
      spread.resumeEvent();
    }
  }
  if ($("#workstatus"))
    $("#workstatus").textContent =
      state(ctx.task) + "　·　输入 V" + ctx.task.rev;
}
async function flush(endEdit = true) {
  clearTimeout(timer);
  if (endEdit && spread) spread.getActiveSheet().endEdit();
  pendingSave = pendingSave.catch(() => {}).then(persist);
  return pendingSave;
}
export async function leave() {
  if (spread) {
    await flush();
    releaseRibbonLayout();
    designer.destroy();
    designer = null;
    spread = null;
    baseline = [];
    clearTimeout(timer);
  }
}
export async function workspace(id) {
  await leave();
  ctx = await api("task", { task: id });
  const k = ctx.task;
  previewShown = false;
  view(
    taskHead(
      "算薪工作台",
      (k.versions ? btn("核对结果", "result", "", k.id) : "") +
        btn("来源快照", "sourceSnapshot") + (ctx.imports.length ? btn("导入记录", "workImports") : "") +
        btn("保存输入", "saveInputs") + btn("刷新公式", "refresh"),
    ) +
      '<div class="workbench"><div class="workbook-pane">' +
      '<div class="input-navigation"><strong id="workstatus">' +
      state(k) +
      "　·　输入 V" +
      k.rev +
      '</strong><label for="editSheet">编辑数据</label>' +
      select("editSheet", [["","选择工作表并定位输入格"], ...ctx.definition.sheets.filter(s => s.cols.some(c => ctx.inputColumns[c.id])).map(s => [s.id,s.name])], "") +
      '<span class="note">双击蓝色格修改，或从 Excel 粘贴多行多列，输入自动保存。</span></div><div class="sheetbox"><div id="designer" role="application" aria-label="算薪工作簿"></div></div></div>' +
      '<section class="process-rail"><h2>流程引导</h2><div class="process-step"><i>1</i><div><b>选择数据</b><small>'+
      esc(k.month)+' · '+k.count+' 人</small>'+btn("调整范围","scope")+'</div></div>'+
      '<div class="process-step"><i>2</i><div><b>导入补录</b><small>'+ (ctx.imports.length ? "已提交 "+ctx.imports.length+" 次补录" : "按需补充当月输入")+'</small>'+
      btn("导入工作簿","upload")+'</div></div><div class="process-step"><i>3</i><div><b>薪酬计算</b><small>'+
      (k.versions ? "已有计算版本 R"+k.versions : "尚未生成结果版本")+'</small>'+btn("薪酬计算","calculate","primary")+
      '</div></div>'+btn("返回批次详情","batchDetail","link",k.id)+ '</section></div>',
  );
  await loadEngine();
  const blob = await api("book", q(), true);
  const config = {
    ribbon: [{ id: "worksheet", text: "工作表", buttonGroups: [
      { label: "编辑", commandGroup: { children: [{ commands: ["undo", "redo"] }] } },
      { label: "剪贴板", commandGroup: { children: [{ commands: ["copy", "paste"] }] } }
    ] }],
    contextMenu: ["contextMenuCopy", "contextMenuPaste"],
    sidePanels: [{ position: "top", allowResize: true, command: "formulaBarPanel", uiTemplate: "formulaBarTemplate" }]
  };
  designer = new GC.Spread.Sheets.Designer.Designer($("#designer"), config, undefined, {
    sheetCount: 0,
    allowUserDragDrop: false,
    allowUserDragFill: true,
    allowUserDragMerge: false,
    newTabVisible: false,
    tabEditable: false,
  });
  releaseRibbonLayout = fitDesignerRibbon(designer);
  const wb = designer.getWorkbook();
  wb.getHost().id = "spread";
  try {
    await new Promise((resolve, reject) =>
      wb.open(
        new File([blob], "monthly.sjs"),
        resolve,
        (e) => reject(Error(e?.errorMessage || "工作簿打开失败")),
        {
          fullRecalc: false,
          includeFormulas: true,
          openMode: GC.Spread.Sheets.OpenMode.normal,
        },
      ),
    );
    wb.suspendCalcService();
    wb.suspendPaint();
    baseline = [];
    const S = GC.Spread.Sheets;
    for (let i = 0; i < wb.getSheetCount(); i++) {
      const sh = wb.getSheet(i),
        s = ctx.definition.sheets.find((s) => s.name === sh.name());
      if (!s) continue;
      sh.setRowCount(s.source === "param" ? (s.parameterRows?.length ?? 1) + 1 : k.count + 1);
      sh.setColumnCount(s.cols.length);
      sh.frozenRowCount(1);
      sh.setRowHeight(0, 34);
      sh.options.isProtected = true;
      sh.options.clipBoardOptions = S.ClipboardPasteOptions.values;
      sh.options.protectionOptions = {
        allowSelectLockedCells: true,
        allowSelectUnlockedCells: true,
      };
      sh.getRange(0, 0, 1, s.cols.length)
        .backColor("#335c81")
        .foreColor("#ffffff")
        .font("bold 13px sans-serif");
      for (let j = 0; j < s.cols.length; j++) {
        const c = s.cols[j];
        sh.setColumnWidth(
          j,
          Math.max(96, Math.min(c.name.length * 15 + 24, 208)),
        );
        if (c.mode === "pending" && s.id === ctx.definition.main)
          sh.setColumnVisible(j, false);
        const inputId = ctx.inputColumns[c.id];
        if (inputId) {
          sh.getRange(1, j, k.count, 1).locked(false).backColor("#e9f3ff");
          const origin = ctx.definition.sheets.find(sheet => sheet.cols.some(col => col.id === inputId));
          const sourceGrid = wb.getSheetFromName(origin.name);
          const sourceIndex = origin.cols.findIndex(col => col.id === inputId);
          for (let r = 1; r <= k.count; r++) {
            if (inputId !== c.id) {
              // An editable mirror carries an input value; the server retains the template formula.
              if (sh.getFormula(r, j)) sh.setFormula(r, j, null);
              sh.setValue(r, j, sourceGrid.getValue(r, sourceIndex) ?? null);
            }
            baseline.push({
              sheet: sh,
              row: r,
              index: j,
              col: inputId,
              type: origin.cols[sourceIndex].type,
              address: ctx.people[r - 1].key + "/" + inputId,
              key: ctx.people[r - 1].key,
              value: sh.getValue(r, j) ?? null,
            });
          }
        }
      }
      applyTemplateLayout(sh,s,false);
    }
    wb.options.newTabVisible = false;
    wb.options.tabEditable = false;
    const main = ctx.definition.sheets.find(s => s.id === ctx.definition.main);
    wb.setActiveSheet(main.name);
    const firstInput = main.cols.findIndex(c => ctx.inputColumns[c.id]);
    if (firstInput >= 0) {
      wb.getActiveSheet().setActiveCell(1, firstInput);
      wb.getActiveSheet().showCell(1, firstInput, S.VerticalPosition.nearest, S.HorizontalPosition.nearest);
    }
    wb.resumePaint();
    wb.refresh();
    spread = wb;
    $("#editSheet").onchange = () => {
      const sheet = ctx.definition.sheets.find(s => s.id === val("editSheet"));
      if (!sheet) return;
      const column = sheet.cols.findIndex(c => ctx.inputColumns[c.id]);
      wb.setActiveSheet(sheet.name);
      const grid = wb.getActiveSheet();
      grid.setActiveCell(1, column);
      grid.showCell(1, column, S.VerticalPosition.nearest, S.HorizontalPosition.nearest);
      wb.focus();
    };
    const scheduleSave = () => {
      if ($("#workstatus"))
        $("#workstatus").textContent = "输入已修改，正在保存…";
      clearTimeout(timer);
      timer = setTimeout(() => flush(false).catch(e => {
        if ($("#workstatus")) $("#workstatus").textContent = "输入尚未保存 · " + e.message;
        tell(e.message);
      }), 350);
    };
    wb.bind(S.Events.CellChanged, (_, event) => {
      if (["value", "formula"].includes(event.propertyName)) scheduleSave();
    });
    wb.bind(S.Events.InvalidOperation, (_, e) => {
      if (e.message) tell(e.message);
    });
    wb.bind(S.Events.ClipboardPasted, scheduleSave);
    wb.bind(S.Events.RangeChanged, scheduleSave);
    if (focusCell) {
      const { sheet, col, key } = focusCell,
        s = ctx.definition.sheets.find((s) => s.id === sheet),
        r = ctx.people.findIndex((p) => p.key === key) + 1;
      focusCell = null;
      if (s && r > 0) {
        const sh = wb.getSheetFromName(s.name),
          j = s.cols.findIndex((c) => c.id === col);
        if (j >= 0) {
          wb.setActiveSheet(s.name);
          sh.setActiveCell(r, j);
          sh.showCell(
            r,
            j,
            S.VerticalPosition.center,
            S.HorizontalPosition.center,
          );
        }
      }
    }
  } catch (e) {
    releaseRibbonLayout();
    designer.destroy();
    designer = null;
    throw e;
  }
}
actions.sourceSnapshot = () => modal("来源快照", sources());
actions.workImports = () => modal("导入记录", table(
  ["时点", "源工作表", "目标工作表", "写入单元格"],
  ctx.imports.map(x => [date(x.at), esc(x.source), esc(x.target), x.count]),
));
actions.batchDetail=id=>go("detail",id);
actions.scope = () =>
  modal(
    "调整期间与人员范围",
    scopeForm(ctx.definition, ctx.task) +
      box(
        "变更范围后重新加载来源。同月保留仍在范围内人员的补录；跨月重新取数，历史结果保留。",
      ) +
      foot(btn("取消", "close") + btn("应用范围", "applyScope", "primary")),
  );
actions.applyScope = async () => {
  await flush();
  const data = {
    ...q(),
    month: val("month"),
    dept: val("dept"),
    people: val("people"),
  };
  await api("scope", data);
  hide();
  await workspace(ctx.task.id);
};
actions.retry = async (id) => {
  await flush();
  await api("retry", { ...q(), sheet: id });
  hide();
  await workspace(ctx.task.id);
  tell("指定来源已重新加载");
};
actions.upload = async () => {
  await flush();
  go("upload", ctx.task.id);
};
actions.saveInputs = async () => {
  await flush();
  tell("输入已保存 · V" + ctx.task.rev);
};
actions.refresh = async () => {
  await flush();
  const preview = await api("refresh", q());
  spread.suspendEvent();
  spread.suspendPaint();
  try {
    for (const [r, row] of preview.rows.entries()) {
      for (const ref of row.trace) {
        if (ref.mode !== "formula" || ctx.inputColumns[ref.id]) continue;
        const sheet = ctx.definition.sheets.find(s => s.cols.some(c => c.id === ref.id));
        const column = sheet.cols.findIndex(c => c.id === ref.id);
        if (sheet.source === "param" && r !== 0) continue;
        spread.getSheetFromName(sheet.name).setValue(sheet.source === "param" ? 1 : r + 1, column, row.errors.length && sheet.source !== "param" ? null : ref.value);
      }
    }
    previewShown = true;
  } finally {
    spread.resumePaint();
    spread.resumeEvent();
  }
  $("#workstatus").textContent = "公式预览 · 输入 V" + ctx.task.rev + "　有效收入 " + money(preview.total) + " 元　·　正式结果版本 " + ctx.task.versions + " 个";
  tell("已刷新公式 · 正式结果版本 " + ctx.task.versions + " 个");
};
actions.calculate = async () => {
  await flush();
  await api("calculate", q());
  go("result", ctx.task.id);
};
function writableSheets() {
  return ctx.definition.sheets.filter(
    (s) => s.source !== "param" && s.cols.some(canWrite),
  );
}
function supplementPath() {
  return ["hourly", "partial"].includes(ctx.definition.profile) ? "/samples/hourly-supplement.xlsx" : "/samples/supplement.xlsx";
}
export async function importTask(id) {
  ctx = await api("task", { task: id });
  imported = [];
  plan = null;
  view(
    taskHead("导入与人员匹配", btn("返回工作台", "work", "", id)) +
      panel(
        "选择补录工作簿（XLSX / CSV）",
        '<div class="actions"><label class="button">选择 XLSX / CSV 文件 <input type="file" id="dataFile" accept=".xlsx,.csv" hidden></label>' +
          btn("下载本批次补录表", "inputForm", "primary") + btn("使用补录示例", "sampleData") +
          '<a href="' + supplementPath() + '" download>下载补录样表</a></div><div id="maparea"></div>',
      ),
  );
  $("#dataFile").onchange = () =>
    run(async () => {
      const f = $("#dataFile").files[0];
      if (f) await readData(f);
    });
}
async function readData(f) {
  plan = null;
  $("#maparea").innerHTML = "";
  imported = await readExcel(f, true);
  const good = imported
      .map((s, i) => [String(i), s.name])
      .filter(([i]) => !imported[i].issues.length),
    targets = writableSheets();
  if (!good.length || !targets.length) throw Error("无可用源表或可写目标表");
  $("#maparea").innerHTML =
    '<div class="divider"></div>' +
    imported
      .filter((s) => s.issues.length)
      .map((s) => box(s.name + " · " + s.issues.join(" / ")))
      .join("") +
    '<div class="grid">' +
    field("来源工作表", select("insheet", good, (good.find(([i]) => targets.some(t => t.name === imported[i].name)) || good[0])[0])) +
    field(
      "目标工作表",
      select(
        "outsheet",
        targets.map((s) => [s.id, s.name]),
        targets[0].id,
      ),
    ) +
    '</div><div id="map"></div><div id="diff"></div>';
  function suggest() {
    const src = imported[val("insheet")],
      rank = targets
        .map((s) => [
          s,
          s.cols.filter((c) => canWrite(c) && src.headers.includes(c.name))
            .length,
        ])
        .sort((a, b) => b[1] - a[1]);
    $("#outsheet").value = (targets.find(s => s.name === src.name) || rank[0][0]).id;
    map();
  }
  $("#insheet").onchange = suggest;
  $("#outsheet").onchange = map;
  suggest();
}
function map() {
  plan = null;
  $("#diff").innerHTML = "";
  const source = imported[val("insheet")],
    target = writableSheets().find((s) => s.id === val("outsheet")),
    opts = [
      ["", "不映射"],
      ...source.headers.map((h, i) => [String(i), letter(i) + " · " + h]),
    ];
  const match = (h) =>
    source.headers.includes(h) ? String(source.headers.indexOf(h)) : "";
  $("#map").innerHTML =
    '<div class="grid gap">' +
    field("人员业务键", select("keycol", opts, match("工号"))) +
    field("所属期", select("monthcol", opts, match("所属期"))) +
    "</div>" +
    table(
      ["可写目标字段", "源列映射"],
      target.cols
        .filter(canWrite)
        .map((c) => [esc(c.name), select("map_" + c.id, opts, match(c.name))]),
    ) +
    '<div class="checks gap">' +
    check("overwrite", "明确允许覆盖已匹配的已有输入值") +
    "</div>" +
    btn("预览写入差异", "preview", "primary");
  $("#map").onchange = () => {
    plan = null;
    $("#diff").innerHTML = "";
  };
}
actions.inputForm = async () => downloadFile(await api("inputForm",q(),true),ctx.task.name+"-补录.xlsx");
actions.sampleData = async () =>
  readData(await (await fetch(supplementPath())).blob());
actions.preview = async () => {
  const s = imported[val("insheet")],
    target = writableSheets().find((s) => s.id === val("outsheet")),
    cols = target.cols.filter((c) => canWrite(c) && val("map_" + c.id) !== "");
  if (val("keycol") === "" || val("monthcol") === "" || !cols.length)
    throw Error("须映射工号、所属期和至少一个可写列");
  const rows = s.rows.map((r) => {
    const values = {},
      sourceCols = {};
    for (const c of cols) {
      const index = Number(val("map_" + c.id));
      values[c.id] = r.values[index] ?? null;
      sourceCols[c.id] = letter(index);
    }
    return {
      row: r.row,
      key: String(r.values[val("keycol")] ?? "").trim(),
      month: String(r.values[val("monthcol")] ?? "").trim(),
      values,
      sourceCols,
    };
  });
  plan = await api("preview", {
    ...q(),
    target: target.id,
    source: s.name,
    rows,
    overwrite: on("overwrite"),
  });
  $("#diff").innerHTML =
    '<div class="divider"></div><h3>写入差异</h3><div class="resulttable gap">' +
    table(
      ["来源位置", "人员", "目标字段", "原值 → 新值", "处理", "原因"],
      plan.diffs.map((d) => [
        esc(s.name + "!" + d.sourceCol + d.row),
        esc(d.key),
        esc(d.col),
        esc(d.before ?? "空") +
          " → " +
          esc(
            typeof d.after === "object"
              ? d.after == null
                ? "空"
                : "非标量"
              : d.after,
          ),
        tag(d.status, d.status === "异常" ? "warn" : "neutral"),
        esc(d.reason || "有效"),
      ]),
    ) +
    "</div>" +
    box(
      "确认只写入本次预览中有效的 " +
        plan.count +
        " 个单元格。跳过与异常项保持原值。",
    ) +
    foot(
      btn("取消", "work", "", ctx.task.id) +
        (plan.count ? btn("确认写入", "commit", "primary") : ""),
    );
};
actions.commit = async () => {
  if (!plan) throw Error("请重新预览");
  await api("commit", { ...q(), token: plan.token });
  go("work", ctx.task.id);
};
export async function result(id, version, mode) {
  ctx = await api("task", { task: id });
  showVersion = Number(version) || ctx.task.versions;
  if (!showVersion) throw Error("尚未主动计算");
  filter = mode==="errors"?"仅异常":"全部";
  await loadResult();
}
async function loadResult() {
  report = await api("result", { ...q(), version: showVersion });
  const k = ctx.task;
  const stale = k.rev !== report.input;
  view(
    top(
      "结果与异常核对",
      ctx.definition.name +
        " · V" +
        ctx.definition.version +
        "　/　" +
        (report.month || k.month) +
        "　/　计算于 " +
        date(report.at),
      btn("导出本版明细","exportVersion","",k.id+"/"+showVersion) + btn("返回工作台", "work", "", k.id) + btn("确认并返回批次", "returnResult", "primary"),
    ) +
      '<div class="actions">' +
      select(
        "version",
        Array.from({ length: k.versions }, (_, i) => [
          String(i + 1),
          "计算版本 R" + (i + 1),
        ]),
        String(showVersion),
      ) +
      tag(stale ? "历史结果 · 已过期" : "当前结果", stale ? "warn" : "") +
      tag("输入 V" + report.input) +
      '</div><div class="stats">' +
      [
        ["任务人数", report.rows.length],
        ["有效人数", report.valid],
        ["异常人数", report.errors],
        [report.netTotal != null ? "应发合计（元）" : "有效收入小计（元）", money(report.total)],
        ...(report.netTotal == null ? [] : [["实发合计（元）", money(report.netTotal)]]),
      ]
        .map(
          ([n, v]) =>
            '<div class="stat"><span>' + n + "</span><b>" + v + "</b></div>",
        )
        .join("") +
      "</div>" +
      box(
        report.netTotal == null ? "金额汇总有效人员的已配置收入项。实发待配置。" : ctx.definition.profile === "hourly" ? "本模板采用虚构试算规则：应发＝工时×时薪，实发＝应发。" : "应发与实发金额按本次批次固定的模板规则计算，仅汇总有效人员。",
      ) +
      panel(
        "人员核对明细",
        '<div class="filters">' +
          select("resultFilter", ["全部", "仅异常", "仅有效"], filter) +
          input("findPerson", "", "搜索工号或姓名") +
          '</div><div id="rows" class="resulttable"></div>',
      ),
  );
  $("#version").onchange = () =>
    run(async () => {
      showVersion = Number(val("version"));
      history.replaceState(null, "", "#result/"+ctx.task.id+"/"+showVersion);
      await loadResult();
    });
  $("#resultFilter").onchange = () => {
    filter = val("resultFilter");
    resultRows();
  };
  $("#findPerson").oninput = resultRows;
  resultRows();
}
function resultRows() {
  const rows = report.rows.filter(
    (r) =>
      (filter === "全部" || (filter === "仅异常") === !!r.errors.length) &&
      (r.key + " " + r.name).includes(val("findPerson")),
  );
  const fields = Object.entries(store.home.items).filter(([key])=>
    ctx.definition.bindings[key] && !ctx.definition.hiddenItems?.includes(key));
  $("#rows").innerHTML = rows.length
    ? table(
        [
          "工号 / 姓名",
          "部门",
          ...fields.map(([key,name]) => key === "subtotal" && report.netTotal != null ? "应发金额" : name),
          "状态",
          "操作",
        ],
        rows.map((r) => [
          esc(r.key) + "　" + esc(r.name),
          esc(r.dept),
          ...fields.map(([key]) => money(r.amounts[key])),
          tag(r.errors.length ? "异常" : "有效", r.errors.length ? "warn" : ""),
          btn("来源与公式", "trace", "link", r.key),
        ]),
      )
    : '<p class="empty">没有匹配记录</p>';
}
actions.trace = (key) => {
  const row = report.rows.find((r) => r.key === key);
  modal(
    key + " · " + row.name,
    tag("R" + report.version) +
      " " +
      tag("输入 V" + report.input) +
      (row.errors.length
        ? box(row.errors.map((e) => e.cell + " · " + e.reason).join(" / "))
        : "") +
      table(
        ["来源位置", "规则", "快照值", "公式或来源时点"],
        row.trace.map((e) => [
          esc(e.cell),
          e.mode === "range" ? "引用区间" : modes[e.mode],
          esc(e.value ?? "缺失"),
          e.formula
            ? "<code>" + esc(e.formula) + "</code>"
            : esc(e.origin || srcNames[e.source] || "任务补录") +
              " " +
              date(e.time),
        ]),
      ) +
      foot(
        row.errors.length && report.input === ctx.task.rev
          ? btn("定位并修正", "locate", "primary", key)
          : btn("关闭详情", "close"),
      ),
  );
};
actions.locate = (key) => {
  const error = report.rows.find((r) => r.key === key).errors[0];
  focusCell = { key, sheet: error.sheet, col: error.id };
  go("work", ctx.task.id);
};

actions.returnResult = async () => {
  await api("confirmResult", {...q(), version:showVersion});
  go("detail",ctx.task.id);
};
