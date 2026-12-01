/**
 * 结果页的纯状态逻辑：条目创建、筛选、排序、选择、统计。
 * 不访问 DOM，便于单元测试；gallery.js 负责把状态渲染到页面。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});

  const FORMATS = Object.freeze(['jpg', 'png', 'webp', 'gif', 'avif', 'bmp', 'other']);
  const FORMAT_LABELS = Object.freeze({
    jpg: 'JPG',
    png: 'PNG',
    webp: 'WEBP',
    gif: 'GIF',
    avif: 'AVIF',
    bmp: 'BMP',
    other: '其他',
  });

  /** 把提取结果转换成结果页条目：默认全选，尺寸未知的标记为 loading 等待图片加载 */
  function createItems(images) {
    return (images || []).map((img, index) => ({
      id: index,
      url: img.url,
      rawUrl: img.rawUrl || img.url,
      format: FORMATS.includes(img.format) ? img.format : 'other',
      width: img.width || 0,
      height: img.height || 0,
      status: img.width && img.height ? 'loaded' : 'loading',
      selected: true,
      order: typeof img.order === 'number' ? img.order : index,
      sources: img.sources || [],
      restored: Boolean(img.restored),
    }));
  }

  /** 图片加载完成：记录真实尺寸 */
  function markLoaded(item, width, height) {
    item.width = width;
    item.height = height;
    item.status = 'loaded';
    return item;
  }

  /** 图片加载失败：通常是失效链接或占位地址，默认取消勾选 */
  function markFailed(item) {
    item.status = 'error';
    item.selected = false;
    return item;
  }

  /** 尺寸是否达到阈值；尺寸未知（加载中 / 失败）时不按尺寸过滤 */
  function meetsMinSize(item, minSize) {
    if (item.status !== 'loaded' || !minSize) return true;
    return item.width >= minSize && item.height >= minSize;
  }

  function passesFilter(item, filters) {
    if (filters.formats && !filters.formats.has(item.format)) return false;
    return meetsMinSize(item, filters.minSize);
  }

  const area = (item) => (item.status === 'loaded' ? item.width * item.height : -1);

  /** 排序：页面顺序 / 尺寸从大到小 / 尺寸从小到大；尺寸未知的始终排在最后 */
  function sortItems(items, sort) {
    const list = [...items];
    if (sort === 'size-desc' || sort === 'size-asc') {
      const dir = sort === 'size-desc' ? -1 : 1;
      list.sort((a, b) => {
        const aa = area(a);
        const bb = area(b);
        if (aa < 0 || bb < 0) return aa < 0 && bb < 0 ? a.order - b.order : aa < 0 ? 1 : -1;
        return aa === bb ? a.order - b.order : (aa - bb) * dir;
      });
    } else {
      list.sort((a, b) => a.order - b.order);
    }
    return list;
  }

  /** 当前可见条目（已筛选、已排序） */
  function visibleItems(items, filters, sort) {
    return sortItems(
      items.filter((item) => passesFilter(item, filters)),
      sort
    );
  }

  // 选择操作只作用于当前可见的条目，被筛掉的条目保持原状
  function selectAll(visible) {
    visible.forEach((item) => {
      item.selected = true;
    });
  }

  function invertSelection(visible) {
    visible.forEach((item) => {
      item.selected = !item.selected;
    });
  }

  function clearSelection(items) {
    items.forEach((item) => {
      item.selected = false;
    });
  }

  /** 最终要下载的条目：可见且已勾选，按当前显示顺序 */
  function selectedVisible(visible) {
    return visible.filter((item) => item.selected);
  }

  /** 每种格式的数量（用于筛选按钮上的计数） */
  function countFormats(items) {
    const counts = {};
    for (const item of items) counts[item.format] = (counts[item.format] || 0) + 1;
    return counts;
  }

  /** 统计信息：总数、可见数、已选数、因尺寸被隐藏数、加载失败数 */
  function summarize(items, filters, visible) {
    return {
      total: items.length,
      visible: visible.length,
      selected: selectedVisible(visible).length,
      hiddenBySize: items.filter((item) => !meetsMinSize(item, filters.minSize)).length,
      hiddenByFormat: items.filter((item) => filters.formats && !filters.formats.has(item.format)).length,
      loading: items.filter((item) => item.status === 'loading').length,
      failed: items.filter((item) => item.status === 'error').length,
    };
  }

  PicPick.galleryModel = Object.freeze({
    FORMATS,
    FORMAT_LABELS,
    createItems,
    markLoaded,
    markFailed,
    meetsMinSize,
    passesFilter,
    sortItems,
    visibleItems,
    selectAll,
    invertSelection,
    clearSelection,
    selectedVisible,
    countFormats,
    summarize,
  });
})(typeof globalThis !== 'undefined' ? globalThis : self);
