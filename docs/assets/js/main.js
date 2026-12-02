/**
 * 拾图官网交互：吸顶导航状态、移动端菜单、滚动高亮当前区块、进入视口淡入上移。
 * 原生 JavaScript，不依赖任何库；使用普通脚本而非 ES Module，双击 index.html（file://）也能运行。
 */
(function () {
  'use strict';

  // 脚本运行后才启用“淡入”初始隐藏状态，脚本加载失败时内容依然完整可见
  document.documentElement.classList.add('js');

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const header = document.querySelector('.site-header');
  const toggle = document.querySelector('.nav-toggle');
  const menu = document.getElementById('nav-menu');
  const navLinks = Array.from(document.querySelectorAll('.nav-link[data-section]'));

  /* ---------------- 吸顶导航：滚动后出现分隔线 ---------------- */

  function updateHeader() {
    header.classList.toggle('is-scrolled', window.scrollY > 8);
  }
  window.addEventListener('scroll', updateHeader, { passive: true });
  updateHeader();

  /* ---------------- 移动端汉堡菜单 ---------------- */

  function setMenuOpen(open) {
    header.classList.toggle('nav-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? '关闭菜单' : '打开菜单');
  }

  toggle.addEventListener('click', () => setMenuOpen(!header.classList.contains('nav-open')));
  menu.addEventListener('click', (event) => {
    if (event.target.closest('a')) setMenuOpen(false);
  });
  document.addEventListener('click', (event) => {
    if (header.classList.contains('nav-open') && !header.contains(event.target)) setMenuOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && header.classList.contains('nav-open')) {
      setMenuOpen(false);
      toggle.focus();
    }
  });
  // 从手机宽度切换到平板 / 桌面时收起菜单
  window.matchMedia('(min-width: 768px)').addEventListener('change', (event) => {
    if (event.matches) setMenuOpen(false);
  });

  /* ---------------- 滚动高亮当前区块 ---------------- */

  const sections = navLinks.map((link) => document.getElementById(link.dataset.section)).filter(Boolean);

  function setActive(id) {
    for (const link of navLinks) {
      const active = link.dataset.section === id;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }

  if ('IntersectionObserver' in window && sections.length) {
    const intersecting = new Map();
    const pickActive = () => {
      // 滚到页面最底部时，最后一个区块可能到不了“判定带”，直接高亮它
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom) return setActive(sections[sections.length - 1].id);
      const current = sections.find((section) => intersecting.get(section.id));
      setActive(current ? current.id : null);
    };
    // 判定带位于视口 40%～45% 高度处：区块经过这条带时视为“当前区块”
    const spy = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => intersecting.set(entry.target.id, entry.isIntersecting));
        pickActive();
      },
      { rootMargin: '-40% 0px -55% 0px' }
    );
    sections.forEach((section) => spy.observe(section));
    window.addEventListener('scroll', pickActive, { passive: true });
  }

  /* ---------------- 进入视口时淡入上移 ---------------- */

  const reveals = document.querySelectorAll('.reveal');
  if (reduceMotion || !('IntersectionObserver' in window)) {
    reveals.forEach((el) => el.classList.add('is-visible'));
  } else {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    reveals.forEach((el) => observer.observe(el));
  }
})();
