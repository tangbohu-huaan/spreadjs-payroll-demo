export const $ = (s) => document.querySelector(s);
export const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const tag = (v, kind = "neutral") =>
  '<span class="tag ' + kind + '">' + esc(v) + "</span>";
export const field = (name, control) =>
  '<label class="field">' + esc(name) + control + "</label>";
export const opt = (items, value) =>
  items
    .map((pair) => {
      const [v, label] = Array.isArray(pair) ? pair : [pair, pair];
      return (
        '<option value="' +
        esc(v) +
        '" ' +
        (v === value ? "selected" : "") +
        ">" +
        esc(label) +
        "</option>"
      );
    })
    .join("");
export const select = (id, items, value, disabled = false) =>
  '<select id="' +
  id +
  '" ' +
  (disabled ? "disabled" : "") +
  ">" +
  opt(items, value) +
  "</select>";
export const input = (id, v = "", placeholder = "", disabled = false) =>
  '<input id="' +
  id +
  '" value="' +
  esc(v) +
  '" placeholder="' +
  esc(placeholder) +
  '" ' +
  (disabled ? "disabled" : "") +
  ">";
export const check = (id, label, on = false) =>
  '<label><input type="checkbox" id="' +
  id +
  '" ' +
  (on ? "checked" : "") +
  "> " +
  esc(label) +
  "</label>";
export const btn = (label, action, cls = "", id = "") =>
  '<button class="' +
  cls +
  '" data-act="' +
  action +
  '" data-id="' +
  esc(id) +
  '">' +
  esc(label) +
  "</button>";
export const top = (title, desc, action = "") =>
  '<div class="top"><div><h1>' +
  esc(title) +
  "</h1><p>" +
  esc(desc) +
  '</p></div><div class="actions">' +
  action +
  "</div></div>";
export const table = (heads, rows) =>
  '<div class="tablewrap"><table><thead><tr>' +
  heads.map((h) => "<th>" + esc(h) + "</th>").join("") +
  "</tr></thead><tbody>" +
  rows
    .map((c) => "<tr>" + c.map((v) => "<td>" + v + "</td>").join("") + "</tr>")
    .join("") +
  "</tbody></table></div>";
export const panel = (title, body) =>
  '<section class="panel"><div class="panelhead"><h2>' +
  esc(title) +
  "</h2></div>" +
  body +
  "</section>";
export const foot = (body) => '<div class="foot">' + body + "</div>";
export const box = (text) => '<div class="box">' + esc(text) + "</div>";
export const val = (id) => $("#" + id)?.value ?? "";
export const on = (id) => $("#" + id)?.checked ?? false;
export const view = (html) => {
  $("#view").innerHTML = html;
};
export const modal = (title, html) => {
  const d = $("#dialog");
  d.innerHTML =
    '<div class="panelhead"><h2>' +
    esc(title) +
    "</h2>" +
    btn("关闭", "close") +
    "</div>" +
    html;
  if (!d.open) d.showModal();
};
export const hide = () => {
  if ($("#dialog").open) $("#dialog").close();
};
export const actions = { close: hide };
export const store = { home: null };
let timer;
export function tell(message) {
  $("#notice").textContent = message;
  $("#notice").hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#notice").hidden = true), 6500);
}
export async function api(op, payload = {}, binary = false) {
  const r = await fetch("/api/" + op, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!r.ok) {
    let msg;
    try {
      msg = (await r.json()).error;
    } catch {}
    throw Error(msg || "请求失败，请重试");
  }
  if (binary) return r.blob();
  const data = await r.json();
  // Open visitor sessions can still hold drafts and batches created under the previous preset name.
  const previous = "考勤算薪（原表公式）", current = "餐饮门店考勤薪酬";
  const records = [data, data?.definition, data?.task, ...(data?.templates || []),
    ...(data?.tasks || []), ...(data?.results || []), ...(data?.imports || [])];
  for (const item of records) {
    if (item?.name === previous || /^\d{4}-\d{2} · 考勤算薪（原表公式）$/.test(item?.name)) {
      item.name = item.name.replace(previous, current);
    }
    if (item?.note === "五表联算，按模拟证件编号取数。保留 32 个首行公式和 13 行参数。应发工资为核对项，实发工资保留为手填列。")
      item.note = "按月核对餐饮门店员工的计时工资、销售提成、翻台奖金和夜宵补贴，汇总个人应发工资。";
  }
  return data;
}
export function downloadFile(blob, filename) {
  const url=URL.createObjectURL(blob), a=document.createElement("a");
  a.href=url; a.download=filename; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
let count = 0;
export async function run(fn, label = "正在处理…") {
  count++;
  $("#busy span").textContent = label;
  $("#busy").hidden = false;
  try {
    return await fn();
  } catch (e) {
    tell(e.message || "操作未完成");
  } finally {
    if (!--count) $("#busy").hidden = true;
  }
}
export const go = (page, id = "") => {
  hide();
  location.hash = page + (id ? "/" + id : "");
};
export const date = (t) =>
  t ? new Date(t).toLocaleString("zh-CN", { hour12: false }) : "—";
export const money = (v) =>
  v == null
    ? "—"
    : Number(v).toLocaleString("zh-CN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
export const letter = (i) => {
  let v = "";
  for (i++; i; i = Math.floor((i - 1) / 26))
    v = String.fromCharCode(65 + ((i - 1) % 26)) + v;
  return v;
};
export const srcNames = {
  "": "未关联",
  staff: "员工档案",
  salary: "月度薪资",
  att: "月度考勤",
  param: "核对参数",
  flow: "工作流示例",
};
export const labels = {
  key: "工号",
  name: "姓名",
  dept: "部门",
  job: "岗位",
  month: "所属期",
  rate: "时薪",
  heat: "高温补贴",
  days: "应出勤天数",
  actual: "实际出勤天数",
  hours: "实际出勤时长",
  document: "模拟证件号码", documentType: "模拟证件类型", phone: "模拟手机号", card: "模拟工资卡号",
  hireDate: "入职日期（Excel 日期值）", healthExpiry: "健康证有效期", employment: "用工类型",
  jobCode: "岗位代码（1服务员、2收银员、3后厨）",
  serviceYears: "已满工龄（年）",
  flexible: "灵活用工标志（1是、0否）",
  sales: "个人推销金额", turns: "门店翻台率（倍）", reviews: "顾客好评数",
  loss: "食材损耗率", tax: "本期已核定税额", otherDed: "其他扣款",
  night: "夜宵出勤次数", holiday: "节假日加班小时", weekend: "周末加班小时",
  parameter: "参数名称",
  value: "参数值",
  note: "说明",
  recordState: "记录状态",
  reason: "缺失原因",
};
export const modes = {
  pending: "待配置",
  source: "来源列",
  manual: "手填列",
  formula: "公式列",
};
export const roles = {
  operator: "算薪经办人",
  viewer: "查看者",
  editor: "模板制作人",
  admin: "模板管理员",
};
export const rights = {
  view: "查看",
  use: "使用",
  edit: "编辑",
  manage: "管理",
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-act]");
  if (b && actions[b.dataset.act])
    run(
      () => actions[b.dataset.act](b.dataset.id, b),
      b.dataset.act === "calculate"
        ? "GcExcel 正在计算当前输入版本…"
        : "正在处理…",
    );
});
