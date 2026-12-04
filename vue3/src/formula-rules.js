import {letter} from "./ui.js";
const ref = /\{(@?)([\w-]+)\}/g;
const quoted = name => "'" + name.replaceAll("'","''") + "'!";
export function excelFormula(expr,definition,row,rows) {
  const sheetFor=id=>definition.sheets.find(s=>s.cols.some(c=>c.id===id));
  const address=(sheet,id)=>"$"+letter(sheet.cols.findIndex(c=>c.id===id));
  return expr.replace(/\{#([\w-]+)\}(?::\{#([\w-]+)\})?/g,(_,left,right=left)=>{
    const sheet=sheetFor(left);
    if(!sheet || sheet!==sheetFor(right))throw Error("整列引用的字段已删除或不在同一张表");
    return quoted(sheet.name)+address(sheet,left)+":"+address(sheet,right);
  }).replace(ref, (_,range,id) => {
    for (const sheet of definition.sheets) {
      const index=sheet.cols.findIndex(c=>c.id===id);
      if (index<0) continue;
      const col=letter(index);
      return quoted(sheet.name)+(range ? "$"+col+"$2:$"+col+"$"+(sheet.source==="param"?2:rows+1)
        : col+(sheet.source==="param"?"$2":row));
    }
    return "#REF!";
  });
}

// Translate Excel addresses into stable field IDs. Each employee uses the same
// payroll rule, while parameter references always resolve to the single parameter row.
export function columnRule(formula,owner,definition,row,rows,tables=[]) {
  const token=/"(?:[^"]|"")*"|(?:([\w.\u3400-\u9fff]+)?\[\[#This Row\],\[([^\]]+)\]\]|([\w.\u3400-\u9fff]+)?\[@(?:\[([^\]]+)\]|([^\]]+))\])|(?:(?:'((?:[^']|'')+)'|([\w\u3400-\u9fff]+))!)?\$?([A-Z]{1,3})(?:(\$?)(\d+)(?::\$?([A-Z]{1,3})(\$?)(\d+))?|:\$?([A-Z]{1,3}))(?![\w(])/gi;
  const index=letters=>[...letters.toUpperCase()].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;
  if (/^=/.test(formula)) formula=formula.slice(1);
  formula=formula.replace(/"(?:[^"]|"")*"|_xlfn\.XLOOKUP(?=\s*\()/gi,m=>m[0]==='"'?m:"XLOOKUP");
  const expr=formula.replace(token,(match,tableName,field,shortTable,bracketField,shortField,quotedName,plain,left,lock,start,right,endLock,end,wholeRight,at)=>{
    if (match[0]==='"') return match;
    if(field || bracketField || shortField){
      const name=tableName || shortTable;
      const table=tables.find(t=>name?t.name.toLowerCase()===name.toLowerCase():t.sheet===owner.name);
      const sheet=definition.sheets.find(s=>s.name===table?.sheet);
      const offset=table?.columns.indexOf(field || bracketField || shortField);
      const c=offset>=0 && sheet?.cols[table.start+offset];
      if(!c)throw Error("找不到表格字段 "+match);
      return "{"+c.id+"}";
    }
    const sheet=definition.sheets.find(s=>s.name.toLowerCase()===(quotedName?.replaceAll("''","'")||plain||owner.name).toLowerCase());
    const c=sheet?.cols[index(left)];
    if (!c) throw Error("找不到引用 "+match);
    if (wholeRight) {
      const last=sheet.cols[index(wholeRight)];
      if (!last || index(wholeRight)<index(left)) throw Error("整列区间无效 "+match);
      return "{#"+c.id+"}"+(c===last?"":":{#"+last.id+"}");
    }
    if (right && left.toUpperCase()===right.toUpperCase() && +start===2 && +end===rows+1 && lock && endLock)
      return "{@"+c.id+"}";
    if (+start!==(sheet.source==="param"?2:row) || lock && sheet.source!=="param")
      throw Error("人员字段须引用本行；固定参数请引用参数表第 2 行："+match);
    if (!right) return "{"+c.id+"}";
    if (+end!==+start || index(right)<index(left) || !sheet.cols[index(right)] ||
        !/(?:SUM|AVERAGE|COUNT|MIN|MAX)\(\s*$/i.test(formula.slice(0,at)) || !/^\s*[,)]/.test(formula.slice(at+match.length)))
      throw Error("该区间须用作同行汇总函数的参数："+match);
    return sheet.cols.slice(index(left),index(right)+1).map(c=>"{"+c.id+"}").join(",");
  }).replace(/"(?:[^"]|"")*"|[a-z]+(?=\s*\()/gi,t=>t[0]==='"'?t:t.toUpperCase());

  const supported=/^(?:"(?:[^"{}]|"")*"|\{[@#]?[\w-]+\}(?::\{#[\w-]+\})?|ROUNDUP|ROUNDDOWN|ROUND|SUM|AVERAGE|COUNT|MIN|MAX|IFERROR|IF|AND|OR|NOT|ABS|INT|MOD|VLOOKUP|XLOOKUP|INDEX|MATCH|YEAR|TODAY|TRUE|FALSE|[0-9+*/(),.=%<>\s-])+$/;
  if(!supported.test(expr))throw Error("包含未支持的函数或引用："+formula);
  return expr;
}
