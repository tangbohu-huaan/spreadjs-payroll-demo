import {openTemplateDesign, leaveTemplateDesign} from "./template-design.js";
import {
  $,
  api,
  actions,
  btn,
  go,
  hide,
  roles,
  run,
  store,
  top,
  val,
  view,
} from "./ui.js";
import { importTemplate, editor, manage, structure } from "./templates.js";
import { newTask, workspace, result, importTask, leave } from "./tasks.js";
import {
  overview,
  batches,
  templateIndex,
  register,
  resources,
  detail,
  dataset,
  isPublic,
} from "./portal.js";
import { navPages } from "./navigation.js";

const names = {
  import: "导入工作簿",
  edit: "制作模板",
  design: "编辑工作簿",
  manage: "权限与发布",
  structure: "模板结构",
  choose: "选择计薪模板",
  new: "新建算薪批次",
  work: "算薪工作台",
  result: "结果核对",
  upload: "补录与匹配",
  detail: "批次详情",
};
Object.assign(actions, {
  startMaking: async () => {
    if (!["admin", "editor"].includes(store.home.role))
      await api("role", { role: "admin" });
    go("import");
  },
  use: (id) => go("new", id),
  openDesign: async id => {
    const draft = await api("draft",{template:id});
    go("design",draft.id);
  },
  edit: async (id) => {
    const t = await api("draft", { template: id });
    go("edit", t.id);
  },
  structure: (id) => go("structure", id),
  manage: (id) => go("manage", id),
  create: () => go("import"),
  center: () => go("templates"),
  work: (id) => go("work", id),
  result: (id) => go("result", id),
});
function owner(page, id) {
  if (navPages[page]) return page;
  if (page === "structure")
    return isPublic(store.home.templates.find((t) => t.id === id) || {})
      ? "templates"
      : "enterprise";
  return (
    {
      import: "enterprise",
      edit: "rules",
      design: "rules",
      manage: "releases",
      result: "results",
      upload: "imports",
      new: "tasks",
      choose: "tasks",
      detail: "tasks",
      work: "tasks",
    }[page] || "overview"
  );
}
async function render() {
  const [page, id, version, mode] = (
    location.hash.slice(1) || "overview"
  ).split("/");
  await leaveTemplateDesign();
  await leave();
  hide();
  try {
    store.home = await api(page === "overview" ? "experience" : "home");
  } catch (error) {
    view(
      top(
        "工作区暂时无法加载",
        error.message,
        btn("重新加载", "retryPage", "primary"),
      ),
    );
    return;
  }
  $("#role").value = store.home.role;
  const active = owner(page, id),
    title = navPages[page]?.title || names[page] || "工作概览";
  $("#crumb").textContent = navPages[active].group + "　/　" + title;
  document.title = title + " · 月度算薪";
  for (const el of document.querySelectorAll("#left-menu nav a")) {
    const selected = el.id === "nav-" + active;
    el.classList.toggle("active", selected);
    if (selected) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  }
  const main = $("main");
  main.dataset.page = page;
  main.classList.toggle("workbook-page", ["design", "work"].includes(page));
  main.classList.toggle("list-page", ["tasks", "journal", "results", "exceptions", "samples", "staff", "att", "salary", "result"].includes(page));
  main.classList.toggle("panel-page", ["detail", "imports", "structure", "edit", "manage", "import", "upload", "new"].includes(page));
  $("#view").scrollTop = 0;
  view('<p class="empty">正在打开…</p>');
  try {
    switch (page) {
      case "overview":
        return overview();
      case "templates":
      case "enterprise":
      case "rules":
      case "releases":
      case "choose":
        return templateIndex(page);
      case "tasks":
        return batches(id);
      case "detail":
        return await detail(id);
      case "samples":
        return resources();
      case "results":
      case "imports":
      case "exceptions":
      case "journal":
        return await register(page);
      case "staff":
      case "att":
      case "salary":
        return await dataset(page);
      case "import":
        return await importTemplate();
      case "design":
        return await openTemplateDesign(id);
      case "edit":
        return await editor(id);
      case "manage":
        return await manage(id);
      case "structure":
        return await structure(id);
      case "new":
        return await newTask(id);
      case "work":
        return await workspace(id);
      case "result":
        return await result(id, version, mode);
      case "upload":
        return await importTask(id);
      default:
        return view(
          top(
            "找不到页面",
            "请从左侧菜单选择业务功能。",
            btn("返回工作概览", "home"),
          ),
        );
    }
  } catch (error) {
    view(top("无法打开此页面", error.message, btn("返回工作概览", "home")));
  }
}
actions.retryPage = () => route();
actions.home = () => go("overview");
let queue = Promise.resolve();
function route() {
  queue = queue.then(() => run(render, "正在打开工作区…"));
}
window.addEventListener("hashchange", route);
$("#role").onchange = () =>
  run(async () => {
    const role = val("role");
    await leaveTemplateDesign();
    await leave();
    await api("role", { role });
    const page =
      role === "operator"
        ? "overview"
        : role === "admin" || role === "editor"
          ? "enterprise"
          : "templates";
    if (location.hash === "#" + page) route();
    else go(page);
  });
route();
