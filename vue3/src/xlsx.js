/* Read workbook structures locally. Only explicitly mapped task inputs leave the browser. */
window.readExcel = async function (file, records = false) {
  const limit = records ? 20 : 8;
  if (file.size > limit * 1024 * 1024) throw Error("文件超过 " + limit + " MB");
  const filename = file.name || "";
  if (/\.csv$/i.test(filename)) return readCsv(file, records);
  if (filename && !/\.xlsx$/i.test(filename)) throw Error("请选择 XLSX 或 CSV 文件");
  const zip = await JSZip.loadAsync(file);
  const parts = Object.keys(zip.files);
  if (parts.some((p) => /externalLinks\/|vbaProject\.bin/i.test(p)))
    throw Error("工作簿含外部链接或宏，请移除后重新导入");
  if (
    parts.reduce((n, p) => n + (zip.files[p]._data?.uncompressedSize || 0), 0) >
    32 * 1024 * 1024
  )
    throw Error("解压内容超过 32 MB");
  const nodes = (el, name) => Array.from(el.getElementsByTagNameNS("*", name));
  async function xml(path) {
    if (!zip.file(path)) throw Error("无法定位工作簿部件 " + path);
    const doc = new DOMParser().parseFromString(
      await zip.file(path).async("text"),
      "application/xml",
    );
    if (nodes(doc, "parsererror").length) throw Error("无法解析 " + path);
    return doc;
  }
  const wb = await xml("xl/workbook.xml"),
    rels = await xml("xl/_rels/workbook.xml.rels");
  const shared = zip.file("xl/sharedStrings.xml")
    ? nodes(await xml("xl/sharedStrings.xml"), "si").map((s) =>
        nodes(s, "t")
          .map((t) => t.textContent)
          .join(""),
      )
    : [];
  const sheets = nodes(wb, "sheet");
  if (sheets.length > 13) throw Error("工作表数量超过上限");
  const result = [];
  for (const s of sheets) {
    const name = s.getAttribute("name"),
      issues = [],
      warnings = [];
    if (name.toLowerCase() === "evaluation version") {
      result.push({ name, issues: ["声明页，已排除"], headers: [], rows: [] });
      continue;
    }
    const rel = nodes(rels, "Relationship").find(
      (r) =>
        r.getAttribute("Id") ===
        s.getAttributeNS(
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          "id",
        ),
    );
    if (!rel) throw Error(name + " 工作表关系缺失");
    const path = new URL(
      rel.getAttribute("Target"),
      "https://workbook.invalid/xl/workbook.xml",
    ).pathname.slice(1);
    const doc = await xml(path);
    const tables = [];
    const parts = records ? [] : nodes(doc, "tablePart");
    if (parts.length) {
      const sheetRels = await xml(path.replace(/([^/]+)$/, "_rels/$1.rels"));
      for (const part of parts) {
        const id = part.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","id");
        const rel = nodes(sheetRels,"Relationship").find(r=>r.getAttribute("Id")===id);
        if (!rel || rel.getAttribute("TargetMode")==="External") throw Error(name+" 的表格关系无效");
        const target = new URL(rel.getAttribute("Target"),"https://workbook.invalid/"+path).pathname.slice(1);
        const table = (await xml(target)).documentElement;
        const cell = /^([A-Z]+)1:/.exec(table.getAttribute("ref"));
        if (cell) tables.push({name:table.getAttribute("displayName") || table.getAttribute("name"),sheet:name,
          start:[...cell[1]].reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0)-1,
          columns:nodes(table,"tableColumn").map(c=>c.getAttribute("name"))});
      }
    }

    if (s.getAttribute("state") && s.getAttribute("state") !== "visible")
      issues.push("隐藏工作表，请取消隐藏后再导入");
    const merged = nodes(doc, "mergeCell").find((c) =>
      /^[A-Z]+1:/.test(c.getAttribute("ref")),
    );
    if (merged) issues.push("合并表头 " + merged.getAttribute("ref"));
    const headers = [],
      rows = [],
      firstFormulas = {}, formulaTypes = {},
      formulas = new Map(),
      allRows = nodes(doc, "row");
    if (allRows.length > (records ? 501 : 10001))
      issues.push("数据行超过 " + (records ? 500 : 10000) + " 行");
    for (const row of allRows) {
      const r = Number(row.getAttribute("r")),
        values = [];
      for (const c of nodes(row, "c")) {
        const addr = c.getAttribute("r"),
          match = /^([A-Z]+)\d+$/.exec(addr);
        if (!match) continue;
        const index =
          [...match[1]].reduce((n, ch) => 26 * n + ch.charCodeAt(0) - 64, 0) -
          1;
        const f = nodes(c, "f")[0],
          v = nodes(c, "v")[0]?.textContent;
        if (index > 99) {
          if (v != null || f) issues.push("超出 100 列 " + addr);
          continue;
        }
        if (f) {
          if (!formulas.has(index)) formulas.set(index, addr);
          if (r === 2) {
            firstFormulas[index] = f.textContent;
            if (v != null) formulaTypes[index] = ["str","s","inlineStr"].includes(c.getAttribute("t")) ? "text" : "number";
          }
          values[index] = { formula: true };
        }
        if (!records && r > 51) continue;
        let val = v ?? null;
        switch (c.getAttribute("t")) {
          case "s":
            val = shared[Number(v)] ?? "";
            break;
          case "inlineStr":
            val = nodes(c, "t")
              .map((t) => t.textContent)
              .join("");
            break;
          case "e":
            val = { error: true };
            break;
          case "str":
            break;
          default:
            if (v != null && v.trim() !== "" && Number.isFinite(Number(v)))
              val = Number(v);
        }
        if (r === 1 && val != null) headers[index] = String(val).trim();
        else if (!f) values[index] = val;
      }
      if ((records || r <= 51) && r > 1 && values.some((v) => v != null && v !== ""))
        rows.push({ row: r, values });
    }
    if (!headers.length) issues.push("第 1 行没有可定位表头");
    const used = new Set();
    for (let i = 0; i < headers.length; i++) {
      if (!headers[i]) issues.push("第 " + (i + 1) + " 列表头为空");
      else if (used.has(headers[i])) issues.push("重复表头 " + headers[i]);
      used.add(headers[i]);
    }
    if (formulas.size && !records)
      warnings.push(
        "检测到 " +
          formulas.size +
          " 个公式列（如 " +
          [...formulas.values()].slice(0, 4).join("、") +
          "）。保留模式将首行公式转换为列规则。",
      );
    result.push({
      name,
      headers,
      rows,
      issues: [...new Set(issues)],
      warnings,
      firstFormulas, formulaTypes, tables, recordCount: allRows.filter(row => +row.getAttribute("r") > 1).length,
      formulas: [...formulas.keys()],
    });
  }
  return result;
};

function readCsvField(text) {
  const rows = [];
  let row = [], value = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted && char === '"' && text[i + 1] === '"') {
      value += '"';
      i++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && char === ',') {
      row.push(value); value = "";
    } else if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(value); rows.push(row); row = []; value = "";
    } else value += char;
  }
  if (quoted) throw Error("CSV 引号不成对");
  if (value || row.length) { row.push(value); rows.push(row); }
  while (rows.length && rows[rows.length - 1].every(cell => cell === "")) rows.pop();
  return rows;
}
function readCsv(file, records) {
  return file.text().then(text => {
    const rows = readCsvField(text.replace(/^\uFEFF/, ""));
    const headers = (rows.shift() || []).map(value => value.trim());
    const issues = [];
    if (!headers.length) issues.push("第 1 行没有可定位表头");
    const used = new Set();
    headers.forEach((name, index) => {
      if (!name) issues.push("第 " + (index + 1) + " 列表头为空");
      else if (used.has(name)) issues.push("重复表头 " + name);
      used.add(name);
    });
    if (records && rows.length > 500) issues.push("数据行超过 500 行");
    const sample = records ? rows.slice(0, 500) : rows.slice(0, 50);
    return [{
      name: file.name.replace(/\.csv$/i, "") || "CSV 数据",
      headers,
      rows: sample.map((values, index) => ({
        row: index + 2,
        values: values.map(value => value.trim() === "" ? null :
          /^-?\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : value.trim())
      })),
      recordCount: rows.length,
      issues: [...new Set(issues)],
      warnings: records ? [] : rows.length > 50 ? ["共 " + rows.length + " 行，模板列规则试算最多读取前 50 行。"] : [],
      formulas: []
    }];
  });
}
