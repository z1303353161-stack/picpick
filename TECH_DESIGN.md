# 拾图 PicPick 技术设计文档

## 1. 技术选型及理由

| 领域 | 选型 | 理由 |
| --- | --- | --- |
| 插件规范 | Chrome Manifest V3 | Chrome 已停止支持 MV2；MV3 的 service worker、offscreen 文档、`chrome.storage.session` 正好覆盖本项目需求 |
| 插件代码 | 原生 JavaScript（classic script）+ 命名空间 `globalThis.PicPick` | 无构建步骤，`extension/` 目录可直接“加载已解压的扩展程序”；MV3 的内容脚本不支持 ES Module，统一用 classic script 让内容脚本、结果页、service worker（`importScripts`）、offscreen 文档共享同一份工具代码 |
| 悬浮按钮 | Shadow DOM + `adoptedStyleSheets` | 样式与电商页面完全隔离，页面 CSS 不会污染按钮，按钮 CSS 也不会影响页面 |
| 跨页面传数据 | `chrome.storage.session` | 提取结果只在会话内有效，不落盘；结果页通过 URL 中的 `id` 读取，刷新结果页也不丢 |
| 偏好设置 | `chrome.storage.local` | 最小化、自动滚动、最小尺寸、下载选项需要长期记住 |
| 图片转 PNG | offscreen 文档内 `fetch` + `createImageBitmap` + `OffscreenCanvas.convertToBlob` | 扩展源对 `host_permissions` 内的域名请求不受 CORS 限制；用 Blob 解码而不是 `<img>` 绘制，画布不会被跨域污染；offscreen 文档可以 `URL.createObjectURL`，service worker 不行 |
| 下载 | `chrome.downloads.download` | 支持指定相对路径（子文件夹）、冲突自动重命名、不弹窗；可监听完成状态 |
| ZIP | 自研 store 模式写入器 | 需求要求不引入外部库；PNG 本身已压缩，store 模式几乎不损失体积且实现简单可靠；设置 UTF-8 标志位支持中文文件名 |
| 单元测试 | Vitest + jsdom | 速度快；jsdom 可以按真实 URL 加载夹具 HTML，相对路径解析和 `getComputedStyle` 行为接近浏览器 |
| 端到端测试 | puppeteer-core + 系统 Chrome（headless） | 不下载浏览器；Chrome 137+ 品牌版不再支持 `--load-extension`，改用 `pipe: true` + `enableExtensions: true` + `browser.installExtension()`；用 CDP `Fetch` 拦截把真实电商地址映射到本地夹具 |
| 官网 | 纯 HTML + CSS + 原生 JS | 无框架、无 CDN，双击即可打开，GitHub Pages 子路径下全部相对路径可用 |
| 图标 | Node 脚本 + 自写 PNG 编码 + 超采样抗锯齿 | 不依赖图形库，生成 16/32/48/128 四种尺寸，造型与官网 Logo 一致 |

## 2. 项目结构

```
day3-picpick/
├── extension/                    # 插件源码（可直接加载）
│   ├── manifest.json
│   ├── icons/                    # icon16/32/48/128.png（脚本生成）
│   ├── shared/                   # 多处共用的纯逻辑
│   │   ├── constants.js          # 消息类型、默认设置、内容脚本文件清单
│   │   ├── url-utils.js          # URL 补全、srcset 解析、缩略图还原、去重 key、格式推断、垃圾图识别
│   │   ├── platform.js           # 平台识别、详情页判断、标题清洗
│   │   ├── filename.js           # 文件名 / 文件夹名清洗与生成
│   │   ├── image-utils.js        # PNG 签名识别、PNG 尺寸读取、文件大小格式化
│   │   ├── zip.js                # CRC32 + ZIP（store）写入器
│   │   └── settings.js           # 设置读写（chrome.storage.local）
│   ├── content/                  # 内容脚本（按顺序注入）
│   │   ├── extractor.js          # DOM 扫描、过滤、去重
│   │   ├── auto-scroll.js        # 自动滚动触发懒加载
│   │   ├── widget.js             # 悬浮按钮（Shadow DOM）
│   │   └── main.js               # 入口：判断详情页、监听 URL 变化与消息
│   ├── background/
│   │   ├── service-worker.js     # 消息路由、打开结果页、工具栏图标、安装后补注入
│   │   └── download-manager.js   # 下载任务调度、offscreen 管理、进度回传
│   ├── offscreen/
│   │   ├── offscreen.html
│   │   └── offscreen.js          # 抓取并转 PNG、打包 ZIP、管理 Blob URL
│   └── gallery/
│       ├── gallery.html
│       ├── gallery.css
│       ├── gallery-model.js      # 结果页纯状态逻辑（筛选、排序、选择），可单测
│       ├── lightbox.js           # 灯箱
│       ├── download-panel.js     # 下载进度面板
│       └── gallery.js            # 结果页入口与渲染
├── docs/                         # 官网（GitHub Pages 发布目录）
│   ├── index.html
│   ├── assets/{css,js,img}/
│   └── download/picpick-extension.zip
├── scripts/
│   ├── generate-icons.mjs        # 生成插件图标与官网 favicon
│   ├── build-zip.mjs             # 打包 extension/ → docs/download/
│   └── lib/png.mjs               # 极简 PNG 编码 / 解析（脚本与测试共用）
├── tests/
│   ├── fixtures/                 # 模拟淘宝 / 京东 / 拼多多详情页的 HTML（含按真实页面精简的京东移动版）、空页面、滚动加载页、非详情页
│   ├── helpers/                  # 加载插件脚本（jsdom / 独立命名空间）、独立实现的 ZIP 解析器
│   ├── unit/                     # Vitest 单元测试
│   ├── e2e/                      # puppeteer 端到端测试、官网截图检查（helpers/ 为启动浏览器与路由表）
│   └── screenshots/              # 官网截图（已加入 .gitignore）
├── PRD.md / TECH_DESIGN.md / AGENTS.md / README.md / DEMO.md
├── vitest.config.mjs / vitest.e2e.config.mjs
└── package.json / .npmrc / .gitignore
```

## 3. 数据模型

```js
// 内容脚本收集的候选图片（过滤前）
Candidate = {
  url: string, source: string,          // 来源：img-src / srcset / lazy:* / background / script …
  width, height, sizeKnown,             // 当前显示地址的真实像素尺寸（已加载时才有）
  displayWidth, displayHeight,          // 元素在页面上的显示尺寸（隐藏元素为 0×0）
  attrTiny                              // width/height 属性为 0 或 1（统计像素、占位图）
}

// 内容脚本提取出的单张图片
ImageItem = {
  url: string,          // 已补全、已还原原图的绝对地址（下载与展示都用它）
  rawUrl: string,       // 页面中原始出现的地址（便于排查）
  key: string,          // 去重 key（CDN 子域归一、去协议、去 hash）
  format: 'jpg'|'png'|'webp'|'gif'|'avif'|'bmp'|'other',
  width: number,        // 已知的真实像素宽，未知为 0（结果页加载后补全）
  height: number,
  sources: string[],    // 来源：img-src / srcset / lazy:data-src / background / og:image ...
  restored: boolean,    // 是否由缩略图还原
  order: number         // 页面出现顺序
}

// 一次提取结果（content → background → chrome.storage.session → gallery）
ExtractionResult = {
  id: string,           // 后台生成，结果页通过 ?id= 读取
  title: string,        // 清洗后的商品标题
  pageUrl: string,
  platform: 'taobao'|'tmall'|'jd'|'pdd',
  platformName: string, // 淘宝 / 天猫 / 京东 / 拼多多
  images: ImageItem[],
  stats: { candidates, junk, duplicates, tooSmall },
  autoScrolled: boolean,
  createdAt: number
}

// 偏好设置（chrome.storage.local，键名 picpickSettings）
Settings = {
  widgetMinimized: false,
  autoScroll: false,
  minSize: 100,          // 结果页最小尺寸阈值（px，宽高都需 ≥ 该值）
  sort: 'page',          // page | size-desc | size-asc
  useFolder: true,       // 放入以商品标题命名的子文件夹
  zip: false             // 多张时打包为 ZIP
}

// 下载任务（gallery → background）
DownloadJob = {
  items: [{ index: number, url: string, fileName: '商品图_001.png' }],
  options: { folder: string /* 可为空 */, zip: boolean, zipName: string }
}
```

## 4. 消息协议

| 方向 | 通道 | 消息 | 说明 |
| --- | --- | --- | --- |
| content → background | `runtime.sendMessage` | `{ type: 'PICPICK_OPEN_GALLERY', payload: ExtractionResult(无 id) }` | 返回 `{ ok, id }`；后台存入 `storage.session` 并在来源标签页右侧打开 `gallery/gallery.html?id=...` |
| background → content | `tabs.sendMessage` | `{ type: 'PICPICK_TRIGGER' }` | 点击工具栏图标时触发提取，返回 `{ ok, isProductPage }` |
| background → content | `tabs.sendMessage` | `{ type: 'PICPICK_PING' }` | 判断内容脚本是否存在，不存在则用 `scripting.executeScript` 补注入 |
| gallery ↔ background | `runtime.connect({ name: 'picpick-download' })` 长连接 | gallery 发 `START`（DownloadJob）/ `CANCEL`；后台回 `STARTED`、`ITEM_DONE`、`ITEM_FAILED`、`PHASE`、`DONE` | 长连接让进度实时回传，也让 service worker 在任务期间保持活跃 |
| background → offscreen | `runtime.sendMessage`（`target: 'offscreen'`） | `CONVERT`：`{ url, jobId?, name? }` → `{ ok, blobUrl?, width, height, bytes, converted }`（带 `jobId` 时为 ZIP 模式，PNG 暂存在 offscreen 内存中，不返回 Blob URL）；`BUILD_ZIP`：`{ jobId }` → `{ ok, blobUrl, count, bytes }`；`REVOKE`：`{ blobUrl }`；`DROP_JOB`：`{ jobId }` | 其余扩展页面忽略带 `target: 'offscreen'` 的消息；失败时统一返回 `{ ok: false, error }`（中文原因） |

## 5. 关键流程

```mermaid
sequenceDiagram
  participant U as 用户
  participant C as 内容脚本
  participant B as Service Worker
  participant G as 结果页
  participant O as Offscreen 文档
  U->>C: 点击「获取图片」
  C->>C: 扫描 DOM（可选自动滚动后二次扫描）
  C->>B: PICPICK_OPEN_GALLERY（图片列表）
  B->>B: 写入 storage.session
  B->>G: tabs.create(gallery.html?id=...)
  G->>G: 读取结果、加载图片得到真实尺寸、筛选排序
  U->>G: 勾选并点击「下载选中」
  G->>B: Port: START
  loop 每张图片（并发 3）
    B->>O: CONVERT(url)
    O->>O: fetch → createImageBitmap → OffscreenCanvas → PNG Blob → Blob URL
    O-->>B: blobUrl
    B->>B: downloads.download(文件夹/商品图_001.png) 并等待完成
    B-->>G: ITEM_DONE / ITEM_FAILED
  end
  B-->>G: DONE（失败清单）
```

ZIP 模式下，offscreen 文档在 `CONVERT`（带 `jobId`）时把 PNG 字节暂存在内存中，全部完成后 `BUILD_ZIP` 按文件名排序组装为一个 ZIP，再交给后台下载。任务结束且没有其他任务时，后台关闭 offscreen 文档。

## 6. 关键技术难点与对策

| 难点 | 对策 |
| --- | --- |
| 懒加载图片 `src` 是占位图 | 同时读取 `src`、`srcset` 和十余种懒加载属性，占位图被过滤，真实地址被保留；可选自动滚动，触发 IntersectionObserver 类懒加载后二次扫描 |
| 页面显示的是缩略图 | `url-utils.restoreOriginalUrl` 按 CDN 规则还原：alicdn 截断第一个图片扩展名之后的 `_...` 后缀；360buyimg 把 `/n<数字>/` 改为 `/n0/`、去掉任意目录下的 `s<宽>x<高>_` 前缀（包括 `mobilecms/s750x750_`、`s1265x1265_`）、`!q70`、`.avif/.webp/.dpg` 追加后缀；拼多多去掉 `imageView2` / `imageMogr2` 参数 |
| 结果页混入站点 UI 素材 | 三层过滤：①地址规则——`url-utils` 中用规则表（`SITE_ASSET_RULES`）声明各平台的前端静态域名，以及 360buyimg 的 `img/jdphoto/babel/rank/cc/cms/popshop/lme/ling/wq/imagetools` 等素材目录、淘宝的 `tfs/tps` 与 `-tps-宽-高` 命名、拼多多前端域名；②显示尺寸——元素在页面上宽高都在 (0, 64] 时按图标处理（2x/3x 素材原图很大也一并过滤），隐藏元素（0×0）与已知商品图目录（`PRODUCT_PATH_RULES`）不参与该规则；③内联 data: 图片一律视为占位 / 遮罩 |
| 未登录时主图只有一张 | 内容脚本读取内联 `<script>` 文本，用按平台的 `SCRIPT_IMAGE_RULES` 找出商品图专用目录（`n0~n12`、`mobilecms`）下的 `jfs` 地址（兼容 JSON 中的 `\/` 转义），与 DOM 中得到的图片一样还原、去重 |
| 同一张图多处出现、子域不同 | 去重 key 去掉协议与 hash，`img10/img14.360buyimg.com`、`img/gw/gd1.alicdn.com`、`t00img/t16img.yangkeduo.com` 归一为同一主机；京东统一取 `/jfs/` 之后的部分，因此 `n1`、`n4`、`mobilecms/s750x750_` 等不同尺寸版本归为一张原图。过滤判断按“去重组”进行，避免同一张图的某个版本被识别为图标后另一个版本又漏进来 |
| 尺寸未知（未加载的懒加载图、缩略图还原后） | 内容脚本只在“尺寸确实已知且未被还原”时按尺寸过滤 1×1 与小图标；最终的最小尺寸筛选放到结果页，在图片真实加载后按 `naturalWidth/Height` 判断，阈值可调 |
| 京东 `data-url="jfs/t1/..."` 这类非 URL 的相对片段 | 平台规则把 `jfs/` 开头的片段映射到 `https://img14.360buyimg.com/n0/` |
| 转 PNG 时跨域画布污染 | 不用 `<img>` 绘制，而是在扩展源中 `fetch` 得到 Blob，再 `createImageBitmap` 解码后画到 `OffscreenCanvas`，画布不会被污染 |
| Service worker 不能创建 Blob URL，消息不能传二进制 | 抓取、转换、ZIP 组装都放在 offscreen 文档（理由 `BLOBS`）中，只把 Blob URL 字符串交给后台下载；下载完成后通知 offscreen 回收 URL，任务结束后关闭 offscreen 文档 |
| data URL 超过 2MB 无法下载 | 不使用 data URL，统一使用 Blob URL |
| Service worker 30 秒空闲回收 | 下载期间使用长连接 Port 回传进度，且持续调用扩展 API，保持 worker 活跃；任务状态不依赖全局变量跨唤醒保存；任务结束后结果页主动断开连接 |
| 多个任务并发与 offscreen 文档生命周期 | 创建与关闭都用共享 Promise 串行化：关闭前二次确认没有进行中的任务，新任务先等待正在进行的关闭完成，避免拿到即将销毁的文档 |
| 中文文件名、非法字符 | `filename.js` 清洗 `\/:*?"<>|~` 与控制字符、格式字符（零宽字符等）、首尾的点和空格、Windows 保留名，按码点限制长度；后台只接受不含目录的 PNG 文件名，保存前用 `isSafeRelativePath` 再校验一次完整路径；ZIP 设置通用标志位第 11 位（UTF-8） |
| 电商页面 CSS 冲突、遮挡操作 | Shadow DOM 隔离；宿主元素 `all: initial`；按钮固定在右下角并抬高到购买栏之上；可最小化 |
| 单页应用切换商品不刷新页面 | 内容脚本匹配整个域名，每秒对比一次 `location.href`，用详情页规则决定显示 / 隐藏 |
| 插件更新后旧内容脚本失效 | 捕获 `Extension context invalidated`，按钮提示“插件已更新，请刷新页面” |
| 端到端测试加载扩展 | Chrome 137+ 品牌版移除了 `--load-extension`，改用 `pipe: true`、`enableExtensions: true` 启动后 `browser.installExtension()`；在浏览器级 CDP 会话上启用 `Fetch` 拦截，页面、结果页、offscreen 文档的请求都能被映射到本地夹具与测试图片；通过临时用户目录的 `Preferences` 指定默认下载目录 |

## 7. 权限说明

| 权限 | 用途 |
| --- | --- |
| `activeTab` | 用户点击工具栏图标时临时获得当前标签页访问权 |
| `scripting` | 为插件安装前已打开的商品页补注入内容脚本 |
| `downloads` | 保存 PNG / ZIP 到默认下载目录 |
| `storage` | 偏好设置（local）与提取结果（session） |
| `offscreen` | 创建 offscreen 文档，用于图片转码与 Blob URL |
| `host_permissions` | `*.taobao.com`、`*.tmall.com`、`*.alicdn.com`、`*.jd.com`、`*.360buyimg.com`、`*.pinduoduo.com`、`*.yangkeduo.com`、`*.pddpic.com`：注入详情页、跨域抓取图片 |

## 8. 测试策略

- **单元测试（Vitest + jsdom）**：URL 工具（补全、srcset、还原、去重 key、格式、垃圾图、站点素材与商品图目录规则、脚本数据提取）、平台识别与标题清洗、各夹具页面的完整提取结果（含京东移动版）、按显示尺寸识别图标（直接传入显示尺寸的纯函数用例，jsdom 本身没有布局）、文件名生成、CRC32 与 ZIP 结构（用 Node `zlib.crc32` 交叉校验）、PNG 工具、结果页筛选 / 排序 / 选择逻辑。
- **端到端测试（puppeteer-core + headless Chrome）**：安装扩展 → 打开映射到夹具的京东详情页 → 校验按钮出现、非详情页不出现 → 点击后结果页打开且图片数量正确 → 下载 PNG 并在临时下载目录校验文件名与 PNG 签名 → 打包 ZIP 并校验条目；另用 iPhone UA + 430×820 视口打开京东移动版夹具，在真实布局下验证按显示尺寸过滤素材、脚本数据补充主图、同一 jfs 多尺寸合并。
- **官网检查**：headless Chrome 在 1440 / 768 / 375（另加 320）宽度截图到 `tests/screenshots/`，断言无横向滚动、所有链接为相对路径、下载文件存在。
