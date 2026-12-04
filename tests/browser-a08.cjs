const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    headless: true,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const action = (name) => page.locator('[data-act="' + name + '"]').first().click();
    const ready = () => page.locator("#busy").waitFor({ state: "hidden" });

    await page.goto(process.env.DEMO_URL || "http://127.0.0.1:18139");
    const csv = await page.evaluate(() => window.readExcel(
      new File(["工号,所属期,实际出勤时长\r\nE001,2026-11,8\r\n"], "工时.csv"),
      true
    ));
    assert.deepEqual(csv[0].headers, ["工号", "所属期", "实际出勤时长"]);
    assert.equal(csv[0].rows[0].values[2], 8);
    const sizeChecks = await page.evaluate(async () => {
      const bytes = await (await fetch("/samples/hourly-supplement.xlsx")).arrayBuffer();
      const zip = await JSZip.loadAsync(bytes);
      const limit = 20 * 1024 * 1024;
      zip.file("padding", new Uint8Array(0));
      const overhead = (await zip.generateAsync({type:"uint8array",compression:"STORE"})).length;
      zip.file("padding", new Uint8Array(limit - overhead));
      const packed = await zip.generateAsync({type:"uint8array",compression:"STORE"});
      const ok = await readExcel(new File([packed],"limits.xlsx"),true);
      let rejected = false;
      try { await readExcel(new File([packed,"x"],"limits.xlsx"),true); }
      catch (error) { rejected = error.message.includes("20 MB"); }
      return [packed.length,ok[0].rows.length,rejected];
    });
    assert.deepEqual(sizeChecks,[20*1024*1024,101,true]);
    await page.getByRole("button", { name: "体验企业月度算薪" }).click();
    await action("makeTask");
    await page.waitForFunction(() => Array.from(document.querySelectorAll("#spread canvas")).some(canvas => canvas.width > 400 && canvas.height > 200));
    await ready();

    let grid = await page.evaluate(() => {
      const book = GC.Spread.Sheets.findControl(document.querySelector("#spread"));
      const sheet = book.getSheetFromName("算薪汇总");
      return [sheet.getValue(1, 3), sheet.getValue(2, 3)];
    });
    assert.deepEqual(grid, [null, null]);

    await action("refresh");
    await ready();
    await page.getByText(/公式预览 · 输入 V1.*694,845.00 元/).waitFor();
    assert.ok(await page.locator("#spread").evaluate(el =>
      GC.Spread.Sheets.findControl(el).getSheetFromName("算薪汇总") != null));

    await action("upload");
    await action("sampleData");
    await page.locator("#maparea select").first().waitFor();
    await page.locator("#overwrite").check();
    await action("preview");
    await page.locator("#diff tbody tr").first().waitFor();
    const preview = await page.locator("#diff").innerText();
    assert.equal(await page.locator("#diff tbody tr").count(),101);
    assert.match(preview, /E002/);
    assert.match(preview, /159 → 160/);
    assert.match(preview, /所属期不符/);
    await action("commit");
    await page.waitForFunction(() => Array.from(document.querySelectorAll("#spread canvas")).some(canvas => canvas.width > 400 && canvas.height > 200));
    await ready();

    await action("refresh");
    await ready();
    await page.getByText(/公式预览 · 输入 V2.*694,880.00 元/).waitFor();
    const versionsBeforeCalculation = await page.locator("#workstatus").innerText();
    assert.match(versionsBeforeCalculation, /正式结果版本 0 个/);

    await action("calculate");
    await page.locator("#rows tbody").waitFor();
    await ready();
    assert.equal(await page.locator(".stat b").nth(1).innerText(), "100");
    assert.equal(await page.locator(".stat b").nth(3).innerText(), "694,880.00");
    assert.equal(await page.locator(".stat b").nth(4).innerText(), "694,880.00");
    assert.deepEqual(errors, []);

    await action("returnResult");
    await page.locator("#view").getByText(/R1 · 694,880.00 元/).waitFor();
    await page.reload();
    await page.getByText(/R1 · 694,880.00 元/).waitFor();
    await action("work");
    await page.waitForFunction(() => window.GC?.Spread.Sheets.findControl(document.querySelector("#spread"))?.getSheetFromName("算薪汇总")?.getValue(2,4) === 5600);
    const browserVersion = await page.evaluate(() => navigator.userAgent);
    console.log(JSON.stringify({
      scenario: "A08",
      initialFormulaPreview: 694845,
      reopenedAfterSave: true,
      refreshedAfterSupplement: 694880,
      payrollVersionBeforeCalculation: 0,
      validEmployees: 100,
      grossTotal: 694880,
      netTotal: 694880,
      browserVersion,
      failures: errors.length
    }));
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
