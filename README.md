# 月度算薪系统 · SpreadJS 官网演示工程

本工程演示企业如何在浏览器中维护 Excel 风格的算薪模板，按月加载模拟人事、薪资和考勤数据，完成补录、计算、核对和结果导出。模板编辑使用 SpreadJS Designer 19.2.0，服务端使用 GcExcel Java 9.2.1 试算和正式核算。

## 快速启动

准备 JDK 17、Node.js 18 或更新版本、npm，以及可运行 `sh` 的终端。进入包含本 README 的目录，运行启动脚本。

```sh
./start.sh
```

打开 [月度算薪工作台](http://127.0.0.1:18139/)。脚本首次运行时按锁文件安装前端依赖，用 Vite 构建前端，再通过随工程提供的 Maven Wrapper 编译并启动 Java 服务。首次安装需能访问 npm registry 和 Maven Central，或使用已配置的依赖镜像。按 Ctrl+C 停止服务。

如需更换端口，可运行 `PORT=8080 ./start.sh`，然后访问 `http://127.0.0.1:8080/`。Windows 可在 WSL 下执行上述步骤，也可在 PowerShell 中从工程根目录分别构建前后端。

```powershell
cd vue3
npm ci
npm run build
cd ../backend
.\mvnw.cmd -q compile exec:java
```

## 工程目录

| 路径 | 内容 |
| --- | --- |
| `vue3/src/` | Vue 3 门户、模板 Designer、工作簿导入、算薪工作台、结果及台账页面 |
| `vue3/public/samples/` | 系统「样表下载」页面提供的 Excel 文件，使用模拟数据 |
| `vue3/public/vendor/` | JSZip 及第三方许可说明。Vite 构建时从 npm 安装包复制 SpreadJS 运行库 |
| `backend/src/main/java/` | Java HTTP 服务、权限与版本校验、数据加载、工作簿计算及导出 |
| `backend/src/main/resources/` | 公共预制模板的工作表、字段映射、参数和薪酬项绑定 |
| `examples/` | 可直接导入的餐饮门店模板框架，员工、薪资和考勤来源表均无人员明细 |
| `tests/` | 后端 API 回归和 Playwright 浏览器操作测试 |

## 体验餐饮门店考勤薪酬

1. 切换到「模板管理员」，进入「公共模板」，打开「餐饮门店考勤薪酬」。工资主表第 1 行为表头，第 2 行保留 32 个公式。员工、薪资和考勤来源表留空，参数表保留 13 项业务配置。
2. 在 Designer 中编辑公式、格式或补贴参数，保存草稿。通过「规则配置」试算，随后在「权限与发布」填写版本说明并发布。已有批次继续使用创建时选定的模板版本。
3. 要体验从文件建模，在「企业模板」新建并导入 [餐饮门店考勤薪酬模板框架](examples/餐饮门店考勤薪酬_模板框架.xlsx)，选择「保留试算数据与首行公式」。这份文件只携带结构、公式和参数。独立试算时系统可加载模拟输入。
4. 切换到「算薪经办人」，选择已发布模板建立十一月批次。餐饮门店模板支持 100 名模拟员工。经办人可双击可写单元格手填，从 Excel 粘贴多行，或通过「补录管理」预览文件差异并确认写入。
5. 执行「薪酬计算」，核对金额和异常，补录后可再次计算并对照 R1、R2。确认结果会登记本批次的回填版本。导出的 XLSX 包含逐人核对明细和批次摘要。

## 官网部署

Vite 生成的 `vue3/dist/` 会被 Maven 复制到 Java 类路径的 `web/`。发布时运行 Java 服务，由同一站点提供页面、静态资源、样表、`/runtime.js` 和 `/api/*`。模板保存和算薪 API 均由该 Java 进程处理。

当前代码使用以 `/` 开头的资源及 API 路径。可将演示放在专用 HTTPS 域名的根路径，由官网案例页链接到该域名。反向代理将该域名下的请求转发给 Java 服务。使用 HTTPS 可支持浏览器的剪贴板操作。若直接挂在官网子目录，需要同步调整 Vite 资源基路径、页面中的绝对路径和代理规则。

| 环境变量 | 作用 |
| --- | --- |
| `PORT` | Java 服务端口，默认 `18139` |
| `BIND_HOST` | 默认 `127.0.0.1`，适合同机反向代理。容器按网络配置设置监听地址 |
| `SPREADJS_LICENSE_KEY` | SpreadJS 浏览器运行库授权，需适用于实际发布域名 |
| `DESIGNER_LICENSE_KEY` | SpreadJS Designer 浏览器端授权 |
| `GCEXCEL_LICENSE_KEY` | GcExcel Java 服务端授权 |

通过部署平台向 Java 进程注入授权变量。前两项由服务通过 `/runtime.js` 提供给浏览器。GcExcel 授权只在服务端读取。未设置有效授权时，体验页面或导出工作簿可能显示评估提示。

每位访客通过 Cookie 获得独立的内存工作区。草稿、批次、结果和操作记录在空闲约一小时后清理，进程重启也会清空。单实例可以直接运行。使用多个副本时，同一访客的后续请求需要回到原实例。四种角色用于官网体验，数据源由服务生成，回填作用于演示批次。

## 开发与验证

需要前端热更新时，先启动 Java 服务，再在另一个终端运行 `cd vue3 && npm run dev`。Vite 开发服务将 `/api` 和 `/runtime.js` 代理到本机 Java 服务。若 Java 使用自定义端口，给 Vite 设置相同的 `PORT`。

启动服务后，从工程根目录运行 API 回归。脚本使用 Python 3 标准库，为每次运行创建独立测试访客。

```sh
DEMO_URL=http://127.0.0.1:18139 python3 tests/verify.py
```

要验证 Designer、编辑保存、重新打开及百人批次计算，可在临时目录安装 Playwright，并运行浏览器测试。

```sh
pw_dir=$(mktemp -d)
npm install --prefix "$pw_dir" playwright
"$pw_dir/node_modules/.bin/playwright" install chromium
PLAYWRIGHT_MODULE="$pw_dir/node_modules/playwright" \
  DEMO_URL=http://127.0.0.1:18139 node tests/browser-template-design.cjs
```

使用已有 Chrome 时，可通过 `CHROME_PATH` 指定可执行文件。门户导航和样表下载由 `tests/browser-portal.cjs` 验证，Excel 手填、粘贴及文件补录由 `tests/browser-grid-input.cjs` 验证。
