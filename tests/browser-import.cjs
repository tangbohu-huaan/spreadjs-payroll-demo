const {chromium} = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const act = name => page.locator('[data-act="' + name + '"]').first().click();
    const settled = () => page.locator("#busy").waitFor({state:"hidden"});
    await page.goto(process.env.DEMO_URL || "http://127.0.0.1:18139");
    await act("startMaking");
    await act("loadTrial");
    await page.locator("#importMode").selectOption("samples");
    await page.locator("#scrub").check();
    await act("createDraft");
    await act("next");
    await page.locator("#colSel").selectOption({label:"D · 应发金额"});
    await act("probe");
    await page.getByText(/样例结果 240/).waitFor();
    await act("close");
    await act("fillPreview");
    await act("applyFill");
    await settled();
    await act("next");
    await page.locator("#bindsubtotal").selectOption({label:"D · 应发金额"});
    await act("next");
    await act("toManage");
    await page.locator("#releaseNote").fill("虚构工时和单价试算");
    await act("publish");
    await page.getByText("核对模板已发布").waitFor();
    await page.reload();
    await page.getByRole("heading",{name:"权限与发布"}).waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS · 双表文件首行公式与跨表引用、8×30=240、填充预览、发布和重开");
  } finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1;});
