/**
 * 拾图 PicPick —— 后台 service worker。
 * 职责：接收内容脚本的提取结果并打开结果页；响应工具栏图标点击；
 *       安装 / 更新后为已打开的商品页补注入内容脚本；把下载长连接交给下载管理器。
 * 注意：service worker 随时可能被回收，这里不在全局变量里保存跨事件的状态。
 */
importScripts('../shared/constants.js', '../shared/platform.js', '../shared/filename.js', 'download-manager.js');

const { MSG, STORAGE, CONTENT_SCRIPT_FILES, PORT_DOWNLOAD, DL } = PicPick.constants;
const { detectProductPage, CONTENT_MATCHES } = PicPick.platform;

const BADGE_COLOR = '#F97316';
const DEFAULT_TITLE = '拾图：提取当前商品页的图片';

/* ---------------- 提取结果 → 结果页 ---------------- */

function createId() {
  if (self.crypto && typeof self.crypto.randomUUID === 'function') return self.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 只保留结果页需要的字段，并限制长度，防止异常页面塞入超大数据 */
function sanitizeResult(payload) {
  const images = Array.isArray(payload.images) ? payload.images : [];
  return {
    title: String(payload.title || '').slice(0, 300),
    pageUrl: String(payload.pageUrl || '').slice(0, 2000),
    platform: String(payload.platform || ''),
    platformName: String(payload.platformName || ''),
    autoScrolled: Boolean(payload.autoScrolled),
    stats: payload.stats && typeof payload.stats === 'object' ? payload.stats : {},
    images: images
      .filter((img) => img && typeof img.url === 'string' && /^(https?:|data:image\/)/i.test(img.url))
      .slice(0, 2000),
  };
}

/** session 存储有 10MB 配额，只保留最近若干次提取结果 */
async function pruneResults() {
  const all = await chrome.storage.session.get(null);
  const records = Object.entries(all)
    .filter(([key]) => key.startsWith(STORAGE.RESULT_PREFIX))
    .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));
  const stale = records.slice(STORAGE.MAX_RESULTS).map(([key]) => key);
  if (stale.length) await chrome.storage.session.remove(stale);
}

async function openGallery(payload, sourceTab) {
  if (!payload || typeof payload !== 'object') throw new Error('提取结果为空');
  const id = createId();
  const record = { ...sanitizeResult(payload), id, createdAt: Date.now() };
  await chrome.storage.session.set({ [STORAGE.RESULT_PREFIX + id]: record });
  await pruneResults();

  const createProps = {
    url: chrome.runtime.getURL(`gallery/gallery.html?id=${encodeURIComponent(id)}`),
    active: true,
  };
  // 结果页紧挨在商品页右侧打开，关闭后自然回到商品页
  if (sourceTab && typeof sourceTab.index === 'number') {
    createProps.index = sourceTab.index + 1;
    createProps.windowId = sourceTab.windowId;
    createProps.openerTabId = sourceTab.id;
  }
  const tab = await chrome.tabs.create(createProps);
  return { ok: true, id, tabId: tab.id, count: record.images.length };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // 发给 offscreen 文档的消息由它自己处理
  if (!message || message.target) return false;
  if (message.type === MSG.OPEN_GALLERY) {
    openGallery(message.payload, sender.tab).then(sendResponse, (error) =>
      sendResponse({ ok: false, error: error.message || String(error) })
    );
    return true; // 异步响应
  }
  return false;
});

/* ---------------- 工具栏图标 ---------------- */

async function flashBadge(tabId, title) {
  await chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE_COLOR });
  await chrome.action.setBadgeText({ tabId, text: '!' });
  await chrome.action.setTitle({ tabId, title });
  setTimeout(() => {
    chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
    chrome.action.setTitle({ tabId, title: DEFAULT_TITLE }).catch(() => {});
  }, 3000);
}

/** 确保内容脚本已注入：先探测，没有响应再用 scripting 注入（适用于安装插件前就已打开的页面） */
async function ensureContentScript(tabId) {
  try {
    const res = await chrome.tabs.sendMessage(tabId, { type: MSG.PING });
    if (res && res.ok) return;
  } catch (error) {
    // 没有接收方说明尚未注入，继续执行注入
  }
  await chrome.scripting.executeScript({ target: { tabId }, files: [...CONTENT_SCRIPT_FILES] });
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || typeof tab.id !== 'number') return;
  if (!detectProductPage(tab.url || '')) {
    await flashBadge(tab.id, '拾图仅支持淘宝、天猫、京东、拼多多的商品详情页');
    return;
  }
  try {
    await ensureContentScript(tab.id);
    await chrome.tabs.sendMessage(tab.id, { type: MSG.TRIGGER });
  } catch (error) {
    await flashBadge(tab.id, '无法在当前页面运行，请刷新页面后重试');
  }
});

/* ---------------- 下载任务 ---------------- */

// 结果页通过长连接提交下载任务；长连接上的消息也能让 service worker 在任务期间保持活跃
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_DOWNLOAD) return;
  port.onMessage.addListener((message) => {
    if (message && message.type === DL.START) PicPick.downloadManager.runJob(port, message.job);
  });
});

/* ---------------- 安装 / 更新 ---------------- */

chrome.runtime.onInstalled.addListener(async () => {
  // 安装或更新后，已打开的商品页不会自动获得新脚本，这里补注入一次
  const tabs = await chrome.tabs.query({ url: [...CONTENT_MATCHES] });
  await Promise.all(
    tabs
      .filter((tab) => typeof tab.id === 'number' && detectProductPage(tab.url || ''))
      .map((tab) =>
        chrome.scripting
          .executeScript({ target: { tabId: tab.id }, files: [...CONTENT_SCRIPT_FILES] })
          .catch(() => {})
      )
  );
});
