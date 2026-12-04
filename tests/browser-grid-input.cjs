// Exercises actual grid editing and the browser clipboard on the same payroll batch.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

async function verify(page) {
  const act = name => page.locator('[data-act="' + name + '"]').first().click();
  const ready = () => page.locator("#busy").waitFor({state:"hidden"});
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const shortcut = process.platform === "darwin" ? "Meta" : "Control";
  await page.goto(process.env.DEMO_URL || "http://127.0.0.1:18139");
  await page.locator("#nav-templates").click();
  await page.locator('[data-act="use"][data-id="store-v1"]').click();
  await page.locator("#people").fill("E001,E002,E003,E004");
  await act("makeTask");await ready();
  let host = page.locator("#spread");
  const workReady = async () => {
    await page.waitForFunction(()=>document.querySelector("#editSheet")?.onchange != null);
    await ready();
  };
  await workReady();
  const read = (name,row,col) => host.evaluate((el,[n,r,c]) =>
    GC.Spread.Sheets.findControl(el).getSheetFromName(n).getValue(r,c),[name,row,col]);
  async function clickCell(row,col,double=false) {
    await host.scrollIntoViewIfNeeded();
    const pt = await host.evaluate((el,[r,c]) => {
      const sheet=GC.Spread.Sheets.findControl(el).getActiveSheet();
      sheet.showCell(r,c,GC.Spread.Sheets.VerticalPosition.nearest,GC.Spread.Sheets.HorizontalPosition.nearest);
      const rect=sheet.getCellRect(r,c), box=el.getBoundingClientRect();
      return {x:box.left+rect.x+rect.width/2,y:box.top+rect.y+rect.height/2};
    },[row,col]);
    await page.mouse.click(pt.x,pt.y,{clickCount:double?2:1});
  }
  async function paste(text) {
    await page.evaluate(value=>navigator.clipboard.writeText(value),text);
    await page.keyboard.press(shortcut+"+v");
  }
  await act("calculate");await ready();
  const firstNet=await page.locator(".stat b").last().innerText();
  await act("work");await workReady();
  await page.locator("#editSheet").selectOption("main");
  await clickCell(1,4,true);
  await page.keyboard.press(shortcut+"+a");await page.keyboard.type("153");await page.keyboard.press("Enter");
  await act("saveInputs");await ready();
  assert.equal(await read("门店月度考勤",1,2),153);
  // A rectangular paste crossing the calculated base-pay column must be rejected as a unit.
  await clickCell(1,5);
  await paste("999\t777");
  await page.locator('[gcuielement="dialogOverlay"]').waitFor();
  await page.getByText("确定",{exact:true}).last().click();
  await act("saveInputs");await ready();
  assert.equal(await read("门店薪酬汇总",1,5),30);
  await clickCell(1,4);
  await paste("155\t31\n160\t37");
  await page.waitForFunction(()=>GC.Spread.Sheets.findControl(document.querySelector("#spread")).getActiveSheet().getValue(2,5)===37);
  await act("saveInputs");await ready();
  assert.equal(await read("门店月度考勤",1,2),155);
  assert.equal(await read("门店月度薪资",2,2),37);
  await clickCell(1,4);await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press(shortcut+"+c");
  await page.waitForFunction(async()=> (await navigator.clipboard.readText()).trim()==="155\t31");
  await clickCell(3,4);await page.keyboard.press(shortcut+"+v");
  await act("saveInputs");await ready();
  assert.equal(await read("门店月度薪资",3,2),31);
  await page.reload();await workReady();
  assert.equal(await read("门店薪酬汇总",3,4),155);
  await page.locator("#editSheet").selectOption("salary");
  await clickCell(1,3);await paste("600");await act("saveInputs");await ready();
  assert.equal(await read("门店月度薪资",1,3),600);
  await act("refresh");await ready();
  assert.equal(await read("门店薪酬汇总",1,7),60);
  await act("upload");await ready();
  await page.locator("#dataFile").setInputFiles(path.resolve(__dirname,"../vue3/public/samples/supplement.xlsx"));
  await page.locator("#insheet").selectOption({label:"收入补录"});
  await page.locator("#overwrite").check();
  await act("preview");await ready();await act("commit");await workReady();
  assert.equal(await read("门店薪酬汇总",4,17),100);
  await act("calculate");await ready();
  assert.equal(await page.locator(".stat b").nth(1).innerText(),"4");
  assert.notEqual(await page.locator(".stat b").last().innerText(),firstNet);
  await page.locator("#version").selectOption("1");await ready();
  assert.equal(await page.locator(".stat b").last().innerText(),firstNet);
  await page.locator("#role").selectOption("admin");
  await page.locator("#nav-rules").click();
  await page.locator('[data-act="edit"][data-id="store-v1"]').click();
  await act("templateBook");
  await page.locator("#dialog[open] [data-act=selectSampleSheet]").filter({hasText:"门店月度薪资"}).click();
  host = page.locator("#templateGrid");
  await clickCell(1,3);
  await paste("800");
  await act("saveSampleInputs");await ready();
  await page.locator("#sampleStatus").filter({hasText:"试算输入已保存"}).waitFor();
  await page.locator("#dialog[open] [data-act=close]").first().click();
  await act("next");
  await page.locator("#colSel").selectOption({label:"H · 个人提成"});
  await act("probe");
  await page.getByText(/样例结果 80/).waitFor();
  assert.deepEqual(errors,[]);
  console.log("PASS · 汇总表双击、跨行跨列系统剪贴板、跨表回写、重开、Excel 导入、重算、历史版本与草稿试算输入");
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:940},permissions:["clipboard-read","clipboard-write"]});
    page.setDefaultTimeout(9000);page.setDefaultNavigationTimeout(15000);
    await verify(page);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
