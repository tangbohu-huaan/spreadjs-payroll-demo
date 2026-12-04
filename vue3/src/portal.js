import {
  $,
  api,
  actions,
  btn,
  box,
  check,
  date,
  downloadFile,
  esc,
  field,
  foot,
  go,
  input,
  labels,
  modal,
  money,
  on,
  panel,
  roles,
  run,
  select,
  srcNames,
  store,
  table,
  tag,
  top,
  val,
  view,
} from "./ui.js";
import { icon, navPages } from "./navigation.js";

const officialFamilies = ["attendance", "partial", "hourly", "store", "attendance-original"];
export const isPublic = (t) =>
  officialFamilies.includes(t.family) && t.version === 1;
const template = (id) => store.home.templates.find((t) => t.id === id);
const link = (label, path, cls = "link") =>
  '<a class="' + cls + '" href="#' + esc(path) + '">' + esc(label) + "</a>";
const none = (message, action = "") =>
  '<div class="empty-state">' +
  icon("f016") +
  "<p>" +
  esc(message) +
  "</p>" +
  action +
  "</div>";
const option = (id, title, values) =>
  field(title, select(id, [["", "全部"], ...values], ""));
const textFilter = (id, title, hint) => field(title, input(id, "", hint));
const filters = (...controls) =>
  '<div class="portal-filters">' + controls.join("") + "</div>";
const matches = (value, query) =>
  String(value ?? "")
    .toLowerCase()
    .includes(query.trim().toLowerCase());
const roleSwitch = (role, page) =>
  btn("以" + roles[role] + "继续", "portalRole", "primary", role + "/" + page);
const forbidden = (role, page) =>
  view(
    top(
      navPages[page]?.title || "操作权限",
      "此功能由" + roles[role] + "使用。",
    ) + panel("切换体验角色", roleSwitch(role, page)),
  );
actions.portalRole = async (value) => {
  const [role, page] = value.split("/");
  await api("role", { role });
  if (location.hash === "#" + page)
    window.dispatchEvent(new Event("hashchange"));
  else go(page);
};
export function status(k) {
  if (Object.values(k.sources).includes("加载失败")) return "待补数据";
  if (!k.versions) return "待计算";
  if (k.lastInput !== k.rev) return "待重算";
  if (k.lastErrors) return "有异常";
  return k.confirmedVersion === k.versions ? "已回填" : "待核对";
}
function badge(k) {
  const v = status(k);
  return tag(
    v,
    ["待补数据", "有异常", "待重算"].includes(v)
      ? "warn"
      : v === "已回填"
        ? ""
        : "neutral",
  );
}
function batchTable(rows, action = "详情") {
  if (!rows.length)
    return none("没有符合条件的批次", link("新建算薪批次", "choose", "button"));
  return table(
    ["批次名称 / 模板", "算薪月份", "人数", "状态", "结果版本", "操作"],
    rows.map((k) => [
      link(k.name, "detail/" + k.id, "row-title") +
        '<small class="sub-line">' +
        esc(template(k.template)?.name) +
        "</small>",
      esc(k.month),
      k.count,
      badge(k),
      k.versions ? "R" + k.versions : "—",
      action === "补录"
        ? link("导入补录", "upload/" + k.id)
        : link("查看详情", "detail/" + k.id) +
          "　" +
          link("打开工作台", "work/" + k.id),
    ]),
  );
}
function watchFilters(draw) {
  $(".portal-filters")?.addEventListener("input", draw);
  draw();
}
function currentBatchFilters() {
  return store.home.tasks
    .slice()
    .reverse()
    .filter(
      (k) =>
        matches(k.name, val("query")) &&
        (!val("period") || k.month === val("period")) &&
        (!val("template") || k.template === val("template")) &&
        (!val("state") ||
          (val("state") === "待经办"
            ? ["待计算", "待重算", "待补数据"].includes(status(k))
            : status(k) === val("state"))),
    );
}
const visibleTemplates = () =>
  store.home.templates.map((t) => [t.id, t.name + " · V" + t.version]);
export function batches(mode) {
  if (store.home.role !== "operator") return forbidden("operator", "tasks");
  view(
    top(
      "算薪批次",
      "按月建立批次，跟踪取数、补录、计算和核对进度。",
      link("＋ 新增算薪", "choose", "button primary"),
    ) +
      panel(
        "批次列表",
        filters(
          textFilter("query", "批次名称", "搜索批次名称"),
          option("period", "算薪月份", store.home.months),
          option("template", "计薪模板", visibleTemplates()),
          option("state", "业务状态", [
            "待经办",
            "待补数据",
            "待计算",
            "待重算",
            "有异常",
            "待核对",
            "已回填",
          ]),
        ) + '<div id="entries"></div>',
      ),
  );
  if (mode === "pending") $("#state").value = "待经办";
  watchFilters(
    () => ($("#entries").innerHTML = batchTable(currentBatchFilters())),
  );
}
export function overview() {
  const h = store.home,
    tasks = h.tasks,
    op = h.role === "operator";
  const metrics = op
    ? [
        ["f073", "算薪批次", tasks.length, "tasks"],
        [
          "f044",
          "待计算批次",
          tasks.filter((k) =>
            ["待计算", "待重算", "待补数据"].includes(status(k)),
          ).length,
          "tasks/pending",
        ],
        [
          "f071",
          "待处理异常",
          tasks
            .filter((k) => k.lastInput === k.rev)
            .reduce((n, k) => n + k.lastErrors, 0),
          "exceptions",
        ],
        [
          "f02d",
          "已回填批次",
          tasks.filter(
            (k) => k.confirmedVersion > 0 && k.confirmed?.input === k.rev,
          ).length,
          "results",
        ],
      ]
    : [
        ["f00a", "可见模板", h.templates.length, "templates"],
        [
          "f0b1",
          "企业模板",
          h.templates.filter((t) => !isPublic(t)).length,
          "enterprise",
        ],
        [
          "f044",
          "草稿",
          h.templates.filter((t) => t.state === "草稿").length,
          "rules",
        ],
        [
          "f132",
          "已发布版本",
          h.templates.filter((t) => t.state === "已发布").length,
          "releases",
        ],
      ];
  const quick = [
    ["f009", "制作算薪模板", "导入工作簿并配置列规则", "startMaking"],
    ["f073", "新建算薪批次", "选择模板、期间和人员", "choose"],
    ["f02d", "核对计算结果", "按版本查看金额与明细", "results"],
  ];
  view(
    '<section class="hero"><div><h1>月度算薪工作台</h1><p>从考勤工作簿到月度薪酬，在线完成模板制作、算薪与核对。</p>' +
      (op &&
      h.templates.some(
        (t) =>
          t.id === "hourly-v1" &&
          t.state === "已发布" &&
          t.rights.includes("use"),
      )
        ? btn("体验企业月度算薪", "use", "hero-main", "hourly-v1")
        : link("查看公共模板", "templates", "button hero-main")) +
      link("浏览算薪模板", "templates", "hero-link") +
      "</div></section>" +
      '<div class="metrics">' +
      metrics
        .map(
          ([glyph, label, n, page]) =>
            '<a href="#' +
            page +
            '"><i class="metric-icon">' +
            icon(glyph) +
            "</i><span>" +
            label +
            "<b>" +
            n +
            "</b></span></a>",
        )
        .join("") +
      "</div>" +
      '<div class="home-lower"><section class="surface"><div class="section-title"><h2>' +
      (op ? "最近批次" : "模板版本") +
      "</h2>" +
      link("查看全部 →", op ? "tasks" : "enterprise") +
      "</div>" +
      (op
        ? batchTable(tasks.slice().reverse().slice(0, 5))
        : table(
            ["模板", "版本", "状态"],
            h.templates.map((t) => [
              link(t.name, "structure/" + t.id),
              "V" + t.version,
              tag(t.state),
            ]),
          )) +
      '</section><section class="surface shortcuts"><h2>常用操作</h2>' +
      quick
        .map(
          ([g, l, desc, page]) =>
            '<button data-act="' +
            (page === "startMaking" ? "startMaking" : "shortcut") +
            '" data-id="' +
            page +
            '">' +
            icon(g) +
            "<span><b>" +
            l +
            "</b><small>" +
            desc +
            "</small></span><em>›</em></button>",
        )
        .join("") +
      "</section></div>",
  );
}
actions.shortcut = (page) => go(page);

export function templateIndex(page) {
  const h = store.home,
    chooser = page === "choose",
    enterprise = page === "enterprise",
    maintenance = ["rules", "releases"].includes(page);
  if (chooser && h.role !== "operator") return forbidden("operator", "choose");
  const editing = ["editor", "admin"].includes(h.role),
    managing = h.role === "admin";
  if (maintenance && !(page === "rules" ? editing : managing))
    return forbidden(page === "rules" ? "editor" : "admin", page);
  const title = chooser ? "选择计薪模板" : navPages[page].title;
  const action =
    page === "enterprise" || page === "rules"
      ? editing
        ? btn("＋ 新增模板", "create", "primary")
        : roleSwitch("editor", "import")
      : "";
  view(
    top(
      title,
      chooser
        ? "选择已发布版本后，设置批次名称、人员和所属期。"
        : enterprise
          ? "管理本工作区创建或修订的算薪模板。"
          : maintenance
            ? "选择模板版本，维护规则、字段绑定或发布授权。"
            : "选择通用模板开始算薪，或查看工作表结构。",
      action,
    ) +
      (chooser
        ? '<div class="workflow">' +
          step("1", "选择模板", true) +
          step("2", "设置批次") +
          step("3", "加载数据") +
          "</div>"
        : "") +
      '<section class="surface">' +
      filters(
        textFilter("query", "模板名称", "搜索模板名称"),
        ...(chooser || maintenance
          ? [option("family", "模板库", ["公共模板", "企业模板"])]
          : []),
        option("state", "版本状态", ["草稿", "已发布", "停用"]),
        option("kind", "计算类型", [
          ["income", "收入核对"],
          ["net", "实发试算"],
          ["afterTax", "含税试算"],
        ]),
        option("actor", "修改人", [
          ["system", "系统预置"],
          ...Object.entries(roles),
        ]),
        field("修改日期", '<input type="date" id="changed">'),
      ) +
      '<div id="entries"></div></section>',
  );
  watchFilters(() => {
    const items = h.templates.filter(
      (t) =>
        (maintenance || chooser || isPublic(t) !== enterprise) &&
        (!chooser || (t.state === "已发布" && t.rights.includes("use"))) &&
        (!maintenance ||
          t.rights.includes(page === "rules" ? "edit" : "manage")) &&
        matches(t.name, val("query")) &&
        (!val("state") || t.state === val("state")) &&
        (!val("kind") || t.calculationType === val("kind")) &&
        (!val("actor") || t.modifiedBy === val("actor")) &&
        (!val("changed") || t.modifiedAt?.slice(0, 10) === val("changed")) &&
        (!val("family") || isPublic(t) === (val("family") === "公共模板")),
    );
    $("#entries").innerHTML = items.length
      ? '<div class="template-grid">' +
        items
          .map((t) => {
            let buttons = btn("查看结构", "structure", "link", t.id);
            if (
              h.role === "operator" &&
              t.state === "已发布" &&
              t.rights.includes("use")
            )
              buttons =
                btn(
                  chooser ? "选择并继续" : "使用模板",
                  "use",
                  "primary",
                  t.id,
                ) + buttons;
            if (t.rights.includes("edit"))
              buttons = btn("打开编辑", "openDesign", "primary", t.id) + buttons + btn(
                "规则配置",
                "edit",
                "link",
                t.id,
              );
            if (t.rights.includes("manage"))
              buttons += btn("权限与发布", "manage", "link", t.id);
            return (
              '<article class="template-card"><div class="cardhead">' +
              icon("f0ce") +
              tag(t.state, t.state === "已发布" ? "" : "neutral") +
              "</div><h3>" +
              esc(t.name) +
              "</h3><p>" +
              esc(t.note || "工作簿模板草稿") +
              '</p><div class="meta">' +
              (isPublic(t) ? "公共" : "企业") +
              "模板　·　V" +
              t.version +
              "　·　" +
              t.sheets +
              ' 张工作表</div><small class="sub-line">' +
              esc(roles[t.modifiedBy] || "系统预置") +
              (t.modifiedAt ? " · " + esc(date(t.modifiedAt)) : "") +
              '</small><div class="cardfoot">' +
              buttons +
              "</div></article>"
            );
          })
          .join("") +
        "</div>"
      : none("没有符合条件的模板", enterprise && !val("query") ? action : "");
  });
}
function step(n, label, active = false) {
  return (
    '<span class="' +
    (active ? "current" : "") +
    '"><i>' +
    n +
    "</i>" +
    label +
    "</span>"
  );
}
export function resources() {
  const list = [
    [
      "考勤算薪工作簿",
      "5 张工作表，含员工、工资、考勤、参数与 45 列汇总表。",
      "attendance-template",
    ],
    [
      "餐饮门店考勤薪酬",
      "按月核对计时工资、销售提成、翻台奖金和夜宵补贴。含一名模拟员工的试算数据。",
      "attendance-original",
    ],
    [
      "门店综合考勤算薪",
      "100 名虚构员工，含计时、门店绩效、加班、津补贴与实发核对。可在公共模板中使用同名模板。",
      "store-payroll",
    ],
    [
      "双表公式样例",
      "适合验证跨表取数和工时 × 时薪的列规则。",
      "formula-trial",
    ],
    [
      "企业月度工时补录",
      "含 100 人的十一月工时与 1 条跨期记录。可用于计时薪酬更正和缺工时异常补录。",
      "hourly-supplement",
    ],
    ["月度考勤补录", "用于考勤模板与门店综合模板，演示工时更正和收入补录。", "supplement"],
  ];
  view(
    top("样表下载", "所有样表均使用虚构数据，可在本地修改后导入。") +
      panel(
        "Excel 工作簿",
        table(
          ["文件名称", "用途", "操作"],
          list.map(([name, desc, file]) => [
            esc(name),
            esc(desc),
            '<a download' + (file === "attendance-original" ? '="' + esc(name) + '.xlsx"' : '') +
              ' href="/samples/' + file + '.xlsx">下载 XLSX</a>',
          ]),
        ),
      ),
  );
}

export async function register(page) {
  if (page !== "journal" && store.home.role !== "operator")
    return forbidden("operator", page);
  const data = await api("register");
  if (page === "journal") {
    const objects = Object.fromEntries(
      [...store.home.templates, ...store.home.tasks].map((x) => [x.id, x.name]),
    );
    view(
      top("操作记录", "查看当前角色有权访问的模板与批次操作。") +
        panel(
          "会话记录",
          filters(
            textFilter("query", "操作 / 对象", "搜索操作或对象名称"),
            option("outcome", "执行结果", ["成功", "未完成"]),
          ) + '<div id="entries"></div>',
        ),
    );
    watchFilters(() => {
      const rows = data.events
        .slice()
        .reverse()
        .filter(
          (e) =>
            matches(e.action + " " + objects[e.id], val("query")) &&
            (!val("outcome") || e.result === val("outcome")),
        );
      $("#entries").innerHTML = rows.length
        ? table(
            ["时间", "角色", "操作", "对象", "版本", "结果"],
            rows.map((e) => [
              date(e.time),
              roles[e.actor],
              esc(e.action),
              esc(objects[e.id]),
              e.revision,
              tag(e.result),
            ]),
          )
        : none("当前筛选条件下没有操作记录");
    });
    return;
  }
  if (page === "imports") {
    view(
      top("补录管理", "选择目标批次，按工号与期间预览差异并提交。") +
        panel(
          "选择补录批次",
          filters(
            textFilter("query", "批次名称", "搜索目标批次"),
            option("period", "所属期", store.home.months),
          ) + '<div id="entries"></div>',
        ) +
        panel(
          "已提交的补录记录",
          data.imports.length
            ? table(
                ["提交时间", "批次", "来源表", "目标表", "写入单元格"],
                data.imports
                  .slice()
                  .reverse()
                  .map((x) => [
                    date(x.at),
                    link(x.name, "detail/" + x.task),
                    esc(x.source),
                    esc(x.target),
                    x.count,
                  ]),
              )
            : none("尚未提交补录，确认写入后会显示在这里"),
        ),
    );
    watchFilters(
      () =>
        ($("#entries").innerHTML = batchTable(currentBatchFilters(), "补录")),
    );
    return;
  }
  const errors = page === "exceptions";
  view(
    top(
      navPages[page].title,
      errors
        ? "核对当前计算版本的异常，定位到来源单元格后补正并重算。"
        : "按批次、月份和计算版本核对明细，下载指定版本的 Excel。",
    ) +
      panel(
        errors ? "待处理批次" : "计算版本",
        filters(
          textFilter("query", "批次名称", "搜索批次"),
          option("period", "算薪月份", store.home.months),
          ...(!errors
            ? [
                option("scope", "版本范围", [
                  "当前版本",
                  "历史版本",
                  "已回填版本",
                ]),
              ]
            : []),
        ) + '<div id="entries"></div>',
      ),
  );
  watchFilters(() => {
    const rows = data.results
      .slice()
      .sort((a, b) => b.at.localeCompare(a.at))
      .filter(
        (r) =>
          matches(r.name, val("query")) &&
          (!val("period") || r.month === val("period")) &&
          (!errors || (r.errors > 0 && r.current)) &&
          (!val("scope") ||
            (val("scope") === "当前版本"
              ? r.current
              : val("scope") === "历史版本"
                ? !r.current
                : r.confirmed)),
      );
    $("#entries").innerHTML = rows.length
      ? table(
          [
            "批次",
            "所属期",
            "计算版本",
            "有效 / 异常",
            "有效收入（元）",
            "实发合计（元）",
            "操作",
          ],
          rows.map((r) => [
            link(r.name, "detail/" + r.task, "row-title"),
            esc(r.month),
            "R" +
              r.version +
              " " +
              tag(r.current ? "当前" : "历史", r.current ? "" : "neutral"),
            r.valid + " / " + r.errors,
            money(r.total),
            money(r.netTotal),
            link(
              errors ? "处理异常" : "查看明细",
              "result/" + r.task + "/" + r.version + (errors ? "/errors" : ""),
            ) +
              (errors
                ? ""
                : "　" +
                  btn(
                    "导出",
                    "exportVersion",
                    "link",
                    r.task + "/" + r.version,
                  )),
          ]),
        )
      : none(errors ? "当前没有待处理的计算异常" : "没有符合条件的计算版本");
  });
}
actions.exportVersion = async (id) => {
  const [task, version] = id.split("/");
  const blob = await api(
    "exportResult",
    { task, version: Number(version) },
    true,
  );
  downloadFile(
    blob,
    (store.home.tasks.find((k) => k.id === task)?.name || "算薪核对") +
      "-R" +
      version +
      ".xlsx",
  );
};

export async function detail(id) {
  const { task: k, definition: t, imports } = await api("task", { task: id });
  const version = k.confirmedVersion || k.versions;
  const report = version ? await api("result", { task: id, version }) : null;
  const actions =
    btn("打开工作台", "work", "primary", id) +
    link("导入补录", "upload/" + id, "button") +
    (report ? btn("导出明细", "exportVersion", "", id + "/" + version) : "");
  const meta = [
    ["算薪月份", k.month],
    ["固定模板", t.name + " · V" + t.version],
    ["人员范围", k.dept + " · " + k.count + " 人"],
    ["输入版本", "V" + k.rev],
    ["创建时间", date(k.created)],
    ["核对状态", status(k)],
  ];
  const sources = t.sheets
    .filter((s) => s.source)
    .map((s) => [
      esc(s.name),
      esc(srcNames[s.source]),
      tag(k.sources[s.id]),
      date(k.times[s.id]),
    ]);
  view(
    top(k.name, "算薪批次详情", actions) +
      '<div class="detail-grid">' +
      meta
        .map(
          ([l, v]) =>
            "<div><small>" + l + "</small><b>" + esc(v) + "</b></div>",
        )
        .join("") +
      "</div>" +
      panel(
        "批次薪资明细",
        report
          ? '<div class="register-head"><strong>' +
              (k.confirmedVersion ? "已回填" : "待回填") +
              "　R" +
              version +
              " · " +
              money(report.netTotal ?? report.total) +
              " 元</strong>" +
              link("查看版本与来源", "result/" + id + "/" + version) +
              "</div>" +
              box(
                "共 " +
                  report.rows.length +
                  " 人，有效 " +
                  report.valid +
                  " 人，异常 " +
                  report.errors +
                  " 人。" +
                  (report.input !== k.rev
                    ? "该结果对应历史输入，当前批次需要重算。"
                    : ""),
              ) +
              '<div class="resulttable">' +
              table(
                [
                  "工号",
                  "姓名",
                  "部门",
                  "已配置收入（元）",
                  "实发（元）",
                  "状态",
                ],
                report.rows.map((r) => [
                  esc(r.key),
                  esc(r.name),
                  esc(r.dept),
                  money(r.amounts.subtotal),
                  money(r.amounts.net),
                  tag(
                    r.errors.length ? "异常" : "有效",
                    r.errors.length ? "warn" : "",
                  ),
                ]),
              ) +
              "</div>"
          : none(
              "该批次尚未计算",
              btn("进入工作台计算", "work", "primary", id),
            ),
      ) +
      panel(
        "取数记录",
        table(["工作表", "关联来源", "加载状态", "快照时间"], sources),
      ) +
      (imports.length
        ? panel(
            "补录记录",
            table(
              ["时间", "来源工作表", "目标工作表", "写入单元格"],
              imports.map((r) => [
                date(r.at),
                esc(r.source),
                esc(r.target),
                r.count,
              ]),
            ),
          )
        : ""),
  );
}

export async function dataset(page) {
  if (store.home.role !== "operator") return forbidden("operator", page);
  const candidates = store.home.templates.filter(
    (t) =>
      t.state === "已发布" &&
      t.rights.includes("use") &&
      t.sources.includes(page),
  );
  if (!candidates.length)
    return view(
      top(navPages[page].title, "按已发布模板的授权范围查看来源记录。") +
        none("当前角色暂无可查看的来源"),
    );
  view(
    top(
      navPages[page].title,
      "查看模板取数范围内的虚构来源记录。批次补录保存在对应批次的工作簿中。",
    ) +
      panel(
        "来源数据",
        filters(
          field(
            "计薪模板",
            select(
              "datasetTemplate",
              candidates.map((t) => [t.id, t.name + " · V" + t.version]),
              candidates[0].id,
            ),
          ),
          field("所属期", select("datasetMonth", store.home.months, "2026-11")),
          textFilter("employee", "人员搜索", "工号或姓名"),
          option("department", "部门", store.home.depts),
        ) + '<div id="datasetRows"></div><div class="pager" id="pager"></div>',
      ),
  );
  const host = $("#datasetRows");
  let data,
    current = 0,
    revision = 0;
  function draw() {
    if (!data) return;
    const rows = data.rows.filter(
      (row) =>
        matches(row.key + " " + row.name, val("employee")) &&
        (!val("department") || row.dept === val("department")),
    );
    const pages = Math.max(1, Math.ceil(rows.length / 12));
    current = Math.min(current, pages - 1);
    const fields = [...new Set(["key", "name", "dept", ...data.fields])];
    $("#datasetRows").innerHTML = rows.length
      ? table(
          fields.map((f) => labels[f] || f),
          rows
            .slice(current * 12, current * 12 + 12)
            .map((row) =>
              fields.map((f) =>
                row[f] == null ? tag("缺失", "warn") : esc(row[f]),
              ),
            ),
        )
      : none("没有匹配的来源记录");
    $("#pager").innerHTML =
      "<span>共 " +
      rows.length +
      " 条　" +
      (current + 1) +
      " / " +
      pages +
      ' 页</span><button id="prevPage" ' +
      (current === 0 ? "disabled" : "") +
      '>上一页</button><button id="nextPage" ' +
      (current + 1 === pages ? "disabled" : "") +
      ">下一页</button>";
    $("#prevPage").onclick = () => {
      current--;
      draw();
    };
    $("#nextPage").onclick = () => {
      current++;
      draw();
    };
  }
  async function load() {
    const request = ++revision,
      choice = candidates.find((t) => t.id === val("datasetTemplate"));
    const month = $("#datasetMonth");
    month.disabled = choice.lockMonth;
    if (choice.lockMonth) month.value = choice.month;
    const value = await api("dataset", {
      template: choice.id,
      source: page,
      month: month.value,
    });
    if (request !== revision || $("#datasetRows") !== host) return;
    data = value;
    current = 0;
    draw();
  }
  $("#datasetTemplate").onchange = $("#datasetMonth").onchange = () =>
    run(load);
  $("#employee").oninput = $("#department").onchange = () => {
    current = 0;
    draw();
  };
  await load();
}
