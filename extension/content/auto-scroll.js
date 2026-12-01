/**
 * 自动滚动：逐屏滚动到页面底部，触发基于 IntersectionObserver / scroll 事件的懒加载，
 * 结束后恢复用户原来的滚动位置。可通过 shouldStop 随时中断。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** 找到真正承载滚动的元素：多数页面是文档本身，部分移动版页面是内部容器 */
  function findScrollContainer(doc) {
    const win = doc.defaultView;
    const scrolling = doc.scrollingElement || doc.documentElement;
    if (scrolling.scrollHeight > win.innerHeight + 50) return scrolling;
    let best = null;
    for (const el of doc.body ? doc.body.querySelectorAll('*') : []) {
      if (el.clientHeight < win.innerHeight * 0.5) continue;
      const overflowY = win.getComputedStyle(el).overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 50) {
        if (!best || el.scrollHeight > best.scrollHeight) best = el;
      }
    }
    return best || scrolling;
  }

  /**
   * 执行自动滚动。
   * @param {object} opts
   * @param {(ratio: number) => void} [opts.onProgress] 进度回调，0~1
   * @param {() => boolean} [opts.shouldStop] 返回 true 时立即停止
   * @param {number} [opts.maxDuration] 最长耗时（毫秒），防止无限加载的推荐流卡住
   * @param {number} [opts.delay] 每一步之间等待懒加载的时间
   * @returns {Promise<{ steps: number, stopped: boolean }>}
   */
  async function run(opts = {}) {
    const doc = opts.document || document;
    const win = doc.defaultView;
    const onProgress = opts.onProgress || (() => {});
    const shouldStop = opts.shouldStop || (() => false);
    const maxDuration = opts.maxDuration || 20000;
    const delay = opts.delay || 350;

    const scroller = findScrollContainer(doc);
    const startTop = scroller.scrollTop;
    const viewport = scroller === (doc.scrollingElement || doc.documentElement) ? win.innerHeight : scroller.clientHeight;
    const step = Math.max(200, Math.round(viewport * 0.85));
    const maxTop = () => Math.max(0, scroller.scrollHeight - viewport);
    // 'instant' 避免页面设置的 scroll-behavior: smooth 拖慢滚动
    const scrollTo = (top) => scroller.scrollTo({ top, behavior: 'instant' });

    const startedAt = Date.now();
    let top = 0;
    let steps = 0;
    let growRounds = 0;
    let stopped = false;
    scrollTo(0);
    await sleep(delay);

    while (true) {
      if (shouldStop()) {
        stopped = true;
        break;
      }
      if (Date.now() - startedAt > maxDuration) break;
      const max = maxTop();
      if (top >= max) {
        // 到底后多等一会儿：如果页面因为加载更多内容而变长，再继续滚动（最多两轮）
        await sleep(delay * 2);
        if (maxTop() > max + 50 && growRounds < 2) {
          growRounds++;
          continue;
        }
        break;
      }
      top = Math.min(max, top + step);
      scrollTo(top);
      steps++;
      await sleep(delay);
      onProgress(Math.min(0.99, top / Math.max(1, maxTop())));
    }

    scrollTo(startTop);
    onProgress(1);
    // 给最后一屏懒加载脚本一点时间把真实地址写回 src
    await sleep(300);
    return { steps, stopped };
  }

  PicPick.autoScroll = Object.freeze({ run, findScrollContainer });
})(typeof globalThis !== 'undefined' ? globalThis : self);
