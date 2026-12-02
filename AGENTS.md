# AGENTS.md — 拾图 PicPick 协作约定

本文件写给参与本项目的 AI 编程助手与开发者。动手前请先读 `PRD.md`（做什么）和 `TECH_DESIGN.md`（怎么做）。

## 项目是什么

拾图 PicPick 是一个 Chrome 插件（Manifest V3）：在淘宝 / 天猫、京东、拼多多商品详情页右下角注入「获取图片」按钮，提取页面中的商品图片（含懒加载、`srcset`、背景图），过滤图标与占位图、去重、把缩略图地址还原为原图，在结果页集中预览、筛选、勾选，最后统一转成 PNG 批量下载或打包 ZIP。`docs/` 是产品官网，通过 GitHub Pages 发布。

## 怎么运行

```bash
npm install                 # 安装开发依赖（registry 已在 .npmrc 指向 npmmirror）
npm run icons               # 重新生成插件图标与官网 favicon（已提交，可不运行）
npm run build               # 把 extension/ 打包到 docs/download/picpick-extension.zip
npm test                    # 单元测试（Vitest + jsdom）
npm run test:e2e            # 端到端测试与官网截图（需要本机安装 Google Chrome）
```

- 环境：Node 22.22+ 或 24.15+（jsdom、Vitest 的要求）；端到端测试默认使用 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`，其他路径用环境变量 `CHROME_PATH` 指定，未安装 Chrome 时自动跳过。
- 加载插件：Chrome 打开 `chrome://extensions` → 打开“开发者模式” → “加载已解压的扩展程序” → 选择 `extension/` 目录。
- 修改插件代码后在扩展管理页点“重新加载”，并刷新商品页。
- 官网：直接双击 `docs/index.html`，或在 `docs/` 下起任意静态服务器。

## 技术栈与目录约定

- 插件：原生 JavaScript，**不使用构建工具、不引入第三方库**。所有脚本都是 classic script，通过 IIFE 把模块挂到 `globalThis.PicPick` 命名空间（如 `PicPick.urlUtils`、`PicPick.zip`），因为 MV3 内容脚本不支持 ES Module。
- `extension/shared/`：与运行环境无关的纯逻辑，内容脚本、结果页、service worker（`importScripts`）、offscreen 文档共用；**不得直接访问 DOM 或 chrome API**（`settings.js` 除外）。
- `extension/content/`：只在商品页运行的内容脚本，注入顺序以 `shared/constants.js` 中的 `CONTENT_SCRIPT_FILES` 和 `manifest.json` 为准，两处必须保持一致。
- `extension/background/`：service worker 与下载调度；`extension/offscreen/`：图片转 PNG、ZIP 组装与 Blob URL；`extension/gallery/`：结果页。
- `docs/`：官网，纯 HTML + CSS + 原生 JS，**所有资源使用相对路径**，不使用 ES Module（保证 `file://` 双击可用），不引用任何 CDN、外部字体或外部图片。
- `scripts/`：Node 脚本（ESM，`.mjs`）；`tests/`：`fixtures/` 夹具、`helpers/` 测试工具（加载插件脚本、独立 ZIP 解析器）、`unit/` 单元测试、`e2e/` 端到端测试（`e2e/helpers/` 负责启动浏览器、请求路由与测试图片）。

## 代码风格

- 标识符用英文，界面文案与文档用简体中文；关键逻辑写中文注释，说明“为什么”而不是复述代码。
- 2 空格缩进、单引号、语句末尾加分号；优先 `const`，函数保持短小、单一职责。
- 纯函数优先：能放进 `shared/` 或 `gallery-model.js` 的逻辑不要写进 DOM 代码里，方便单测。
- 新增平台素材 / 商品图目录 / 脚本数据规则时，改 `shared/url-utils.js` 里的 `SITE_ASSET_RULES`、`PRODUCT_PATH_RULES`、`SCRIPT_IMAGE_RULES` 规则表，并在夹具与单元测试里加入对应样例。
- 新增消息类型先在 `shared/constants.js` 的 `MSG` 中声明，再在 `TECH_DESIGN.md` 的消息协议表中补充。
- CSS 使用变量（颜色、间距、圆角、阴影），配色遵守品牌：青绿 `#0F766E` 系为主色、珊瑚橙 `#F97316` 系为强调色、米白背景，禁止蓝紫渐变。
- 不留 TODO、占位功能或调试输出（`console.log`）；错误要给用户可读的中文原因。

## 测试要求

- 修改 `shared/`、`content/extractor.js`、`gallery/gallery-model.js` 时必须补充或更新 `tests/unit/` 中的用例，`npm test` 全部通过才能提交。
- 新增平台规则或缩略图还原规则时，同时在 `tests/fixtures/` 夹具里加入对应样例。
- 涉及注入、结果页、下载流程的改动需运行 `npm run test:e2e`；浏览器测试一律 headless，测试结束必须关闭浏览器、清理临时目录，不留后台进程。
- 官网改动后运行端到端测试中的官网检查，确认 1440 / 768 / 375 / 320 宽度无横向滚动，截图输出到 `tests/screenshots/`（不提交）。

## 注意事项

- 权限保持最小：`activeTab`、`scripting`、`downloads`、`storage`、`offscreen` 与 PRD 中列出的 host 权限，新增权限需在 `TECH_DESIGN.md` 说明用途。
- 隐私承诺：不上传任何图片或浏览数据，不接入统计，不加载远程代码。
- service worker 随时可能被回收，不要依赖全局变量保存跨事件的状态；需要持久化的数据放进 `chrome.storage`。
- 下载使用 Blob URL（由 offscreen 文档创建），不要用 data URL（超过 2MB 会失败）。
- Chrome 137+ 品牌版不支持 `--load-extension`，端到端测试使用 `browser.installExtension()`。
- 修改 `extension/` 后运行 `npm run build` 更新官网下载包，并一起提交。
- Git：提交信息用中文，末尾空一行加 `Co-Authored-By` 署名；只在本仓库配置身份，不添加远程、不推送。
