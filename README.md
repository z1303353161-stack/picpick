# 拾图 PicPick

> 在淘宝、天猫、京东、拼多多的商品详情页一键提取商品图片，还原高清原图，统一转成 PNG 批量下载或打包 ZIP。

拾图是一个 Chrome 插件（Manifest V3），配套一个纯静态官网（`docs/`，通过 GitHub Pages 发布）。所有处理都在本机浏览器内完成，不上传任何图片或浏览数据。

- 官网（GitHub Pages）：<https://z1303353161-stack.github.io/picpick/>
- 源码仓库：<https://github.com/z1303353161-stack/picpick>

## 功能

| 功能 | 说明 |
| --- | --- |
| 一键提取 | 只在商品详情页右下角出现「获取图片」悬浮按钮；有默认 / 扫描中 / 成功 / 失败四种状态，可最小化并记住偏好。也可以点击浏览器工具栏中的拾图图标触发 |
| 多来源扫描 | `<img>` 的 `src`、`srcset`（取最大）、`data-src`、`data-lazy-src`、`data-lazyload`、`data-original`、`data-ks-lazyload`、`data-lazy-img`、京东的 `back_src` 等懒加载属性；`<picture>`、CSS `background-image`、`og:image`、视频封面、同源 iframe；页面内联脚本 / JSON 数据中的商品图（京东移动版未登录时只渲染第一张主图，其余藏在数据里） |
| 智能过滤与去重 | 去掉图标、logo、占位图、loading 图、SVG、1×1 像素图；按平台规则过滤站点界面素材（京东的 `storage.360buyimg.com`、`jstatic.3.cn`、排行榜、店铺 logo、播放按钮等，淘宝的 `tfs` / `tps` 设计素材，拼多多的前端资源域名）；页面上宽高都不超过 64px 的通用素材按图标过滤（隐藏元素与缩略图列表不受影响）；相对路径补全为绝对地址；CDN 子域、分片目录归一后去重 |
| 缩略图还原 | 淘宝 / 天猫 alicdn 的 `_50x50.jpg`、`_q90.jpg`、`.jpg_.webp`；京东 360buyimg 的 `/n5/`、`s54x54_`、`mobilecms/s750x750_`、`!q70`、`.avif`；拼多多的 `imageView2` / `imageMogr2` 参数；同一 jfs 路径的不同尺寸版本（`/n1/`、`/n4/`、`mobilecms/s750x750_`、`s1265x1265_`）合并为一张原图 |
| 自动滚动 | 可选：先滚动到页面底部触发懒加载，恢复原滚动位置后二次扫描（滚动中再点一次按钮可提前停止） |
| 结果页 | 新标签页打开；商品标题与来源链接；响应式网格显示缩略图、真实尺寸、格式、复选框；默认全选；全选 / 反选 / 清空 / 已选数量；按格式与最小尺寸（默认 100×100，可调）筛选、按尺寸排序；灯箱大图预览（←/→ 切换、空格勾选、Esc 关闭）；复制单张 / 全部链接；空状态提示 |
| 统一 PNG | 在 offscreen 文档中 `fetch` → `createImageBitmap` → `OffscreenCanvas` 转 PNG，规避跨域画布污染；原本就是 PNG 的直接保存 |
| 批量下载 | `商品图_001.png` 起连续编号（超过 999 张自动加位），可放进以商品标题命名的文件夹；`chrome.downloads` 保存到默认下载目录 |
| ZIP 打包 | 多张时可打包为一个 ZIP（自研 store 模式写入器，支持中文文件名，不依赖第三方库） |
| 进度与重试 | 进度条、完成汇总、失败清单（文件名 + 原因）、一键重试失败项、打开下载文件夹、取消 |

## 安装与使用

### 方式一：从官网下载（推荐给普通用户）

1. 打开官网，点击「下载插件」，得到 `picpick-extension.zip`，解压到一个不会被误删的文件夹。
2. Chrome 地址栏输入 `chrome://extensions`，打开右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择解压出的 `picpick-extension` 文件夹（里面有 `manifest.json`）。
4. 打开任意商品详情页，点击右下角「获取图片」。

### 方式二：从源码加载（开发者）

`chrome://extensions` → 开发者模式 → 加载已解压的扩展程序 → 选择本仓库的 `extension/` 目录。修改代码后在扩展管理页点击“重新加载”，并刷新商品页。

### 支持的页面

| 平台 | 详情页地址 |
| --- | --- |
| 淘宝 | `item.taobao.com/item.htm?...` |
| 天猫 | `detail.tmall.com/item.htm?...`、`chaoshi.detail.tmall.com/item.htm?...` |
| 京东 | `item.jd.com/<数字>.html`、`item.m.jd.com/product/<数字>.html` |
| 拼多多 | `mobile.yangkeduo.com/goods*.html`、`mobile.pinduoduo.com/goods*.html`、商家后台 `mms.pinduoduo.com/goods/...` |

其他页面不会显示按钮；在非详情页点击工具栏图标，图标上会出现橙色「!」角标提示。

## 开发命令

```bash
npm install          # 安装开发依赖（.npmrc 已指向 npmmirror 镜像）
npm run icons        # 重新生成插件图标与官网 favicon / Logo（结果已提交）
npm run build        # 打包 extension/ → docs/download/picpick-extension.zip，并回写官网上的版本与大小
npm test             # 单元测试（Vitest + jsdom）
npm run test:e2e     # 端到端测试 + 官网截图检查（需要本机安装 Google Chrome，全程 headless）
npm run test:all     # 以上两者
```

- 运行环境：开发与测试需要 Node 22.22+ 或 24.15+（与 jsdom、Vitest 的要求一致，开发时使用 Node 24.15）；插件本身需要 Chrome 116+。
- 端到端测试默认使用 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`，其他系统可用环境变量 `CHROME_PATH` 指定；未安装 Chrome 时端到端用例会自动跳过。

### 构建官网下载包

官网的「下载插件」按钮直接链接到 `docs/download/picpick-extension.zip`。这个文件由 `scripts/build-zip.mjs` 生成：

- 复用插件自己的 ZIP 写入器（`extension/shared/zip.js`），在 Node 中额外传入 `zlib.deflateRawSync` 压缩；
- 压缩包内顶层目录为 `picpick-extension/`，解压后直接选择该目录加载；
- 使用固定时间戳，内容不变时重复构建结果完全一致；
- 同时把版本号与压缩包大小写回 `docs/index.html` 的下载区域。

**每次修改 `extension/` 后都要运行 `npm run build` 并一起提交**。单元测试会逐字节比对压缩包与 `extension/`，忘记构建时会提示“已过期，请运行 npm run build”。

### 发布官网到 GitHub Pages

`docs/` 是纯静态站点（无框架、无 CDN、全部相对路径，已放置 `.nojekyll`）：推送到 GitHub 后，在仓库 **Settings → Pages** 中选择 **Deploy from a branch**，分支选 `main`、目录选 `/docs` 即可。站点在 `https://<用户名>.github.io/<仓库名>/` 子路径下可正常工作，本地也可以直接双击 `docs/index.html` 打开。

## 测试

| 类型 | 位置 | 内容 |
| --- | --- | --- |
| 夹具 | `tests/fixtures/` | 模拟京东、淘宝、拼多多详情页 DOM（懒加载属性、srcset、背景图、小图标、重复图、缩略图地址），以及空页面、滚动才加载详情图的页面、非详情页 |
| 单元测试 | `tests/unit/` | 提取、过滤、去重、缩略图还原、平台识别、标题清洗、文件名生成、CRC32 与 ZIP 写入（独立解析器与 Python `zipfile` 交叉校验）、结果页筛选排序选择、下载任务校验、manifest 与官网下载包一致性 |
| 端到端 | `tests/e2e/extension.e2e.test.mjs` | `puppeteer-core` + 系统 Chrome（`pipe: true`、`enableExtensions: true`、`browser.installExtension()`）；浏览器级 CDP `Fetch` 拦截把 `https://item.jd.com/100000000001.html` 等地址映射到夹具、图片地址映射到 Canvas 生成的测试图片；在临时下载目录中检查 PNG 与 ZIP |
| 官网检查 | `tests/e2e/site.e2e.test.mjs` | 1440 / 768 / 375 / 320 宽度无横向滚动并截图到 `tests/screenshots/`（已忽略），模拟 GitHub Pages 子路径部署检查 404 与相对路径、导航高亮、减少动效 |

## 项目结构

```
extension/        插件源码（manifest.json、background/、content/、gallery/、offscreen/、shared/、icons/）
docs/             官网（index.html、assets/、download/picpick-extension.zip）
scripts/          图标生成、打包脚本与极简 PNG 编码库
tests/            夹具、单元测试、端到端测试
PRD.md            产品需求文档
TECH_DESIGN.md    技术设计文档（选型、结构、数据模型、消息协议、难点与对策）
AGENTS.md         AI 协作约定（运行方式、目录约定、代码风格、测试要求）
DEMO.md           演示视频录制脚本
```

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `activeTab`、`scripting` | 点击工具栏图标时，为插件安装前就已打开的商品页补注入脚本 |
| `downloads` | 把 PNG / ZIP 保存到默认下载目录 |
| `storage` | 记住按钮最小化、自动滚动、最小尺寸、排序、下载选项；在会话中暂存提取结果 |
| `offscreen` | 在 offscreen 文档中转换图片格式、生成 Blob 下载地址 |
| host 权限 | `*.taobao.com`、`*.tmall.com`、`*.alicdn.com`、`*.jd.com`、`*.360buyimg.com`、`*.pinduoduo.com`、`*.yangkeduo.com`、`*.pddpic.com`：在详情页运行、读取图片 CDN |

## 隐私

拾图没有服务器：提取、转码、打包全部在本机浏览器中完成；不上传图片和网页内容，不收集个人信息，没有统计代码，不加载任何远程代码；设置只保存在本机浏览器中。

## 已知限制

- 电商页面结构和图片 CDN 规则会变化，提取规则基于目前常见的写法；个别页面若提取不全，可开启「自动滚动加载」或等页面加载完再试。淘宝 / 天猫部分详情页需要登录后才显示完整内容。京东 PC 详情页在无头浏览器 / 高频访问时可能跳转到风控页，这时请用手机浏览器的移动版页面（`item.m.jd.com/product/<数字>.html`）。
- “页面上宽高都不超过 64px 的通用素材按图标过滤”依赖页面真实布局：故意缩得很小展示的装饰图会被当作图标；反过来，商品图目录（京东 `n0`~`n12`、`mobilecms`、`sku` 等）里的图片即使显示得再小也会保留。
- 动图 GIF 转为 PNG 时只保留第一帧；超过浏览器画布上限的超大图片无法转换，会列入失败清单。
- 如果在 Chrome 设置中开启了「下载前询问每个文件的保存位置」，批量下载时每张图都会弹出保存对话框，建议关闭该设置或使用「打包为 ZIP」。
- 跨域 iframe 内的图片受浏览器安全限制无法读取。
- 提取结果只保存在当前浏览器会话中，重启浏览器后旧的结果页会提示“已失效”，需要重新提取。
- 结果页的尺寸来自图片实际加载；因防盗链等原因无法预览的图片会自动取消勾选，可手动勾选后尝试下载。
- 自动化测试使用本地夹具模拟三大平台页面，不访问真实线上页面（避免依赖外网和登录态）；真实页面请按 `DEMO.md` 手动验证。
- ZIP 不支持 ZIP64：单个压缩包需小于 4GB、少于 65535 个文件。
- 本期不提取商品视频，也不支持自定义命名模板和其他输出格式（见 `PRD.md` 后续迭代）。

## 声明

拾图只保存页面上公开展示的图片，图片版权归商家或原作者所有，商用前请取得授权。本项目为「AI 编程实训」课程作业。
