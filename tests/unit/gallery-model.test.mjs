import { describe, expect, it } from 'vitest';
import { loadPure } from '../helpers/load-scripts.mjs';

const M = loadPure(['shared/constants.js', 'gallery/gallery-model.js']).galleryModel;

function sample() {
  const items = M.createItems([
    { url: 'https://a.com/1.jpg', format: 'jpg', order: 0 },
    { url: 'https://a.com/2.png', format: 'png', order: 1 },
    { url: 'https://a.com/3.webp', format: 'webp', order: 2 },
    { url: 'https://a.com/4.jpg', format: 'jpg', order: 3, width: 1200, height: 900 },
    { url: 'https://a.com/5.heic', format: 'heic', order: 4 },
  ]);
  M.markLoaded(items[0], 800, 800);
  M.markLoaded(items[1], 60, 60);
  M.markLoaded(items[2], 750, 90);
  return items;
}

const allFormats = () => new Set(M.FORMATS);

describe('createItems / 状态标记', () => {
  it('默认全选；已知尺寸直接标记为已加载；未知格式归为“其他”', () => {
    const items = M.createItems([
      { url: 'a', format: 'jpg' },
      { url: 'b', format: 'tiff', width: 10, height: 20 },
    ]);
    expect(items.every((i) => i.selected)).toBe(true);
    expect(items[0]).toMatchObject({ id: 0, status: 'loading', order: 0 });
    expect(items[1]).toMatchObject({ format: 'other', status: 'loaded', width: 10, height: 20 });
  });

  it('加载失败的图片自动取消勾选', () => {
    const [item] = M.createItems([{ url: 'a', format: 'jpg' }]);
    M.markFailed(item);
    expect(item).toMatchObject({ status: 'error', selected: false });
  });
});

describe('筛选', () => {
  it('最小尺寸要求宽和高都达到阈值；尺寸未知的不按尺寸过滤', () => {
    const items = sample();
    const visible = M.visibleItems(items, { formats: allFormats(), minSize: 100 }, 'page');
    expect(visible.map((i) => i.id)).toEqual([0, 3, 4]);
    expect(M.visibleItems(items, { formats: allFormats(), minSize: 0 }, 'page')).toHaveLength(5);
  });

  it('按格式筛选', () => {
    const items = sample();
    const visible = M.visibleItems(items, { formats: new Set(['jpg']), minSize: 0 }, 'page');
    expect(visible.map((i) => i.id)).toEqual([0, 3]);
    expect(M.countFormats(items)).toEqual({ jpg: 2, png: 1, webp: 1, other: 1 });
  });
});

describe('排序', () => {
  it('从大到小 / 从小到大，尺寸未知的始终排最后，同尺寸按页面顺序', () => {
    const items = sample();
    expect(M.sortItems(items, 'size-desc').map((i) => i.id)).toEqual([3, 0, 2, 1, 4]);
    expect(M.sortItems(items, 'size-asc').map((i) => i.id)).toEqual([1, 2, 0, 3, 4]);
    expect(M.sortItems(M.sortItems(items, 'size-desc'), 'page').map((i) => i.id)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('选择', () => {
  it('全选、反选只作用于可见条目，清空作用于全部', () => {
    const items = sample();
    const filters = { formats: allFormats(), minSize: 100 };
    let visible = M.visibleItems(items, filters, 'page');

    M.clearSelection(items);
    expect(items.every((i) => !i.selected)).toBe(true);

    M.selectAll(visible);
    expect(items.filter((i) => i.selected).map((i) => i.id)).toEqual([0, 3, 4]);

    M.invertSelection(visible);
    expect(items.filter((i) => i.selected)).toHaveLength(0);

    items[3].selected = true;
    M.invertSelection(visible);
    expect(items.filter((i) => i.selected).map((i) => i.id)).toEqual([0, 4]);

    visible = M.visibleItems(items, filters, 'size-desc');
    expect(M.selectedVisible(visible).map((i) => i.id)).toEqual([0, 4]);
  });

  it('统计信息', () => {
    const items = sample();
    M.markFailed(items[4]);
    const filters = { formats: new Set(['jpg', 'png', 'webp']), minSize: 100 };
    const visible = M.visibleItems(items, filters, 'page');
    expect(M.summarize(items, filters, visible)).toEqual({
      total: 5,
      visible: 2,
      selected: 2,
      hiddenBySize: 2,
      hiddenByFormat: 1,
      loading: 0,
      failed: 1,
    });
  });
});
