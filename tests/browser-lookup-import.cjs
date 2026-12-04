// Exercise the qualified table reference and cross-sheet lookups with synthetic data.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try {
    const page = await browser.newPage();
    const action = async name => {
      await page.locator('[data-act="'+name+'"]').first().click();
      await page.locator("#busy").waitFor({state:"hidden"});
    };
    await page.goto(process.env.DEMO_URL || "http://127.0.0.1:18139");
    await page.locator(".hero").waitFor();
    await action("startMaking");
    const file = await page.evaluate(async () => {
      const zip = await JSZip.loadAsync(await (await fetch("/samples/formula-trial.xlsx")).arrayBuffer());
      const mainPath = "xl/worksheets/sheet1.xml", dataPath = "xl/worksheets/sheet2.xml";
      const schema = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
      const relationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
      const main = (await zip.file(mainPath).async("string"))
        .replace("'月考勤统计'!B2","_xlfn.XLOOKUP(PayrollInput[[#This Row],[工号]],'月考勤统计'!A:A,'月考勤统计'!B:B)")
        .replace("B2*C2",'SUM(B2:C2)+VLOOKUP(A2,月考勤统计!A:B,2,0)')
        .replace("</x:worksheet>",'<x:tableParts count="1"><x:tablePart xmlns:r="'+relationships+'" r:id="table"/></x:tableParts></x:worksheet>');
      // The matching employee is on row 3. A same-row substitution would give 40 rather than 8.
      const source = (await zip.file(dataPath).async("string"))
        .replace("E001","E002").replace("<x:v>8</x:v>","<x:v>40</x:v>")
        .replace("</x:sheetData>",'<x:row r="3"><x:c r="A3" t="str"><x:v>E001</x:v></x:c><x:c r="B3"><x:v>8</x:v></x:c></x:row></x:sheetData>');
      zip.file(mainPath,main);
      zip.file(dataPath,source);
      zip.file("xl/worksheets/_rels/sheet1.xml.rels",'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="table" Type="'+relationships+'/table" Target="../tables/table1.xml"/></Relationships>');
      const columns = ["工号","实际出勤时长","时薪","应发金额"].map((n,i)=>'<tableColumn id="'+(i+1)+'" name="'+n+'"/>').join("");
      zip.file("xl/tables/table1.xml",'<table xmlns="'+schema+'" id="1" name="PayrollInput" displayName="PayrollInput" ref="A1:D2"><tableColumns count="4">'+columns+'</tableColumns></table>');
      const types = await zip.file("[Content_Types].xml").async("string");
      zip.file("[Content_Types].xml",types.replace("</Types>",'<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>'));
      return zip.generateAsync({type:"base64"});
    });
    await page.locator("#tplfile").setInputFiles({name:"lookup.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:Buffer.from(file,"base64")});
    await page.locator("#importMode").selectOption("samples");
    await page.locator("#scrub").check();
    await action("createDraft");
    await action("editDraftBook");
    await page.locator("#designGrid").waitFor();
    const values = () => page.locator("#designGrid").evaluate(el=>{
      const book=GC.Spread.Sheets.findControl(el), grid=book.getActiveSheet();
      return [grid.getRowCount(),Boolean(grid.getFormula(1,3)),book.getSheet(1).getValue(1,0)];
    });
    assert.deepEqual(await values(),[2,true,null]);
    await action("designSave");
    assert.equal(await page.locator("#designStatus").innerText(),"草稿已保存");
    await page.reload();
    await page.locator("#busy").waitFor({state:"hidden"});
    await page.locator("#designGrid").waitFor();
    assert.deepEqual(await values(),[2,true,null]);
    await action("designRules");
    await action("next");
    await page.locator("#colSel").selectOption({label:"D · 应发金额"});
    await action("probe");
    await page.getByText(/样例结果 46/).waitFor();
    console.log("PASS · 结构化表格引用、乱序跨表查询、区间求和、Designer 保存重开和服务端试算");
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
