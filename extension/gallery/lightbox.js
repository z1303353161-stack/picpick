/**
 * 灯箱：点击缩略图后全屏预览大图，支持左右切换、键盘操作（← → Esc 空格）与焦点管理。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});

  /**
   * @param {object} opts
   * @param {(item) => string[]} opts.describe 生成图片信息（尺寸、格式等）
   * @param {(item) => void} opts.onToggleSelect 切换选中状态
   * @param {(item) => void} opts.onCopy 复制链接
   */
  function create(opts) {
    const el = document.getElementById('lightbox');
    const img = document.getElementById('lb-img');
    const counter = document.getElementById('lb-counter');
    const meta = document.getElementById('lb-meta');
    const urlText = document.getElementById('lb-url');
    const btnPrev = document.getElementById('lb-prev');
    const btnNext = document.getElementById('lb-next');
    const btnClose = document.getElementById('lb-close');
    const btnSelect = document.getElementById('lb-select');
    const btnCopy = document.getElementById('lb-copy');
    const linkOpen = document.getElementById('lb-open');

    let list = [];
    let index = 0;
    let lastFocus = null;

    function render() {
      const item = list[index];
      if (!item) return;
      img.src = item.url;
      img.alt = `第 ${index + 1} 张图片`;
      counter.textContent = `${index + 1} / ${list.length}`;
      meta.replaceChildren(
        ...opts.describe(item).map((text) => {
          const span = document.createElement('span');
          span.textContent = text;
          return span;
        })
      );
      urlText.textContent = item.url;
      urlText.title = item.url;
      linkOpen.href = item.url;
      btnSelect.setAttribute('aria-pressed', String(item.selected));
      btnSelect.textContent = item.selected ? '已选中' : '选中这张';
      const single = list.length < 2;
      btnPrev.hidden = single;
      btnNext.hidden = single;
    }

    function open(items, startIndex) {
      if (!items.length) return;
      list = items;
      index = Math.min(Math.max(0, startIndex), items.length - 1);
      lastFocus = document.activeElement;
      el.hidden = false;
      document.body.style.overflow = 'hidden';
      render();
      btnClose.focus();
    }

    function close() {
      if (el.hidden) return;
      el.hidden = true;
      document.body.style.overflow = '';
      img.removeAttribute('src');
      if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }

    function go(delta) {
      if (list.length < 2) return;
      index = (index + delta + list.length) % list.length;
      render();
    }

    function toggleSelect() {
      const item = list[index];
      if (!item) return;
      opts.onToggleSelect(item);
      render();
    }

    btnPrev.addEventListener('click', () => go(-1));
    btnNext.addEventListener('click', () => go(1));
    btnClose.addEventListener('click', close);
    btnSelect.addEventListener('click', toggleSelect);
    btnCopy.addEventListener('click', () => list[index] && opts.onCopy(list[index]));
    // 点击图片以外的暗色区域关闭
    el.querySelector('.lightbox-stage').addEventListener('click', (event) => {
      if (event.target === event.currentTarget) close();
    });

    document.addEventListener('keydown', (event) => {
      if (el.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        go(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        go(1);
      } else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement) && event.target.tagName !== 'A') {
        event.preventDefault();
        toggleSelect();
      } else if (event.key === 'Tab') {
        // 焦点限制在灯箱内部
        const focusable = [...el.querySelectorAll('button:not([hidden]), a[href]')];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    return { open, close, isOpen: () => !el.hidden, refresh: render };
  }

  PicPick.lightbox = Object.freeze({ create });
})(typeof globalThis !== 'undefined' ? globalThis : self);
