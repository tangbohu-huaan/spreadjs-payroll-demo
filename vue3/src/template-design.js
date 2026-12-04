import { $, actions, api, btn, esc, go, letter, store, view } from "./ui.js";
import { fitDesignerRibbon, loadEngine } from "./tasks.js";
import { applyTemplateLayout, captureStyle } from "./template-layout.js";

let session;
const uid = prefix => prefix + crypto.randomUUID();
import {columnRule, excelFormula} from "./formula-rules.js";
const blankColumn = (id,name) => ({id,name,type:"number",mode:"manual",field:"",expr:"",writable:false});
const parameterCount = sheet => sheet.parameterRows?.length ?? 1;
function tableReferences(definition) {
  return definition.sheets.filter(s=>s.tableName).map(s=>({
    name:s.tableName, sheet:s.name, start:0, columns:s.cols.map(c=>c.name)
  }));
}
function designerFormula(column,sheet,definition,row,count,tables) {
  if (row===2 && column.firstFormula) {
    // If columns or sheets have moved, use the stable field bindings to rebuild addresses.
    try {
      if(columnRule(column.firstFormula,sheet,definition,row,count,tables)===column.expr)
        return column.firstFormula.replace(/_xlfn\.XLOOKUP/gi,"XLOOKUP");
    } catch { /* The original address no longer resolves in this layout. */ }
  }
  return excelFormula(column.expr,definition,row,count);
}
function populate(state,definition) {
  const book=state.book, S=GC.Spread.Sheets;
  state.ids=new Map();
  book.suspendPaint();book.suspendEvent();book.suspendCalcService();
  try {
    book.setSheetCount(0);
    book.setSheetCount(definition.sheets.length);
    definition.sheets.forEach((sheet,i)=>{
      const grid=book.getSheet(i);
      grid.name(sheet.name);grid.tag(sheet.id);state.ids.set(grid,sheet.id);
      grid.setRowCount(sheet.source==="param"?parameterCount(sheet)+1:2);
      grid.options.showFormulas=sheet.source!=="param";
      grid.setColumnCount(sheet.cols.length);grid.frozenRowCount(1);
    });
    const tables=tableReferences(definition);
    definition.sheets.forEach((sheet,i)=>{
      if(!sheet.tableName)return;
      const grid=book.getSheet(i);
      const table=grid.tables.add(sheet.tableName,0,0,grid.getRowCount(),sheet.cols.length);
      sheet.cols.forEach((c,j)=>table.setColumnName(j,c.name));
    });
    definition.sheets.forEach((sheet,i)=>{
      const grid=book.getSheet(i);
      grid.setRowHeight(0,32);
      grid.getRange(0,0,1,sheet.cols.length).backColor("#74335f").foreColor("#ffffff").font("bold 13px sans-serif");
      sheet.cols.forEach((column,c)=>{
        grid.setTag(-1,c,column.id,S.SheetArea.viewport);
        grid.setValue(0,c,column.name);
        grid.setColumnWidth(c,Math.max(98,Math.min(270,22+column.name.length*15)));
        for (let r=1;r<grid.getRowCount();r++) {
          if (column.mode==="formula") grid.setFormula(r,c,designerFormula(column,sheet,definition,r+1,1,tables));
          else if(sheet.parameterRows)grid.setValue(r,c,sheet.parameterRows[r-1]?.[column.id] ?? null);
        }
      });
      applyTemplateLayout(grid,sheet,true);
    });
    book.setActiveSheet(definition.sheets.find(s=>s.id===definition.main).name);
  } finally { book.resumeCalcService(true);book.resumeEvent();book.resumePaint(); }
}

function readDefinition(state) {
  const {book,draft,ids}=state;
  const sheets=[],grids=[],oldColumns=new Map(draft.sheets.flatMap(s=>s.cols).map(c=>[c.id,c]));
  const sampleData={},seen=new Set(),sheetIds=new Set();
  for(let i=0;i<book.getSheetCount();i++){
    const grid=book.getSheet(i);
    const used=grid.getUsedRange(GC.Spread.Sheets.UsedRangeType.data);
    // A blank tab or a chart-only sheet belongs to the native workbook but
    // has no payroll columns. Do not mistake its empty grid for 200 fields.
    if(!used || (!grid.getValue(0,0) && used.rowCount<=1 && used.colCount<=1))continue;
    let id=ids.get(grid) || grid.tag();
    if(!draft.sheets.some(s=>s.id===id) && !ids.has(grid)){
      id=draft.sheets.find(s=>s.name===grid.name())?.id || uid("s");
    }
    if(sheetIds.has(id) || Array.from(ids).some(([owner,key])=>owner!==grid && key===id &&
        book.getSheetFromName(owner.name())===owner))id=uid("s");
    ids.set(grid,id);grid.tag(id);sheetIds.add(id);
    const old=draft.sheets.find(s=>s.id===id);
    const width=used.col+used.colCount;
    if(width>100) throw Error(grid.name()+" 最多支持 100 个算薪字段");
    const height=Math.max(2,used.row+used.rowCount);
    const sheet={id,name:grid.name(),source:old?.source||"",cols:[],rowHeights:[]};
    if(old?.tableName)sheet.tableName=grid.tables.find(0,0)?.name();
    if(old?.parameterRows) {
      if(height>101)throw Error(grid.name()+" 最多支持 100 行参数");
      sheet.parameterRows=Array.from({length:height-1},()=>({}));
    }
    if(sheet.source!=="param" && height>2)throw Error(grid.name()+" 的算薪规则请填写在第 2 行，试算数据请在试算工作簿中填写");
    for(let r=0;r<(sheet.source==="param"?parameterCount(sheet)+1:height);r++)sheet.rowHeights.push(grid.getRowHeight(r));
    const headers=new Set();
    for(let c=0;c<width;c++){
      const name=grid.getValue(0,c);
      if(typeof name!=="string" || !name.trim() || headers.has(name.trim()) || grid.getFormula(0,c))
        throw Error(grid.name()+"!"+letter(c)+"1 请填写不重复的文字表头");
      headers.add(name.trim());
      let key=grid.getTag(-1,c) || old?.cols.find(col=>col.name===name.trim())?.id;
      if(!key || seen.has(key))key=uid("c");
      if(grid.getTag(-1,c)!==key)grid.setTag(-1,c,key);
      seen.add(key);
      const column={...(oldColumns.get(key)||blankColumn(key,name)),name:name.trim()};
      const body=captureStyle(grid,1,c),cells={};
      const bodyJson=JSON.stringify(body);
      for(let r=2;r<sheet.rowHeights.length;r++){
        const style=captureStyle(grid,r,c);
        if(JSON.stringify(style)!==bodyJson) cells[r]=style;
      }
      column.layout={width:grid.getColumnWidth(c),header:captureStyle(grid,0,c),body,cells};
      sheet.cols.push(column);
    }
    sheets.push(sheet);grids.push(grid);
  }
  if(!sheets.some(s=>s.id===draft.main))throw Error("工资主表必须保留");
  for(const [id,values] of Object.entries(draft.sampleData ?? {}))
    if(seen.has(id))sampleData[id]=values;
  const updated={...draft,name:$("#designName").value.trim(),sheets,sampleData};
  const tables=tableReferences(updated);
  for(let i=0;i<sheets.length;i++){
    const sheet=sheets[i],grid=grids[i],n=sheet.source==="param"?parameterCount(sheet):1;
    for(const [c,column] of sheet.cols.entries()){
      const previous=oldColumns.get(column.id);
      const formula=grid.getFormula(1,c);
      if(formula){
        try {
          column.expr=columnRule(formula,sheet,updated,2,1,tables);
          if(column.firstFormula || sheet.tableName)column.firstFormula=formula;
          // A change to the first data row defines the whole column. Reject
          // other distinct rules instead of silently dropping a per-row edit.
          for(let r=2;r<=n;r++){
            const f=grid.getFormula(r,c);
            if(!f && grid.getValue(r,c)==null)continue;
            const expr=f && columnRule(f,sheet,updated,r+1,1,tables);
            if(expr!==column.expr && expr!==previous?.expr)
              throw Error("第 "+(r+1)+" 行与整列规则不同，请在第 2 行定义规则");
          }
        }catch(e){throw Error(sheet.name+"!"+letter(c)+"2 · "+e.message);}
        const v=grid.getValue(1,c);
        column.mode="formula";column.field="";column.writable=false;
        // Empty source cells can evaluate to zero even when a rule returns employee names.
        if(previous?.mode!=="formula" || previous.expr!==column.expr){
          const alias=/^\{([\w-]+)\}$/.exec(column.expr);
          const target=alias && sheets.flatMap(s=>s.cols).find(c=>c.id===alias[1]);
          if(target)column.type=target.type;
          else if(typeof v==="string" && !v.startsWith("#"))column.type="text";
          else if(typeof v==="number")column.type="number";
        }
      }else{
        const values=Array.from({length:n},(_,r)=>grid.getValue(r+1,c)??null);
        if(Array.from({length:n-1},(_,r)=>grid.getFormula(r+2,c)).some(Boolean) && previous?.mode!=="formula")
          throw Error(sheet.name+"!"+letter(c)+"2 请先在第 2 行设置整列公式");
        delete column.firstFormula;
        if(sheet.parameterRows){
          column.mode="manual";column.field="";column.expr="";
          values.forEach((v,r)=>sheet.parameterRows[r][column.id]=v);
        }else if(sheet.source==="param" && typeof values[0]==="number"){
          column.mode="formula";column.type="number";column.expr=String(values[0]);column.field="";column.writable=false;
        }else{
          if(sheet.source!=="param" && values.some(v=>v!=null))
            throw Error(sheet.name+"!"+letter(c)+"2 请填写公式；人员数据请在试算工作簿或算薪批次中录入");
          if(column.mode==="formula"){
            column.mode="manual";column.field="";column.writable=false;
          }
          column.expr="";
        }
      }
    }
  }
  for(const [item,key] of Object.entries(updated.bindings))if(key && !seen.has(key))
    throw Error("被删除的字段已绑定「"+(store.home.items[item]||item)+"」，请先在规则配置中调整绑定");
  return updated;
}

function markChanged(){
  if(!session)return;
  session.dirty=true;
  $("#designStatus").textContent="有未保存的修改";
}
function applyRules(state,definition) {
  // Keep the workbook objects, print settings and ribbon edits intact. Only
  // fill the payroll formulas that are defined for every employee.
  const book=state.book;
  book.suspendPaint();book.suspendEvent();
  try {
    const tables=tableReferences(definition);
    for(const sheet of definition.sheets){
      const grid=book.getSheetFromName(sheet.name);
      const count=sheet.source==="param"?parameterCount(sheet):1;
      if(grid.getRowCount()<count+1)grid.setRowCount(count+1);
      sheet.cols.forEach((c,i)=>{
        if(c.mode!=="formula")return;
        for(let r=1;r<=count;r++){
          const f=designerFormula(c,sheet,definition,r+1,1,tables);
          if(grid.getFormula(r,i)!==f)grid.setFormula(r,i,f);
        }
      });
    }
  } finally {book.resumeEvent();book.resumePaint();}
}
async function encodeWorkbook(book) {
  const file=await new Promise((resolve,reject)=>book.save(resolve,
    e=>reject(Error(e?.errorMessage || "Designer 工作簿保存失败"))));
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(",")[1]);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
}
async function saveDesign(){
  const state=session;if(!state)return;
  if(state.saving)return state.saving;
  state.book.getActiveSheet().endEdit();
  state.saving=(async()=>{
    const definition=readDefinition(state);
    applyRules(state,definition);
    const designerFile=await encodeWorkbook(state.book);
    state.draft=await api("save",{template:state.draft.id,rev:state.draft.rev,definition,workbook:true,designerFile});
    state.clean=JSON.stringify(state.book.toJSON());
    state.dirty=false;$("#designStatus").textContent="草稿已保存";
  })();
  try{await state.saving;}catch(e){
    $("#designStatus").textContent=e.message;throw e;
  }finally{state.saving=null;}
}
export async function leaveTemplateDesign(){
  const state=session;if(!state)return;
  state.book.getActiveSheet().endEdit();
  if(state.dirty || state.clean!==JSON.stringify(state.book.toJSON())){
    try {await saveDesign();}
    catch(e){history.replaceState(null,"","#design/"+state.draft.id);$("#role").value=store.home.role;throw e;}
  }
  session=null;window.removeEventListener("beforeunload",warn);
  state.releaseRibbonLayout();
  state.designer.destroy();
}
function warn(e){if(session?.dirty || session?.book.getActiveSheet().isEditing()){e.preventDefault();e.returnValue="";}}

async function restoreDesigner(state,sample){
  const {draft,book,ids}=state;
  const bytes=Uint8Array.from(atob(sample.designerFile),ch=>ch.charCodeAt(0));
  await new Promise((resolve,reject)=>book.open(new File([bytes],"template.sjs"),resolve,
    e=>reject(Error(e?.errorMessage || "Designer 工作簿打开失败"))));
  for(let i=0;i<book.getSheetCount();i++){
    const grid=book.getSheet(i);
    if(grid.tag())ids.set(grid,grid.tag());
  }
  // Restore the template structure even when the saved file predates the framework editor.
  // Reconcile their stable IDs without rebuilding the native sheets.
  const live=new Set(draft.sheets.map(s=>s.id));
  for(let i=book.getSheetCount()-1;i>=0;i--){
    const grid=book.getSheet(i);
    if(ids.has(grid) && !live.has(ids.get(grid).toString()))book.removeSheet(i);
  }
  for(const sheet of draft.sheets){
    let grid=Array.from(ids).find(([,id])=>id===sheet.id)?.[0];
    if(!grid){grid=new GC.Spread.Sheets.Worksheet(sheet.name);book.addSheet(book.getSheetCount(),grid);}
    grid.name(sheet.name);grid.tag(sheet.id);ids.set(grid,sheet.id);
    const count=sheet.source==="param"?parameterCount(sheet):1;
    grid.options.showFormulas=sheet.source!=="param";
    const keep=new Set(sheet.cols.map(c=>c.id));
    for(let c=grid.getColumnCount()-1;c>=0;c--){
      if(grid.getTag(-1,c) && !keep.has(grid.getTag(-1,c)))grid.deleteColumns(c,1);
    }
    // Older Designer files embedded the trial roster. Shrink the native table
    // before the grid so structured references still point to a valid table.
    const table=sheet.tableName && grid.tables.findByName(sheet.tableName);
    if(table && table.range().rowCount!==count+1){
      const range=table.range();
      grid.tables.resize(table,new GC.Spread.Sheets.Range(range.row,range.col,count+1,range.colCount));
    }
    grid.setRowCount(count+1);
    sheet.cols.forEach((c,index)=>{
      if(grid.getTag(-1,index)!==c.id){
        let old=index+1;
        while(old<grid.getColumnCount() && grid.getTag(-1,old)!==c.id)old++;
        grid.addColumns(index,1);
        if(old+1<grid.getColumnCount()){
          grid.moveTo(-1,old+1,-1,index,-1,1,GC.Spread.Sheets.CopyToOptions.all);
          grid.deleteColumns(old+1,1);
        }
      }
      grid.setTag(-1,index,c.id);grid.setValue(0,index,c.name);
      if(c.mode!=="formula")for(let r=1;r<=count;r++)grid.setValue(r,index,sheet.parameterRows?.[r-1]?.[c.id]??null);
    });
  }
  applyRules(state,draft);
  book.setActiveSheet(draft.sheets.find(s=>s.id===draft.main).name);
}
export async function openTemplateDesign(id){
  const draft=await api("structure",{template:id});
  const sample=await api("templateSamples",{template:id,rev:draft.rev,structureOnly:true});
  await loadEngine();
  view('<div class="studio-bar"><div class="studio-title"><h1>编辑模板工作簿</h1><p class="note">第 1 行为表头，第 2 行编辑公式。人员数据在试算或创建批次时加载。</p></div>' +
    '<label>模板名称 <input id="designName" maxlength="60" value="'+esc(draft.name)+'"></label>' +
    '<strong id="designStatus" role="status">草稿 V'+draft.version+'</strong><div class="actions">' +
    btn("规则配置","designRules") + (store.home.role==="admin"?btn("权限与发布","designManage"):"") +
    btn("保存草稿","designSave","primary") + '</div></div>' +
    '<section class="template-studio"><div id="templateDesigner"></div></section>');
  const S=GC.Spread.Sheets;
  const designer=new S.Designer.Designer($("#templateDesigner"));
  const book=designer.getWorkbook();
  book.getHost().id="designGrid";
  session={draft,book,designer,releaseRibbonLayout:fitDesignerRibbon(designer),ids:new Map(),dirty:false,saving:null};
  try{
    if(sample.designerFile)await restoreDesigner(session,sample);
    else populate(session,draft);
    designer.refresh();
  }catch(error){session.releaseRibbonLayout();designer.destroy();session=null;throw error;}
  for(const event of [S.Events.CellChanged,S.Events.RangeChanged,S.Events.ClipboardPasted,S.Events.ColumnWidthChanged,S.Events.RowHeightChanged,S.Events.SheetChanged,S.Events.RowChanged,S.Events.ColumnChanged,S.Events.SheetNameChanged,S.Events.ShapeChanged,S.Events.FloatingObjectChanged])
    if(event)book.bind(event,markChanged);
  designer.bind(S.Designer.Events.FileLoaded,markChanged);
  session.clean=JSON.stringify(book.toJSON());
  $("#designName").oninput=markChanged;
  window.addEventListener("beforeunload",warn);
}
Object.assign(actions,{
  designSave:saveDesign,
  designRules:async()=>{await saveDesign();go("edit",session.draft.id);},
  designManage:async()=>{await saveDesign();go("manage",session.draft.id);},
});
