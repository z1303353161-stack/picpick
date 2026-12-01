/**
 * 偏好设置读写（chrome.storage.local）。
 * normalize 是纯函数，便于单测；load / save / onChange 依赖 chrome API。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});
  const { DEFAULT_SETTINGS, STORAGE, SORT_OPTIONS, MIN_SIZE_LIMIT } = PicPick.constants;

  /** 把任意输入整理成合法的设置对象：缺失项补默认值，越界值收回到合理范围 */
  function normalize(input) {
    const src = input && typeof input === 'object' ? input : {};
    const out = { ...DEFAULT_SETTINGS };
    for (const key of ['widgetMinimized', 'autoScroll', 'useFolder', 'zip']) {
      if (typeof src[key] === 'boolean') out[key] = src[key];
    }
    const size = Number(src.minSize);
    if (Number.isFinite(size)) out.minSize = Math.min(MIN_SIZE_LIMIT, Math.max(0, Math.round(size)));
    if (SORT_OPTIONS.includes(src.sort)) out.sort = src.sort;
    return out;
  }

  function hasStorage() {
    return typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  }

  async function load() {
    if (!hasStorage()) return normalize({});
    const data = await chrome.storage.local.get(STORAGE.SETTINGS);
    return normalize(data[STORAGE.SETTINGS]);
  }

  /** 合并保存部分设置，返回保存后的完整设置 */
  async function save(patch) {
    const current = await load();
    const next = normalize({ ...current, ...patch });
    if (hasStorage()) await chrome.storage.local.set({ [STORAGE.SETTINGS]: next });
    return next;
  }

  /** 监听设置变化（例如在另一个标签页最小化了按钮），回调收到新的完整设置 */
  function onChange(callback) {
    if (!hasStorage()) return () => {};
    const listener = (changes, area) => {
      if (area === 'local' && changes[STORAGE.SETTINGS]) {
        callback(normalize(changes[STORAGE.SETTINGS].newValue));
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }

  PicPick.settings = Object.freeze({ normalize, load, save, onChange });
})(typeof globalThis !== 'undefined' ? globalThis : self);
