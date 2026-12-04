// Template layouts use column IDs so renaming or reordering a field preserves its formatting.
const styleFields = ["font","backColor","foreColor","formatter","hAlign","vAlign","wordWrap"];
export function captureStyle(grid,row,col) {
  const style = grid.getStyle(row,col);
  return Object.fromEntries(styleFields.filter(k=>style?.[k] != null).map(k=>[k,style[k]]));
}
export function applyTemplateLayout(grid,sheet,sample) {
  sheet.cols.forEach((column,c)=>{
    const layout=column.layout;
    if (!layout) return;
    grid.setColumnWidth(c,layout.width);
    for (const [key,value] of Object.entries(layout.header || {}))
      if (styleFields.includes(key)) grid.getCell(0,c)[key](value);
    if (grid.getRowCount()>1) {
      for (const [key,value] of Object.entries(layout.body || {}))
        if (styleFields.includes(key)) grid.getRange(1,c,grid.getRowCount()-1,1)[key](value);
      if (sample) for (const [r,overrides] of Object.entries(layout.cells || {})) {
        if (+r>=grid.getRowCount()) continue;
        // Individual sample styles may deliberately differ from the first data row.
        const style = new GC.Spread.Sheets.Style();
        for (const [key,value] of Object.entries(overrides))
          if (styleFields.includes(key)) style[key]=value;
        grid.setStyle(+r,c,style);
      }
    }
  });
  (sheet.rowHeights || []).forEach((height,r)=>{
    if (r < grid.getRowCount() && (sample || r === 0)) grid.setRowHeight(r,height);
  });
  if (!sample && sheet.rowHeights?.[1]) for (let r=1;r<grid.getRowCount();r++) grid.setRowHeight(r,sheet.rowHeights[1]);
}
