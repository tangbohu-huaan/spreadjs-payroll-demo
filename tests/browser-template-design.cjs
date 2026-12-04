const {chromium}=require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert=require("node:assert/strict");
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try {
    const page=await browser.newPage({viewport:{width:2120,height:960}});
    page.setDefaultTimeout(8000);
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    const action=name=>page.locator('[data-act="'+name+'"]').first().click();
    const ready=()=>page.locator("#busy").waitFor({state:"hidden"});
    const grid=page.locator("#designGrid");
    const chooseCell=async(r,c)=>{
      await grid.scrollIntoViewIfNeeded();
      const pt=await grid.evaluate((el,[row,col])=>{
        const sh=GC.Spread.Sheets.findControl(el).getActiveSheet();
        sh.showCell(row,col,GC.Spread.Sheets.VerticalPosition.nearest,GC.Spread.Sheets.HorizontalPosition.nearest);
        const box=el.getBoundingClientRect(),rect=sh.getCellRect(row,col);
        return [box.left+rect.x+rect.width/2,box.top+rect.y+rect.height/2];
      },[r,c]);await page.mouse.click(...pt);
    };
    const typeCell=async(r,c,value)=>{await chooseCell(r,c);await page.keyboard.press("F2");await page.keyboard.press(process.platform==="darwin"?"Meta+a":"Control+a");await page.keyboard.insertText(value);await page.keyboard.press("Enter");};
    const save=async()=>{await action("designSave");await ready();const msg=await page.locator("#designStatus").innerText();assert.equal(msg,"草稿已保存");};
    await page.goto(process.env.DEMO_URL || "http://127.0.0.1:18139");
    await page.locator(".hero").waitFor();await ready();await page.locator("#role").selectOption("admin");await page.waitForURL("**/#enterprise");await ready();await page.locator("#nav-templates").click();
    await page.locator('[data-act=openDesign][data-id="hourly-v1"]').click();await grid.waitFor();await ready();
    const initialViewport = page.viewportSize();
    for (const viewport of [{width:1366,height:768}, {width:390,height:844}, initialViewport]) {
      await page.setViewportSize(viewport);
      await page.waitForFunction(() => {
        const documentRoot = document.scrollingElement;
        const view = document.querySelector("#view");
        const editor = document.querySelector("#templateDesigner").getBoundingClientRect();
        const sheet = document.querySelector("#designGrid").getBoundingClientRect();
        return documentRoot.scrollHeight === documentRoot.clientHeight &&
          view.scrollHeight === view.clientHeight && editor.bottom <= innerHeight &&
          innerHeight - editor.bottom < 16 && sheet.bottom <= editor.bottom && sheet.height > 250;
      });
    }
    await page.locator("#designName").fill("月度绩效试算");
    const designer=page.locator("#templateDesigner");
    for(const tab of ["开始","插入","页面布局","公式","数据","审阅","视图"])
      assert.equal(await designer.getByRole("tab",{name:tab,exact:true}).count(),1);
    const insert=async name=>{
      await designer.locator('[data-command="ribbon.cellsInsert"] .dropdown-btn').click();
      await page.getByText(name,{exact:true}).last().click();
    };
    await chooseCell(0,3);await insert("插入工作表列");
    await page.keyboard.press(process.platform==="darwin"?"Meta+z":"Control+z");
    assert.equal(await grid.evaluate(el=>GC.Spread.Sheets.findControl(el).getActiveSheet().getValue(0,3)),"应发金额");
    await insert("插入工作表列");
    assert.equal(await grid.evaluate(el=>GC.Spread.Sheets.findControl(el).getSheet(1).getRowCount()),2);
    assert.equal(await grid.evaluate(el=>GC.Spread.Sheets.findControl(el).getSheet(1).getValue(1,0)),null);
    await typeCell(0,3,"绩效奖励");await typeCell(1,3,"=200");
    await typeCell(1,4,"=SUM(D2,ROUND(B2*C2,2))");
    await chooseCell(1,4);await designer.getByRole("checkbox",{name:"加粗",exact:true}).first().click();
    await insert("插入工作表");
    await typeCell(0,0,"绩效备注");await typeCell(1,0,'="本月试算"');
    // Comments are native workbook objects, not part of the payroll rule schema.
    await grid.evaluate(el=>GC.Spread.Sheets.findControl(el).getActiveSheet().comments.add(1,0,"绩效试算说明"));
    await save();
    const id=page.url().split("/").pop();
    const read=()=>page.evaluate(async id=> (await fetch("/api/structure",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({template:id})})).json(),id);
    let def=await read();const main=def.sheets.find(s=>s.id===def.main);
    assert.equal(main.cols[3].name,"绩效奖励");assert.equal(main.cols[3].expr,"200");assert.equal(main.cols[4].id,"gross");
    assert.match(main.cols[4].layout.body.font,/bold|700/);assert.equal(def.sheets.length,4);
    const notes=def.sheets.find(s=>s.cols[0].name==="绩效备注");assert.equal(notes.cols[0].expr,'"本月试算"');
    await page.reload();await grid.waitFor();await ready();
    assert.match(await grid.evaluate(el=>GC.Spread.Sheets.findControl(el).getActiveSheet().getFormula(1,4)),/ROUND/);
    await designer.locator('[data-command="fileMenuButton"]').click();
    await page.getByText("导出",{exact:true}).last().click();
    await page.getByText("导出 Excel 文件",{exact:true}).click();
    const download=page.waitForEvent("download");
    await page.getByText("确定",{exact:true}).last().click();
    const file=await download;
    assert.match(file.suggestedFilename(),/\.xlsx$/i);
    const bytes=await require("node:fs/promises").readFile(await file.path());
    const exported=await page.evaluate(async data=>{
      const zip=await JSZip.loadAsync(data,{base64:true}), parts=Object.keys(zip.files);
      return Promise.all(parts.filter(n=>/^xl\/(worksheets\/sheet\d+|comments.*)\.xml$/.test(n)).map(n=>zip.file(n).async("text")));
    },bytes.toString("base64"));
    assert.ok(exported.some(xml=>xml.includes("ROUND(")));
    assert.ok(exported.some(xml=>xml.includes("绩效试算说明")));
    await page.reload();await grid.waitFor();await ready();
    await action("designManage");await page.locator("#releaseNote").fill("每人增加绩效奖励 200 元");
    await action("publish");await page.getByText("核对模板已发布").waitFor();
    await page.locator("#role").selectOption("operator");await page.locator(".hero").waitFor();await ready();await page.locator("#nav-enterprise").click();
    await page.locator('[data-act=use][data-id="'+id+'"]').click();await action("makeTask");
    await page.waitForFunction(()=>document.querySelector("#editSheet")?.onchange!=null);await ready();
    assert.match(await page.locator("#spread").evaluate(el=>GC.Spread.Sheets.findControl(el).getActiveSheet().getCell(2,4).font()),/bold|700/);
    await action("calculate");await page.locator("#rows tbody").waitFor();await ready();
    assert.equal(await page.locator(".stat b").last().innerText(),"714,845.00");
    const old=await page.evaluate(async()=>{
      const call=async(op,d)=> (await fetch("/api/"+op,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(d)})).json();
      const k=await call("newTask",{template:"hourly-v1",month:"2026-11",dept:"全部",people:""});
      return (await call("refresh",{task:k.id,rev:1})).netTotal;
    });
    assert.equal(old,694845);assert.deepEqual(errors,[]);
    console.log("PASS · Designer 默认功能区、原生插列、撤销、跨列公式、新工作表、字体格式、保存重开、发布后百人计算和旧版本隔离");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
