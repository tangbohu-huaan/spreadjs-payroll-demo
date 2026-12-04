import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { copyFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

// Keep the manufacturer's precompiled browser bundles intact and lazy-load the Designer.
function spreadAssets() {
  const files = {
    'spread-sheets': ['dist/gc.spread.sheets.all.min.js', 'styles/gc.spread.sheets.excel2013white.css'],
    'spread-sheets-io': ['dist/gc.spread.sheets.io.min.js'],
    'spread-sheets-resources-zh': ['dist/gc.spread.sheets.resources.zh.min.js'],
    'spread-sheets-formula-panel': ['dist/gc.spread.sheets.formulapanel.min.js'],
    'spread-sheets-charts': ['dist/gc.spread.sheets.charts.min.js'],
    'spread-sheets-shapes': ['dist/gc.spread.sheets.shapes.min.js'],
    'spread-sheets-print': ['dist/gc.spread.sheets.print.min.js'],
    'spread-sheets-pdf': ['dist/gc.spread.sheets.pdf.min.js'],
    'spread-sheets-barcode': ['dist/gc.spread.sheets.barcode.min.js'],
    'spread-sheets-datacharts-addon': ['dist/gc.spread.sheets.datacharts.min.js'],
    'spread-sheets-slicers': ['dist/gc.spread.sheets.slicers.min.js'],
    'spread-sheets-pivot-addon': ['dist/gc.spread.pivot.pivottables.min.js'],
    'spread-sheets-tablesheet': ['dist/gc.spread.sheets.tablesheet.min.js'],
    'spread-sheets-ganttsheet': ['dist/gc.spread.sheets.ganttsheet.min.js'],
    'spread-sheets-reportsheet-addon': ['dist/gc.spread.report.reportsheet.min.js'],
    'spread-sheets-designer': ['dist/gc.spread.sheets.designer.all.min.js', 'styles/gc.spread.sheets.designer.light.min.css'],
    'spread-sheets-designer-resources-cn': ['dist/gc.spread.sheets.designer.resource.cn.min.js']
  }
  return { name: 'spreadjs-browser-bundles', configResolved(config) {
    const vendor = resolve(config.publicDir, 'vendor')
    mkdirSync(vendor, {recursive:true})
    for (const [pkg, assets] of Object.entries(files)) {
      for (const asset of assets) copyFileSync(resolve(config.root, 'node_modules/@grapecity-software',pkg,asset),resolve(vendor,asset.split('/').pop()))
    }
  }}
}
const backend = 'http://127.0.0.1:' + (process.env.PORT || '18139')
export default defineConfig({plugins:[vue(), spreadAssets()], server:{proxy:{'/api':backend,'/runtime.js':backend}}})
