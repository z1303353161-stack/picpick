/**
 * 悬浮按钮「获取图片」。
 * 使用 Shadow DOM 与页面样式彻底隔离；宿主元素固定在右下角。
 * 状态：idle（默认）/ loading（扫描中）/ success（成功）/ error（失败）；支持最小化。
 */
(function (root) {
  'use strict';

  const PicPick = (root.PicPick = root.PicPick || {});

  const HOST_ID = 'picpick-root';

  const ICONS = {
    logo: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <defs><clipPath id="pp-photo"><rect x="2.5" y="4" width="15.5" height="13.5" rx="2.6"/></clipPath></defs>
      <rect x="2.5" y="4" width="15.5" height="13.5" rx="2.6" fill="#fff"/>
      <g clip-path="url(#pp-photo)"><polygon points="2.5,17.5 2.5,14.6 7.6,9.6 11.2,13.2 13.3,11.1 18,15.6 18,17.5" fill="#0F766E"/>
      <circle cx="14.2" cy="7.9" r="1.7" fill="#F97316"/></g>
      <circle cx="17.6" cy="17.2" r="5.4" fill="#F97316" stroke="#0F766E" stroke-width="1.6"/>
      <polyline points="15.3,17.3 16.9,18.9 19.9,15.7" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    spinner: `<svg class="pp-spin" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="2.6"/>
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>
    </svg>`,
    check: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#F97316"/>
      <polyline points="7.4,12.3 10.6,15.4 16.6,9" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,
    alert: `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#fff"/>
      <rect x="10.8" y="6.2" width="2.4" height="8" rx="1.2" fill="#C2410C"/>
      <circle cx="12" cy="17.4" r="1.4" fill="#C2410C"/>
    </svg>`,
    more: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <circle cx="5.5" cy="12" r="1.9" fill="currentColor"/><circle cx="12" cy="12" r="1.9" fill="currentColor"/>
      <circle cx="18.5" cy="12" r="1.9" fill="currentColor"/>
    </svg>`,
  };

  const CSS = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    .pp {
      position: relative;
      font: 500 14px/1.2 -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif;
      color: #fff;
      -webkit-font-smoothing: antialiased;
      letter-spacing: 0.02em;
    }
    button { font: inherit; color: inherit; margin: 0; }
    .pp-bar {
      display: flex;
      align-items: stretch;
      border-radius: 999px;
      background: #0F766E;
      box-shadow: 0 12px 28px -10px rgba(15, 118, 110, 0.6), 0 2px 6px rgba(16, 48, 44, 0.18);
      transition: transform 0.18s ease, box-shadow 0.18s ease, background-color 0.2s ease;
    }
    .pp-bar:hover { transform: translateY(-2px); box-shadow: 0 18px 34px -12px rgba(15, 118, 110, 0.65), 0 4px 10px rgba(16, 48, 44, 0.2); }
    .pp[data-state="loading"] .pp-bar { background: #115E59; }
    .pp[data-state="error"] .pp-bar { background: #C2410C; box-shadow: 0 12px 28px -10px rgba(194, 65, 12, 0.6), 0 2px 6px rgba(16, 48, 44, 0.18); }
    .pp-main {
      display: inline-flex; align-items: center; gap: 8px;
      height: 44px; padding: 0 14px 0 11px;
      border: 0; border-radius: 999px 0 0 999px;
      background: transparent; cursor: pointer; white-space: nowrap;
      transition: background-color 0.15s ease, transform 0.12s ease;
    }
    .pp-main:hover, .pp-more:hover { background: rgba(255, 255, 255, 0.1); }
    .pp-main:active { transform: scale(0.97); }
    .pp-ico { width: 22px; height: 22px; display: grid; place-items: center; flex: none; }
    .pp-more {
      width: 38px; border: 0; border-left: 1px solid rgba(255, 255, 255, 0.22);
      border-radius: 0 999px 999px 0; background: transparent; cursor: pointer;
      display: grid; place-items: center;
    }
    .pp-spin { animation: pp-rotate 0.8s linear infinite; }
    @keyframes pp-rotate { to { transform: rotate(360deg); } }
    button:focus-visible, input:focus-visible { outline: 2px solid #FDBA74; outline-offset: 2px; }
    .pp-menu {
      position: absolute; right: 0; bottom: calc(100% + 10px);
      width: 236px; padding: 6px;
      border-radius: 14px; background: #fff; color: #10302C;
      box-shadow: 0 20px 40px -14px rgba(16, 48, 44, 0.4), 0 2px 8px rgba(16, 48, 44, 0.12);
    }
    .pp-menu[hidden] { display: none; }
    .pp-row {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      width: 100%; padding: 10px; border: 0; border-radius: 10px;
      background: transparent; text-align: left; cursor: pointer;
    }
    .pp-row:hover { background: #EEF6F4; }
    .pp-hint { margin: -6px 10px 6px; font-size: 12px; font-weight: 400; line-height: 1.5; color: #55706C; }
    .pp-switch {
      appearance: none; -webkit-appearance: none; flex: none;
      position: relative; width: 36px; height: 20px; margin: 0;
      border-radius: 999px; background: #C9D6D3; cursor: pointer;
      transition: background-color 0.15s ease;
    }
    .pp-switch::before {
      content: ""; position: absolute; top: 2px; left: 2px;
      width: 16px; height: 16px; border-radius: 50%; background: #fff;
      box-shadow: 0 1px 3px rgba(16, 48, 44, 0.3);
      transition: transform 0.15s ease;
    }
    .pp-switch:checked { background: #0F766E; }
    .pp-switch:checked::before { transform: translateX(16px); }
    .pp-divider { height: 1px; margin: 4px 6px; background: #E3ECEA; }
    .pp-mini {
      width: 46px; height: 46px; border: 0; border-radius: 50%;
      display: grid; place-items: center; cursor: pointer;
      background: #0F766E;
      box-shadow: 0 12px 28px -10px rgba(15, 118, 110, 0.6), 0 2px 6px rgba(16, 48, 44, 0.18);
      transition: transform 0.18s ease;
    }
    .pp-mini:hover { transform: translateY(-2px) scale(1.04); }
    .pp[data-state="error"] .pp-mini { background: #C2410C; }
    .pp[data-minimized="true"] .pp-bar, .pp[data-minimized="true"] .pp-menu { display: none; }
    .pp[data-minimized="false"] .pp-mini { display: none; }
    .pp-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @media (prefers-reduced-motion: reduce) {
      .pp-bar, .pp-main, .pp-mini, .pp-switch, .pp-switch::before { transition: none; }
      .pp-bar:hover, .pp-mini:hover { transform: none; }
    }
  `;

  const DEFAULT_LABEL = '获取图片';

  function create(handlers = {}) {
    const doc = handlers.document || document;
    let host = null;
    let els = null;
    let state = 'idle';
    let minimized = false;
    let resetTimer = null;

    function build() {
      host = doc.createElement('div');
      host.id = HOST_ID;
      // 宿主样式加 !important，防止页面的全局样式把按钮挤走或隐藏
      const hostStyle = {
        all: 'initial',
        position: 'fixed',
        right: '20px',
        bottom: '88px',
        'z-index': '2147483000',
        display: 'block',
      };
      for (const [prop, value] of Object.entries(hostStyle)) host.style.setProperty(prop, value, 'important');

      const shadow = host.attachShadow({ mode: 'open' });
      // 优先用可构造样式表（不受页面 CSP 的内联样式限制），不支持时退回 <style>
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(CSS);
        shadow.adoptedStyleSheets = [sheet];
      } catch (e) {
        const style = doc.createElement('style');
        style.textContent = CSS;
        shadow.appendChild(style);
      }

      const wrap = doc.createElement('div');
      wrap.className = 'pp';
      wrap.dataset.state = state;
      wrap.dataset.minimized = String(minimized);
      wrap.innerHTML = `
        <div class="pp-bar">
          <button class="pp-main" type="button" title="提取本页商品图片">
            <span class="pp-ico">${ICONS.logo}</span><span class="pp-text">${DEFAULT_LABEL}</span>
          </button>
          <button class="pp-more" type="button" aria-label="更多选项" aria-haspopup="true" aria-expanded="false">${ICONS.more}</button>
        </div>
        <div class="pp-menu" role="menu" hidden>
          <label class="pp-row"><span>自动滚动加载</span><input class="pp-switch" type="checkbox" role="switch" aria-label="自动滚动加载"></label>
          <p class="pp-hint">提取前先滚动到页面底部，把懒加载的详情图也找出来。</p>
          <div class="pp-divider"></div>
          <button class="pp-row pp-minimize" type="button" role="menuitem">最小化按钮</button>
        </div>
        <button class="pp-mini" type="button" aria-label="展开拾图按钮" title="拾图：获取图片"><span class="pp-ico">${ICONS.logo}</span></button>
        <div class="pp-sr" aria-live="polite"></div>`;
      shadow.appendChild(wrap);

      els = {
        wrap,
        main: wrap.querySelector('.pp-main'),
        icon: wrap.querySelector('.pp-main .pp-ico'),
        text: wrap.querySelector('.pp-text'),
        more: wrap.querySelector('.pp-more'),
        menu: wrap.querySelector('.pp-menu'),
        autoScroll: wrap.querySelector('.pp-switch'),
        minimize: wrap.querySelector('.pp-minimize'),
        mini: wrap.querySelector('.pp-mini'),
        miniIcon: wrap.querySelector('.pp-mini .pp-ico'),
        live: wrap.querySelector('.pp-sr'),
      };

      els.main.addEventListener('click', () => handlers.onExtract && handlers.onExtract());
      els.more.addEventListener('click', () => toggleMenu());
      els.autoScroll.addEventListener('change', () => {
        if (handlers.onAutoScrollChange) handlers.onAutoScrollChange(els.autoScroll.checked);
      });
      els.minimize.addEventListener('click', () => {
        toggleMenu(false);
        setMinimized(true);
        if (handlers.onMinimizeChange) handlers.onMinimizeChange(true);
      });
      els.mini.addEventListener('click', () => {
        setMinimized(false);
        if (handlers.onMinimizeChange) handlers.onMinimizeChange(false);
      });
      wrap.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') toggleMenu(false);
      });
      // 点击按钮以外的地方关闭菜单
      doc.addEventListener(
        'pointerdown',
        (event) => {
          if (host && !event.composedPath().includes(host)) toggleMenu(false);
        },
        true
      );
    }

    function toggleMenu(force) {
      if (!els) return;
      const open = typeof force === 'boolean' ? force : els.menu.hidden;
      els.menu.hidden = !open;
      els.more.setAttribute('aria-expanded', String(open));
    }

    function mount() {
      if (host && host.isConnected) return;
      // 清理插件更新前旧实例遗留的按钮
      for (const stale of doc.querySelectorAll(`#${HOST_ID}`)) stale.remove();
      if (!host) build();
      (doc.body || doc.documentElement).appendChild(host);
    }

    function unmount() {
      toggleMenu(false);
      if (host) host.remove();
    }

    /**
     * 切换状态。
     * @param {'idle'|'loading'|'success'|'error'} next
     * @param {string} [text] 按钮文字
     * @param {{ resetAfter?: number }} [opts] 多少毫秒后自动回到默认状态
     */
    function setState(next, text, opts = {}) {
      state = next;
      clearTimeout(resetTimer);
      if (!els) return;
      const label = text || DEFAULT_LABEL;
      const icon = { idle: ICONS.logo, loading: ICONS.spinner, success: ICONS.check, error: ICONS.alert }[next];
      els.wrap.dataset.state = next;
      els.icon.innerHTML = icon;
      els.miniIcon.innerHTML = next === 'idle' ? ICONS.logo : icon;
      els.text.textContent = label;
      els.main.setAttribute('aria-busy', String(next === 'loading'));
      els.main.title = next === 'loading' ? '扫描中，再次点击可停止自动滚动' : '提取本页商品图片';
      els.mini.title = `拾图：${label}`;
      els.live.textContent = next === 'idle' ? '' : label;
      if (opts.resetAfter) resetTimer = setTimeout(() => setState('idle'), opts.resetAfter);
    }

    function setMinimized(value) {
      minimized = Boolean(value);
      if (els) els.wrap.dataset.minimized = String(minimized);
    }

    function setAutoScroll(value) {
      if (els) els.autoScroll.checked = Boolean(value);
    }

    build();

    return {
      mount,
      unmount,
      setState,
      setMinimized,
      setAutoScroll,
      isMounted: () => Boolean(host && host.isConnected),
      getState: () => state,
      isMinimized: () => minimized,
    };
  }

  PicPick.widget = Object.freeze({ create, HOST_ID });
})(typeof globalThis !== 'undefined' ? globalThis : self);
