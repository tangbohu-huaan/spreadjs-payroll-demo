// Run with Playwright and an installed Chromium browser, against a started demo.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");

async function verify(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const action = (name) =>
    page
      .locator('[data-act="' + name + '"]')
      .first()
      .click();
  const ready = () => page.locator("#busy").waitFor({ state: "hidden" });
  await page.goto(process.env.DEMO_URL || "http://127.0.0.1:18139");
  await page.locator("#nav-templates").click();
  await page.locator('[data-act="use"][data-id="attendance-v1"]').click();
  const opening = Date.now();
  await action("makeTask");
  await page.locator("#spread canvas:visible").first().waitFor();
  await ready();
  const openToEditableMs = Date.now() - opening;
  await page.locator('[data-act="calculate"]').evaluate((button) => {
    button.addEventListener(
      "click",
      () => performance.mark("calculate-click"),
      { once: true },
    );
  });
  await action("calculate");
  await page.locator("#rows tbody").waitFor();
  await ready();
  const calculationMs = await page.evaluate(() =>
    Math.round(
      performance.measure("results-visible", "calculate-click").duration,
    ),
  );
  assert.equal(await page.locator(".stat b").nth(1).innerText(), "98");
  assert.equal(await page.locator(".stat b").last().innerText(), "452,326.00");
  await page.locator("#resultFilter").selectOption("仅异常");
  await action("trace");
  await action("locate");
  await page.locator("#spread canvas:visible").first().waitFor();
  await ready();
  const active = await page.evaluate(() => {
    const sheet = GC.Spread.Sheets.findControl(
      document.querySelector("#spread"),
    ).getActiveSheet();
    return [
      sheet.name(),
      sheet.getActiveRowIndex(),
      sheet.getActiveColumnIndex(),
    ];
  });
  assert.deepEqual(active, ["月考勤统计表", 3, 4]);

  await action("upload");
  await action("sampleData");
  await action("preview");
  await action("commit");
  await action("calculate");
  await page.locator("#rows tbody").waitFor();
  assert.equal(await page.locator(".stat b").nth(1).innerText(), "99");
  assert.equal(await page.locator(".stat b").last().innerText(), "456,336.00");
  await page.locator("#version").selectOption("1");
  await page.getByText("历史结果 · 已过期").waitFor();
  assert.equal(await page.locator(".stat b").nth(1).innerText(), "98");

  await action("work");
  await page.locator("#spread canvas:visible").first().waitFor();
  await ready();
  const grid = await page.evaluate(async () => {
    const book = GC.Spread.Sheets.findControl(
      document.querySelector("#spread"),
    );
    const salary = book.getSheetFromName("本月薪资表");
    book.setActiveSheet(salary.name());
    const initial = book.getSheetFromName("算薪汇总表").getValue(1, 32);
    // Batch write through the public SpreadJS API used by fill/paste operations.
    salary.setActiveCell(4, 4);
    const started = performance.now();
    salary.setArray(1, 4, [[10], [20], [30]]);
    await new Promise(requestAnimationFrame);
    salary.startEdit();
    const editable = salary.isEditing();
    const fillMs = Math.round(performance.now() - started);
    salary.endEdit(true);
    return { initial, editable, fillMs };
  });
  assert.equal(grid.initial, 4022);
  assert.equal(grid.editable, true);
  await page.getByText(/待重算.*输入 V3/).waitFor();
  await action("calculate");
  await page.locator("#rows tbody").waitFor();
  assert.equal(await page.locator(".stat b").last().innerText(), "456,396.00");

  await page.locator("#role").selectOption("admin");
  await action("create");
  await action("loadTemplate");
  await page.locator("#scrub").check();
  await action("createDraft");
  const candidates = page.locator('[data-act="recommend"]');
  await candidates.first().waitFor();
  for (const candidate of await candidates.all()) await candidate.click();
  for (let step = 0; step < 3; step++) {
    await action("next");
    await ready();
  }
  await action("toManage");
  await page.locator("#releaseNote").fill("示例收入核对");
  await action("publish");
  await page.getByText("核对模板已发布").waitFor();
  const published = page.url().split("/").pop();
  await page.locator("#role").selectOption("operator");
  await page.locator("#nav-enterprise").click();
  await page.locator('[data-act="use"][data-id="' + published + '"]').click();
  await action("makeTask");
  await page.locator("#spread canvas:visible").first().waitFor();
  await ready();
  await action("calculate");
  await page.locator("#rows tbody").waitFor();
  assert.equal(await page.locator(".stat b").last().innerText(), "452,326.00");
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      rows: 99,
      mainColumns: 45,
      formulaColumns: 10,
      fillCells: 3,
      openToEditableMs,
      fillToEditableMs: grid.fillMs,
      clickToResultsMs: calculationMs,
      browser: page.context().browser().version(),
      machine: require("node:os").cpus()[0].model,
      runs: 1,
      failures: 0,
    }),
  );
}

(async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 960 },
    });
    await verify(page);
    console.log(
      "PASS · 工作簿展示、主动计算、异常定位、批量输入、导入补录和模板发布",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
