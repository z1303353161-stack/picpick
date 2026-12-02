/**
 * 下载管理器（运行在 service worker 中）。
 * 负责：校验下载任务 → 确保 offscreen 文档存在 → 并发转换 → chrome.downloads 保存 → 通过 Port 回传进度。
 * 任务状态只存在于单次任务的闭包里，不依赖 service worker 的全局变量跨唤醒保存。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});
  const { DL, OFFSCREEN, DOWNLOAD_CONCURRENCY, DOWNLOAD_TIMEOUT_MS } = PicPick.constants;
  const { sanitizeSegment, isSafeRelativePath } = PicPick.filename;

  let creatingOffscreen = null;
  let closingOffscreen = null;
  let activeJobs = 0;

  /* ---------------- offscreen 文档 ---------------- */

  async function hasOffscreenDocument() {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL(OFFSCREEN.URL)],
    });
    return contexts.length > 0;
  }

  async function ensureOffscreenDocument() {
    // 上一个任务正在关闭文档时，等它关完再判断，避免拿到一个即将消失的文档
    if (closingOffscreen) await closingOffscreen;
    if (await hasOffscreenDocument()) return;
    // 并发任务可能同时请求创建，共用同一个 Promise，避免 “Only a single offscreen document may be created”
    if (!creatingOffscreen) {
      creatingOffscreen = chrome.offscreen
        .createDocument({
          url: OFFSCREEN.URL,
          reasons: ['BLOBS'],
          justification: '在扩展内把商品图片转换为 PNG、打包 ZIP，并生成下载用的 Blob 地址',
        })
        .finally(() => {
          creatingOffscreen = null;
        });
    }
    await creatingOffscreen;
  }

  async function closeOffscreenIfIdle() {
    if (activeJobs > 0 || closingOffscreen) return;
    if (!(await hasOffscreenDocument().catch(() => false))) return;
    // 等待期间可能有新任务开始（activeJobs 在任务的第一个 await 之前就已加一），需要再检查一次
    if (activeJobs > 0) return;
    closingOffscreen = chrome.offscreen
      .closeDocument()
      .catch(() => {}) // 文档可能已被关闭，忽略
      .finally(() => {
        closingOffscreen = null;
      });
    await closingOffscreen;
  }

  async function callOffscreen(type, payload) {
    const res = await chrome.runtime.sendMessage({ target: OFFSCREEN.TARGET, type, ...payload });
    if (!res) throw new Error('图片转换模块没有响应，请重试');
    if (!res.ok) throw new Error(res.error || '图片处理失败');
    return res;
  }

  /* ---------------- chrome.downloads ---------------- */

  const DOWNLOAD_ERRORS = {
    FILE_NO_SPACE: '磁盘空间不足',
    FILE_ACCESS_DENIED: '没有写入下载目录的权限',
    FILE_NAME_TOO_LONG: '文件名过长',
    FILE_TOO_LARGE: '文件过大',
    FILE_BLOCKED: '下载被系统或浏览器策略拦截',
    USER_CANCELED: '下载已被取消',
    NETWORK_FAILED: '网络错误',
  };

  function describeDownloadError(code) {
    return DOWNLOAD_ERRORS[code] || `保存失败（${code || '未知原因'}）`;
  }

  /** 等待一次下载结束：complete 视为成功，interrupted 视为失败 */
  function waitForDownload(downloadId) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => finish('interrupted', 'TIMEOUT'), DOWNLOAD_TIMEOUT_MS);
      function finish(stateValue, error) {
        if (settled || stateValue === 'in_progress') return;
        settled = true;
        clearTimeout(timer);
        chrome.downloads.onChanged.removeListener(listener);
        if (stateValue === 'complete') resolve();
        else reject(new Error(error === 'TIMEOUT' ? '保存超时' : describeDownloadError(error)));
      }
      function listener(delta) {
        if (delta.id === downloadId && delta.state) finish(delta.state.current, delta.error && delta.error.current);
      }
      chrome.downloads.onChanged.addListener(listener);
      // 小文件可能在注册监听之前就已完成，主动查一次
      chrome.downloads.search({ id: downloadId }).then(([item]) => {
        if (item) finish(item.state, item.error);
      });
    });
  }

  /** 保存一个 Blob URL 到默认下载目录，完成后通知 offscreen 回收 */
  async function saveBlobUrl(blobUrl, filename) {
    try {
      // 最后一道防线：路径中任何一段不合法都不交给 downloads API（否则会得到含糊的 Invalid filename）
      if (!isSafeRelativePath(filename)) throw new Error('文件名包含不支持的字符');
      const downloadId = await chrome.downloads.download({
        url: blobUrl,
        filename,
        conflictAction: 'uniquify',
        saveAs: false,
      });
      await waitForDownload(downloadId);
    } finally {
      callOffscreen(OFFSCREEN.REVOKE, { blobUrl }).catch(() => {});
    }
  }

  /* ---------------- 任务 ---------------- */

  /** 简单的并发池 */
  async function runPool(list, limit, worker) {
    let next = 0;
    const runners = Array.from({ length: Math.min(limit, list.length) }, async () => {
      while (next < list.length) {
        const item = list[next++];
        await worker(item);
      }
    });
    await Promise.all(runners);
  }

  /** 校验并整理来自结果页的任务，防止异常数据写出非法路径（文件名必须是不含目录的纯文件名） */
  function normalizeJob(job) {
    const items = (job && Array.isArray(job.items) ? job.items : [])
      .filter(
        (item) =>
          item &&
          typeof item.url === 'string' &&
          /^(https?:|data:image\/)/i.test(item.url) &&
          typeof item.fileName === 'string' &&
          /\.png$/i.test(item.fileName) &&
          sanitizeSegment(item.fileName, '', 200) === item.fileName
      )
      .map((item) => ({ index: Number(item.index), url: item.url, fileName: item.fileName }));
    const options = (job && job.options) || {};
    const folder = options.folder ? sanitizeSegment(options.folder) : '';
    const rawZipName = typeof options.zipName === 'string' ? options.zipName : '';
    const zipName =
      /\.zip$/i.test(rawZipName) && sanitizeSegment(rawZipName, '', 200) === rawZipName
        ? rawZipName
        : `${sanitizeSegment('')}.zip`;
    return { items, folder, zip: Boolean(options.zip) && items.length > 1, zipName };
  }

  function createJobId() {
    return `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /**
   * 执行一个下载任务并通过 port 汇报进度。
   * 页面关闭（port 断开）后任务继续在后台完成，只是不再回传进度。
   */
  async function runJob(port, rawJob) {
    const job = normalizeJob(rawJob);
    const jobId = createJobId();
    const total = job.items.length;
    let cancelled = false;
    let portAlive = true;
    let done = 0;
    const succeeded = [];
    const failed = [];

    const post = (message) => {
      if (!portAlive) return;
      try {
        port.postMessage(message);
      } catch (error) {
        portAlive = false;
      }
    };
    port.onMessage.addListener((message) => {
      if (message && message.type === DL.CANCEL) cancelled = true;
    });
    port.onDisconnect.addListener(() => {
      portAlive = false;
    });

    if (!total) {
      post({ type: DL.DONE, total: 0, succeeded: 0, failed: [], cancelled: false, zip: false, savedAs: '' });
      return;
    }

    activeJobs++;
    try {
      await ensureOffscreenDocument();
      post({ type: DL.STARTED, total, zip: job.zip });

      await runPool(job.items, DOWNLOAD_CONCURRENCY, async (item) => {
        if (cancelled) {
          failed.push({ ...item, error: '已取消' });
          return;
        }
        try {
          if (job.zip) {
            // ZIP 内保持“文件夹/商品图_001.png”的结构，解压后自带文件夹
            const name = job.folder ? `${job.folder}/${item.fileName}` : item.fileName;
            await callOffscreen(OFFSCREEN.CONVERT, { url: item.url, jobId, name });
          } else {
            const res = await callOffscreen(OFFSCREEN.CONVERT, { url: item.url });
            await saveBlobUrl(res.blobUrl, job.folder ? `${job.folder}/${item.fileName}` : item.fileName);
          }
          succeeded.push(item);
          done++;
          post({ type: DL.ITEM_DONE, index: item.index, done, total });
        } catch (error) {
          failed.push({ ...item, error: error.message });
          done++;
          post({ type: DL.ITEM_FAILED, index: item.index, error: error.message, done, total });
        }
      });

      let savedAs = '';
      if (job.zip && cancelled) {
        // 取消时不生成残缺的 ZIP，全部标记为未下载，方便重试
        failed.push(...succeeded.splice(0).map((item) => ({ ...item, error: '已取消' })));
      } else if (job.zip && succeeded.length) {
        post({ type: DL.PHASE, phase: 'zipping' });
        const res = await callOffscreen(OFFSCREEN.BUILD_ZIP, { jobId });
        post({ type: DL.PHASE, phase: 'saving' });
        await saveBlobUrl(res.blobUrl, job.zipName);
        savedAs = job.zipName;
      }

      post({
        type: DL.DONE,
        total,
        succeeded: succeeded.length,
        // 文件名带补零序号，按文件名排序即与用户看到的编号顺序一致
        failed: failed
          .sort((a, b) => (a.fileName < b.fileName ? -1 : a.fileName > b.fileName ? 1 : 0))
          .map(({ index, url, fileName, error }) => ({ index, url, fileName, error })),
        cancelled,
        zip: job.zip,
        savedAs,
        folder: job.folder,
      });
    } catch (error) {
      // 整体性失败（如 offscreen 创建失败、ZIP 保存失败）：所有图片都需要重试
      post({
        type: DL.DONE,
        total,
        succeeded: 0,
        failed: job.items.map(({ index, url, fileName }) => ({ index, url, fileName, error: error.message })),
        cancelled,
        zip: job.zip,
        savedAs: '',
        folder: job.folder,
        fatal: error.message,
      });
    } finally {
      activeJobs--;
      callOffscreen(OFFSCREEN.DROP_JOB, { jobId }).catch(() => {});
      await closeOffscreenIfIdle();
    }
  }

  PicPick.downloadManager = Object.freeze({ runJob, normalizeJob });
})(typeof globalThis !== 'undefined' ? globalThis : self);
