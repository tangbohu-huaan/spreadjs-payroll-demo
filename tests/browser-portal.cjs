// Exercises the visitor's navigation, sample state, downloads, cell selection and field permissions.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const failures = [];
    page.on("pageerror", (e) => failures.push(e.message));
    const nav = (id) => page.locator("#nav-" + id).click();
    const act = (id) =>
      page
        .locator('[data-act="' + id + '"]')
        .first()
        .click();
    const ready = () => page.locator("#busy").waitFor({ state: "hidden" });
    await page.goto(process.env.DEMO_URL || "http://127.0.0.1:18139");
    await page.getByRole("heading", { name: "月度算薪工作台" }).waitFor();
    assert.equal(await page.locator("#left-menu nav a").count(), 14);
    assert.equal(await page.locator(".home-lower tbody tr").count(), 3);
    const seed = await page
      .locator(".home-lower .row-title")
      .first()
      .getAttribute("href");
    await page.reload();
    await page.locator(".home-lower .row-title").first().waitFor();
    assert.equal(
      await page.locator(".home-lower .row-title").first().getAttribute("href"),
      seed,
    );
    await nav("enterprise");
    await page.getByRole("heading", { name: "运营一部计时薪酬" }).waitFor();
    for (const id of ["staff", "att", "salary"]) {
      await nav(id);
      await page
        .getByRole("heading", {
          name: { staff: "员工档案", att: "月度考勤", salary: "薪资数据" }[id],
          exact: true,
        })
        .waitFor();
      await page.locator("#pager").waitFor();
      await ready();
      assert.match(await page.locator("#pager").innerText(), /共 99 条/);
      await page.locator("#nextPage").click();
      await page.locator("#employee").fill("E003");
      assert.equal(await page.locator("#datasetRows tbody tr").count(), 1);
      if (id === "att")
        assert.match(await page.locator("#datasetRows").innerText(), /缺失/);
    }
    await nav("exceptions");
    await page.getByRole("link", { name: "处理异常" }).click();
    await ready();
    await page.locator("#resultFilter").waitFor();
    assert.equal(await page.locator("#resultFilter").inputValue(), "仅异常");
    assert.equal(await page.locator("#rows tbody tr").count(), 3);
    await nav("results");
    await page.locator("#entries tbody").waitFor();
    const download = page.waitForEvent("download");
    await act("exportVersion");
    const file = await download;
    assert.match(file.suggestedFilename(), /-R1\.xlsx$/);
    const bytes = await require("node:fs/promises").readFile(await file.path());
    assert.equal(bytes.subarray(0, 2).toString(), "PK");
    const tabs = await page.evaluate(async (data) => {
      const z = await JSZip.loadAsync(data, { base64: true });
      return z.file("xl/workbook.xml").async("text");
    }, bytes.toString("base64"));
    assert.match(tabs, /核对明细/);
    assert.match(tabs, /批次摘要/);
    await nav("tasks");
    await page.locator("#query").fill("十一月企业收入异常");
    assert.equal(await page.locator("#entries tbody tr").count(), 1);
    await page.getByRole("link", { name: "＋ 新增算薪" }).click();
    await page.locator('[data-act=use][data-id="attendance-v1"]').click();
    await act("pickStaff");
    await page.locator("#staffSearch").fill("E001");
    await page.locator("#staffAll").click();
    await page.locator("#staffApply").click();
    assert.equal(await page.locator("#people").inputValue(), "E001");
    await page.locator("#batchName").fill("单人核对批次");
    await act("makeTask");
    await page.locator("#spread canvas:visible").first().waitFor();
    await ready();
    await act("upload");
    const form = page.waitForEvent("download");
    await act("inputForm");
    assert.match((await form).suggestedFilename(), /单人核对批次-补录.xlsx/);
    await nav("releases");
    await act("portalRole");
    await page.locator('[data-act=manage][data-id="hourly-v1"]').click();
    await page.locator("[data-input-right][value=hours]").uncheck();
    await act("saveInputRights");
    await ready();
    await nav("rules");
    await page.locator('[data-act=edit][data-id="hourly-v1"]').click();
    await act("templateBook");
    await page.locator("#templateGrid canvas:visible").first().waitFor();
    await ready();
    await act("configureCell");
    await page.locator("#colSel").waitFor();
    await page.locator("#role").selectOption("operator");
    await page.locator(".hero").waitFor();
    const protection = await page.evaluate(async () => {
      const post = async (op, data = {}) =>
        fetch("/api/" + op, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
      const home = await (await post("home")).json(),
        task = home.tasks.find((k) => k.template === "hourly-v1");
      const resp = await post("edit", {
        task: task.id,
        rev: task.rev,
        changes: [{ key: "E001", col: "hours", value: 9 }],
      });
      return resp.status;
    });
    assert.equal(protection, 403);
    await nav("journal");
    await page.getByRole("heading", { name: "会话记录" }).waitFor();
    await nav("samples");
    await page.getByRole("heading", { name: "Excel 工作簿" }).waitFor();
    assert.equal(await page.locator("#view a[download]").count(), 6);
    assert.equal(await page.locator('#view a[href="/samples/attendance-original.xlsx"]').count(), 1);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".menu-toggle").click();
    await nav("overview");
    await page.locator(".hero").waitFor();
    assert.equal(await page.locator("#left-menu").isVisible(), false);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    assert.deepEqual(failures, []);
    console.log(
      "PASS · 14 个菜单、隔离示例批次、人员选择、来源分页、异常定位入口、两种 XLSX 导出、在线工作簿选列、字段权限与移动导航",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
