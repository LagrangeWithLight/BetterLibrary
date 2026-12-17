// ==UserScript==
// @name         BetterLibrary — 上海海洋大学图书馆增强
// @namespace    betterlibrary.shou
// @version      0.1.0
// @description  首页重构为高效仪表盘；数据库导航页清理他校残留并补充已购未列资源（含 CARSI 入口）
// @author       BetterLibrary
// @match        https://library.shou.edu.cn/*
// @match        https://wisdom.chaoxing.com/newwisdom/doordatabase/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @connect      wisdom.chaoxing.com
// @noframes
// ==/UserScript==

/*
 * Build step injects the two data constants after the markers below.
 * Do not edit BetterLibrary.user.js directly; edit this file and run
 * `node tools/build.mjs`.
 */

/* __DATA_CATALOG__ */
/* __DATA_ADDITIONS__ */

'use strict';

// ---------------------------------------------------------------------------
// Constants & selectors
// ---------------------------------------------------------------------------

const HOME_HOST = 'library.shou.edu.cn';
const DB_PAGE_HOST = 'wisdom.chaoxing.com';
const DB_PAGE_PATH = '/newwisdom/doordatabase/';
const LIST_API =
  'https://wisdom.chaoxing.com/center/doorElecresource/list.action' +
  '?wfwfid=135775&pageno=1&pagesize=1000&sort=initialasc&pageType=1';
const CARSI_WAYF = 'https://ds.carsi.edu.cn/';
const ORIGIN_KEY = 'bl-show-original';
const SETTINGS_KEY = 'bl-settings';
const OPEN_SETTINGS_KEY = 'bl-open-settings';
const FA_CSS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css';

// FontAwesome icon per top-menu link text; fallback is a generic link icon.
const ICON_MAP = {
  资源导航: 'fa-compass', 馆藏资源: 'fa-book', 数据库导航: 'fa-database',
  期刊导航: 'fa-newspaper', 书目推荐: 'fa-star', 版权公告: 'fa-copyright',
  服务指南: 'fa-circle-info', 借阅服务: 'fa-handshake', 学科服务: 'fa-graduation-cap',
  空间服务: 'fa-door-open', 图书荐购: 'fa-cart-plus', 图书捐赠: 'fa-gift',
  教材服务: 'fa-chalkboard', 教参数字化: 'fa-laptop', 海韵活动: 'fa-calendar-days',
  关于本馆: 'fa-building', 图书馆概况: 'fa-landmark', 规章制度: 'fa-scale-balanced',
  联系我们: 'fa-envelope', 图书馆通讯: 'fa-paper-plane',
};

function loadSettings() {
  try {
    return Object.assign({ mode: 'enhanced', icons: false },
      JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'));
  } catch (_) {
    return { mode: 'enhanced', icons: false };
  }
}

function saveSettings(s) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

function registerMenuCommands() {
  if (typeof GM_registerMenuCommand !== 'function') return;
  GM_registerMenuCommand('切换 增强版 ⇄ 原版', () => {
    const s = loadSettings();
    s.mode = s.mode === 'enhanced' ? 'original' : 'enhanced';
    saveSettings(s);
    sessionStorage.removeItem(ORIGIN_KEY);
    if (isHome) location.reload();
  });
  GM_registerMenuCommand('BetterLibrary 设置…', () => {
    localStorage.setItem(OPEN_SETTINGS_KEY, '1');
    if (!isHome) location.href = 'https://library.shou.edu.cn/';
    else location.reload();
  });
}

// All fragile selectors live here; if chaoxing revamps the site, edit this table.
const SELECTORS = {
  robot: '.cx-robot-wrapper, .cx-robot-trigger',
  music: 'audio#media-player-sound',
  popup: '.cover-image__popup-view.position-fixed',
  anchors: '#anchorsNav',
  deadLinkText: '怀念旧版',
  homeGrid1: '#grid1',
  homeGrid3: '#grid3',
  searchTab: '#grid1 span.changeSearch',
  searchInput: '#grid1 input.ipt',
  searchBtn: '#grid1 button.btn-search',
  quickIcons: '#grid1 .icons-list a.item',
  loginNode: '#login-div .before-login-1',
  navLinks: '.header-nav-list a',
  dbListZh: '#chlist',
  dbListEn: '#enlist',
  dbRow: 'ul.serachTab-body',
  dbJunk: 'a.campusEproxy, a.campusTrial, a.banquan20165, a.banquan35376',
  noticeItem: '.item.fl.clear',
  noticeTitle: '.title-t',
  noticeMore: 'a.more',
};

// Detect window.open calls from the original site's search handler.
let lastWindowOpenAt = 0;
(function hookWindowOpen() {
  const origOpen = window.open;
  window.open = function (...args) {
    lastWindowOpenAt = Date.now();
    return origOpen.apply(window, args);
  };
})();

const isHome =
  location.host === HOME_HOST &&
  (location.pathname === '/' || location.pathname === '/index.html');
const isDbPage =
  location.host === DB_PAGE_HOST && location.pathname.startsWith(DB_PAGE_PATH);

// Hardcoded fallback search targets (confirmed from live network capture
// 2026-12-17). Used only when proxying to the original search button fails.
const SEARCH_TABS = [
  { label: '馆藏资源', fallback: (kw) => 'https://findshou.libsp.cn/#/searchListExternal/01/' + encodeURIComponent(kw) + '/01' },
  { label: '统一检索', fallback: () => 'https://www.zhizhen.com/' },
  { label: '期刊导航', fallback: (kw) => 'https://qikan.chaoxing.com/v2/magguide/door/search?pageId=827914&wfwfid=135775&sw=' + encodeURIComponent(kw) },
  { label: '站内检索', fallback: (kw) => 'https://library.shou.edu.cn/engine2/search/searchDetail?searchId=76766&keyWord=' + encodeURIComponent(kw) + '&wfwfid=135775' },
];

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

const EVENT_ATTRS = {
  onclick: 'click', onchange: 'change', oninput: 'input', onkeydown: 'keydown',
};

function el(tag, attrs, children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (EVENT_ATTRS[k] && typeof v === 'function') node.addEventListener(EVENT_ATTRS[k], v);
      else node.setAttribute(k, v);
    }
  }
  if (children) for (const c of children) if (c) node.appendChild(c);
  return node;
}

function addStyle(css) {
  document.documentElement.appendChild(el('style', { text: css }));
}

// Map one raw API record to the compact schema (same logic as tools/extract-catalog.mjs).
function mapEntry(raw) {
  const entry = {
    id: raw.id,
    name: String(raw.name ?? '').trim(),
    pinyin: String(raw.pinyin ?? '').trim(),
    url: String(raw.openUrl ?? '').trim(),
    carsiUrl: String(raw.carsiUrl ?? '').trim(),
    lang: raw.choren === '1' ? 'en' : 'zh',
    types: String(raw.showDatatype ?? ''),
    classify: String(raw.showClassify ?? ''),
    flag: String(raw.flagname ?? ''),
    summary: String(raw.summary ?? '').trim(),
  };
  const children = (raw.childrenList ?? [])
    .map(mapEntry)
    .filter((c) => c.name);
  if (children.length) entry.children = children;
  return entry;
}

function absUrl(href) {
  if (!href) return null;
  return href.startsWith('http') ? href : 'https://' + HOME_HOST + href;
}

// Remove junk nodes (both pages): robot, music, popups, anchor nav, dead links.
function sweepJunk(root) {
  const doc = root || document;
  for (const sel of [SELECTORS.robot, SELECTORS.music, SELECTORS.popup, SELECTORS.anchors, SELECTORS.dbJunk]) {
    doc.querySelectorAll(sel).forEach((n) => n.remove());
  }
  doc.querySelectorAll('a').forEach((a) => {
    if (a.textContent.trim() === SELECTORS.deadLinkText) {
      const parent = a.closest('li') || a.parentElement;
      a.remove();
      if (parent && !parent.children.length && !parent.textContent.trim()) parent.remove();
    }
  });
}

const JUNK_SEL = [SELECTORS.robot, SELECTORS.music, SELECTORS.popup, SELECTORS.anchors].join(',') + ',' + SELECTORS.dbJunk;

function watchJunk() {
  sweepJunk();
  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches && n.matches(JUNK_SEL)) {
          n.remove();
          continue;
        }
        if (n.querySelector) {
          n.querySelectorAll(JUNK_SEL).forEach((x) => x.remove());
        }
        if (n.matches && n.matches('a') && n.textContent.trim() === SELECTORS.deadLinkText) n.remove();
      }
    }
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });
}

// ---------------------------------------------------------------------------
// Runtime catalog refresh (embedded snapshot fallback)
// ---------------------------------------------------------------------------

let catalog = CATALOG;
let catalogSource = 'snapshot';

function refreshCatalog(done) {
  if (typeof GM_xmlhttpRequest !== 'function') { done(); return; }
  GM_xmlhttpRequest({
    method: 'GET',
    url: LIST_API,
    timeout: 3000,
    onload(resp) {
      try {
        const body = JSON.parse(resp.responseText);
        if (Array.isArray(body && body.datas) && body.datas.length) {
          catalog = body.datas.map(mapEntry).filter((e) => e.name);
          catalogSource = 'live';
        }
      } catch (_) { /* keep snapshot */ }
      done();
    },
    onerror() { done(); },
    ontimeout() { done(); },
  });
}

// ---------------------------------------------------------------------------
// Homepage rebuild
// ---------------------------------------------------------------------------

const HOME_CSS = `
html.bl-rebuild body > *:not(.bl-root):not(.bl-settings-mask):not(.bl-settings-panel) { display: none !important; }
html.bl-rebuild .bl-root { display: block !important; }
/* Original widget stays display:block but zero-sized: site JS keeps working,
   nothing of the old page paints. */
html.bl-rebuild #grid1 { display: block !important; position: fixed !important; width: 1px !important; height: 1px !important; overflow: hidden !important; opacity: 0 !important; pointer-events: none !important; }
.bl-root { font-family: "Microsoft YaHei", sans-serif; color: #222; max-width: 1200px; margin: 0 auto; padding: 16px; }
.bl-topbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 2px solid #1e6ea8; }
.bl-topbar .bl-logo { font-size: 20px; font-weight: 700; color: #1e6ea8; margin-right: auto; }
.bl-topbar a, .bl-topbar .bl-login-btn { color: #1e6ea8; text-decoration: none; font-size: 14px; cursor: pointer; padding: 4px 8px; border-radius: 4px; }
.bl-topbar a:hover, .bl-topbar .bl-login-btn:hover { background: #e8f2fa; }
.bl-section { margin: 22px 0; }
.bl-section-title { font-size: 17px; font-weight: 700; margin-bottom: 10px; color: #1e6ea8; display: flex; align-items: center; gap: 8px; }
.bl-searchbox { display: flex; gap: 0; border: 2px solid #1e6ea8; border-radius: 6px; overflow: hidden; }
.bl-searchbox input { flex: 1; border: 0; outline: 0; padding: 12px 14px; font-size: 15px; }
.bl-searchbox button { border: 0; background: #1e6ea8; color: #fff; padding: 0 28px; font-size: 15px; cursor: pointer; }
.bl-tabs { display: flex; gap: 6px; margin-bottom: 8px; flex-wrap: wrap; }
.bl-tab { padding: 6px 14px; border: 1px solid #cfe0ef; border-radius: 16px; cursor: pointer; font-size: 13px; background: #fff; }
.bl-tab.bl-active { background: #1e6ea8; color: #fff; border-color: #1e6ea8; }
.bl-filterbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }
.bl-filterbar input, .bl-filterbar select { padding: 6px 10px; border: 1px solid #cfe0ef; border-radius: 4px; font-size: 13px; }
.bl-letters { display: flex; flex-wrap: wrap; gap: 3px; margin-bottom: 10px; }
.bl-letter { min-width: 24px; text-align: center; padding: 3px 5px; border: 1px solid #dde7f0; border-radius: 4px; cursor: pointer; font-size: 12px; background: #fff; }
.bl-letter.bl-active { background: #1e6ea8; color: #fff; border-color: #1e6ea8; }
.bl-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 10px; }
.bl-card { border: 1px solid #e3ebf3; border-radius: 8px; padding: 12px 14px; background: #fff; }
.bl-card:hover { border-color: #1e6ea8; }
.bl-card-name { font-size: 15px; font-weight: 700; color: #1e6ea8; text-decoration: none; word-break: break-all; }
.bl-card-name.bl-nolink { color: #666; }
.bl-badges { margin: 6px 0; display: flex; flex-wrap: wrap; gap: 5px; }
.bl-badge { font-size: 11px; padding: 2px 8px; border-radius: 10px; background: #eef4f9; color: #4a7ba6; }
.bl-badge.bl-b-carsi { background: #e6f7e9; color: #2e7d32; }
.bl-badge.bl-b-cand { background: #fff3e0; color: #e65100; }
.bl-badge.bl-b-add { background: #ede7f6; color: #5e35b1; }
.bl-card-summary { font-size: 12px; color: #888; margin-top: 6px; line-height: 1.5; }
.bl-card-btns { margin-top: 8px; display: flex; gap: 6px; }
.bl-btn { font-size: 12px; padding: 4px 12px; border-radius: 4px; border: 1px solid #1e6ea8; color: #1e6ea8; background: #fff; cursor: pointer; text-decoration: none; }
.bl-btn:hover { background: #1e6ea8; color: #fff; }
.bl-btn.bl-btn-carsi { border-color: #2e7d32; color: #2e7d32; }
.bl-btn.bl-btn-carsi:hover { background: #2e7d32; color: #fff; }
.bl-notices { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
@media (max-width: 760px) { .bl-notices { grid-template-columns: 1fr; } }
.bl-notice-col { border: 1px solid #e3ebf3; border-radius: 8px; padding: 12px 14px; }
.bl-notice-col h3 { margin: 0 0 8px; font-size: 15px; color: #1e6ea8; display: flex; justify-content: space-between; }
.bl-notice-col h3 a { font-size: 12px; font-weight: 400; color: #4a7ba6; text-decoration: none; }
.bl-notice-item { display: flex; gap: 10px; padding: 6px 0; border-bottom: 1px dashed #eef2f6; font-size: 13px; }
.bl-notice-item .bl-date { color: #999; white-space: nowrap; }
.bl-notice-item a { color: #333; text-decoration: none; }
.bl-notice-item a:hover { color: #1e6ea8; }
.bl-quick { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 10px; }
.bl-quick .bl-quick-item { border: 1px solid #e3ebf3; border-radius: 8px; padding: 12px 8px; text-align: center; cursor: pointer; font-size: 13px; background: #fff; }
.bl-quick .bl-quick-item:hover { border-color: #1e6ea8; color: #1e6ea8; }
.bl-cand-group { margin-top: 14px; }
.bl-cand-group summary { cursor: pointer; font-size: 14px; color: #e65100; }
.bl-snapshot { font-size: 12px; color: #999; font-weight: 400; }
.bl-toggle-original { position: fixed; right: 14px; bottom: 14px; z-index: 99999; background: #fff; border: 1px solid #1e6ea8; color: #1e6ea8; border-radius: 16px; padding: 6px 14px; font-size: 12px; cursor: pointer; }
`;

function buildHome() {
  const settings = loadSettings();
  const showOriginal = settings.mode === 'original';
  watchJunk();
  addStyle(HOME_CSS); // needed in both modes (restore button styling)
  if (showOriginal) {
    // Original mode: one-click restore button.
    const restore = el('button', {
      class: 'bl-toggle-original',
      text: '恢复增强版',
      onclick() {
        settings.mode = 'enhanced';
        saveSettings(settings);
        restore.remove();
        boot();
      },
    });
    document.body.appendChild(restore);
    maybeOpenSettingsPanel(settings);
    return;
  }

  document.documentElement.classList.add('bl-rebuild');

  const root = el('div', { class: 'bl-root' });
  document.body.appendChild(root);

  const toggle = el('button', {
    class: 'bl-toggle-original',
    text: '返回原版',
    onclick() {
      sessionStorage.setItem(ORIGIN_KEY, '1');
      document.documentElement.classList.remove('bl-rebuild');
      root.remove();
      // Leave a small restore button so the user can flip back without
      // closing the tab.
      const restore = el('button', {
        class: 'bl-toggle-original',
        text: '恢复增强版',
        onclick() {
          sessionStorage.removeItem(ORIGIN_KEY);
          restore.remove();
          boot();
        },
      });
      document.body.appendChild(restore);
    },
  });
  root.appendChild(toggle);

  // Wait for original page JS-rendered regions before wiring proxies.
  waitForSelector(SELECTORS.searchBtn, 10000, () => {
    buildTopbar(root, settings);
    buildSearch(root);
    buildQuick(root);
    buildNotices(root);
    refreshCatalog(() => buildCatalog(root));
    maybeOpenSettingsPanel(settings);
    // Notices may render after grid1; re-render when they appear.
    const g3 = document.querySelector(SELECTORS.homeGrid3);
    if (g3 && !g3.querySelector(SELECTORS.noticeItem)) {
      const mo = new MutationObserver(() => {
        if (document.querySelector(SELECTORS.noticeItem)) {
          mo.disconnect();
          buildNotices(root);
        }
      });
      mo.observe(g3, { childList: true, subtree: true });
    }
  });
}

function waitForSelector(sel, timeoutMs, cb) {
  const found = document.querySelector(sel);
  if (found) { cb(); return; }
  const t0 = Date.now();
  const iv = setInterval(() => {
    const n = document.querySelector(sel);
    if (n) { clearInterval(iv); cb(); }
    else if (Date.now() - t0 > timeoutMs) { clearInterval(iv); cb(); }
  }, 250);
}

function buildTopbar(root, settings) {
  const bar = el('div', { class: 'bl-topbar' });
  bar.appendChild(el('span', { class: 'bl-logo', text: '上海海洋大学图书馆' }));

  if (settings && settings.icons) {
    const link = el('link', { rel: 'stylesheet', href: FA_CSS_URL });
    document.head.appendChild(link);
  }

  // Login: the original node renders asynchronously; wait for it, then add
  // a button that proxies clicks to the original (site JS stays bound).
  const addLogin = () => {
    if (bar.querySelector('.bl-login-btn')) return;
    const loginOrig = document.querySelector(SELECTORS.loginNode);
    if (!loginOrig) return false;
    const btn = el('span', {
      class: 'bl-login-btn',
      text: loginOrig.textContent.trim() || '登录',
      onclick() { loginOrig.click(); },
    });
    // Keep the label in sync (登录 → user name after login).
    const sync = () => { btn.textContent = loginOrig.textContent.trim() || '登录'; };
    new MutationObserver(sync).observe(loginOrig, { childList: true, characterData: true, subtree: true });
    bar.insertBefore(btn, bar.firstChild.nextSibling);
    return true;
  };
  if (!addLogin()) waitForSelector(SELECTORS.loginNode, 15000, addLogin);

  // Nav links from original header, minus home/dead links.
  const skip = new Set(['首页', SELECTORS.deadLinkText]);
  const seen = new Set();
  document.querySelectorAll(SELECTORS.navLinks).forEach((a) => {
    const text = a.textContent.trim();
    const href = a.getAttribute('href');
    if (!text || skip.has(text) || seen.has(text) || !href || href === 'javascript:' || href.startsWith('javascript:')) return;
    seen.add(text);
    bar.appendChild(navItem(text, absUrl(href), settings));
  });

  // 特色资源 (grid5 direct links)
  document.querySelectorAll('#grid5 a[href^="http"]').forEach((a) => {
    const text = a.textContent.trim();
    if (!text || seen.has(text)) return;
    seen.add(text);
    bar.appendChild(navItem('特色·' + text, a.getAttribute('href'), settings));
  });

  // Settings gear opens the in-page settings panel.
  const gear = el('a', {
    href: 'javascript:;', title: 'BetterLibrary 设置',
    onclick() { openSettingsPanel(); },
  });
  if (settings && settings.icons) gear.appendChild(el('i', { class: 'fa-solid fa-gear' }));
  else gear.textContent = '⚙ 设置';
  bar.appendChild(gear);

  root.appendChild(bar);
}

function navItem(text, href, settings) {
  const a = el('a', { href, target: '_blank' });
  const iconCls = settings && settings.icons ? ICON_MAP[text.replace(/^特色·/, '')] : null;
  if (iconCls) {
    a.appendChild(el('i', { class: 'fa-solid ' + iconCls, style: 'margin-right:4px' }));
  }
  a.appendChild(document.createTextNode(text));
  return a;
}

// ---------------------------------------------------------------------------
// Settings panel (opened via gear icon or Tampermonkey menu command)
// ---------------------------------------------------------------------------

const SETTINGS_CSS = `
.bl-settings-mask { position: fixed; inset: 0; background: rgba(0,0,0,.35); z-index: 100000; }
.bl-settings-panel { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); z-index: 100001; background: #fff; border-radius: 10px; box-shadow: 0 8px 32px rgba(0,0,0,.25); padding: 20px 24px; width: 340px; max-width: 92vw; font-size: 14px; }
.bl-settings-panel h2 { margin: 0 0 14px; font-size: 16px; color: #1e6ea8; }
.bl-settings-row { display: flex; align-items: center; justify-content: space-between; padding: 9px 0; border-bottom: 1px solid #eef2f6; }
.bl-settings-row:last-of-type { border-bottom: 0; }
.bl-settings-row label { cursor: pointer; }
.bl-settings-close { margin-top: 14px; width: 100%; border: 0; background: #1e6ea8; color: #fff; border-radius: 6px; padding: 8px; font-size: 14px; cursor: pointer; }
`;

function openSettingsPanel() {
  if (document.querySelector('.bl-settings-panel')) return;
  addStyle(SETTINGS_CSS);
  const settings = loadSettings();

  const mask = el('div', { class: 'bl-settings-mask', onclick() { close(); } });
  const panel = el('div', { class: 'bl-settings-panel' });
  panel.appendChild(el('h2', { text: 'BetterLibrary 设置' }));

  const modeRow = el('div', { class: 'bl-settings-row' });
  modeRow.appendChild(el('label', {}, [
    el('input', {
      type: 'checkbox',
      checked: settings.mode === 'enhanced',
      onchange(e) {
        settings.mode = e.target.checked ? 'enhanced' : 'original';
        saveSettings(settings);
        sessionStorage.removeItem(ORIGIN_KEY);
        close();
        if (isHome) location.reload();
      },
    }),
    document.createTextNode(' 增强版首页（取消则使用原版）'),
  ]));
  panel.appendChild(modeRow);

  const iconRow = el('div', { class: 'bl-settings-row' });
  iconRow.appendChild(el('label', {}, [
    el('input', {
      type: 'checkbox',
      checked: !!settings.icons,
      onchange(e) {
        settings.icons = e.target.checked;
        saveSettings(settings);
        close();
        if (isHome) location.reload();
      },
    }),
    document.createTextNode(' 顶栏菜单显示 FontAwesome 图标'),
  ]));
  panel.appendChild(iconRow);

  panel.appendChild(el('button', { class: 'bl-settings-close', text: '关闭', onclick() { close(); } }));

  function close() {
    mask.remove();
    panel.remove();
  }
  document.body.appendChild(mask);
  document.body.appendChild(panel);
}

function maybeOpenSettingsPanel() {
  if (localStorage.getItem(OPEN_SETTINGS_KEY) !== '1') return;
  localStorage.removeItem(OPEN_SETTINGS_KEY);
  openSettingsPanel();
}

function buildSearch(root) {
  const section = el('div', { class: 'bl-section' });
  let activeIdx = 0;

  const tabs = el('div', { class: 'bl-tabs' });
  const tabEls = SEARCH_TABS.map((t, i) => {
    const node = el('div', {
      class: 'bl-tab' + (i === 0 ? ' bl-active' : ''),
      text: t.label,
      onclick() {
        activeIdx = i;
        tabEls.forEach((x, j) => x.classList.toggle('bl-active', j === i));
        // Mirror the tab switch on the original widget so its state stays in sync.
        const orig = document.querySelector(SELECTORS.searchTab + '[data-index="' + i + '"]');
        if (orig) orig.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      },
    });
    tabs.appendChild(node);
    return node;
  });

  const input = el('input', { type: 'text', placeholder: '请输入搜索内容…' });
  const submit = () => {
    const kw = input.value.trim();
    if (!kw) return;
    // Proxy: drive the original input + button (keeps chaoxing stats/appId behavior).
    const origInput = document.querySelector(SELECTORS.searchInput);
    const origBtn = document.querySelector(SELECTORS.searchBtn);
    if (origInput && origBtn) {
      const before = lastWindowOpenAt;
      origInput.value = kw;
      origInput.dispatchEvent(new Event('input', { bubbles: true }));
      // jQuery handler is delegated on an ancestor; a bubbling MouseEvent is
      // required (.click() does not reliably reach delegated handlers here).
      origBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      // If the original handler opened nothing within 2.5s, use the fallback URL.
      setTimeout(() => {
        if (lastWindowOpenAt === before) {
          window.open(SEARCH_TABS[activeIdx].fallback(kw), '_blank');
        }
      }, 2500);
    } else {
      window.open(SEARCH_TABS[activeIdx].fallback(kw), '_blank');
    }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  const btn = el('button', { text: '搜索', onclick: submit });

  section.appendChild(tabs);
  section.appendChild(el('div', { class: 'bl-searchbox' }, [input, btn]));
  root.appendChild(section);
}

function buildQuick(root) {
  const origIcons = [...document.querySelectorAll(SELECTORS.quickIcons)];
  if (!origIcons.length) return;
  const section = el('div', { class: 'bl-section' });
  section.appendChild(el('div', { class: 'bl-section-title', text: '快捷服务' }));
  const grid = el('div', { class: 'bl-quick' });
  origIcons.forEach((orig) => {
    const name = orig.querySelector('.item-name')?.textContent.trim();
    if (!name) return;
    grid.appendChild(el('div', {
      class: 'bl-quick-item',
      text: name,
      onclick() { orig.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); },
    }));
  });
  section.appendChild(grid);
  root.appendChild(section);
}

function buildNotices(root) {
  const g3 = document.querySelector(SELECTORS.homeGrid3);
  if (!g3) return;
  const groups = [...g3.querySelectorAll('.grid-stack-item')]
    .map((gs) => {
      const titleEl = gs.querySelector(SELECTORS.noticeTitle);
      const items = [...gs.querySelectorAll(SELECTORS.noticeItem)].slice(0, 5).map((it) => ({
        day: it.querySelector('.time-box .day')?.textContent.trim() || '',
        month: it.querySelector('.time-box .month')?.textContent.trim() || '',
        title: it.querySelector('a')?.textContent.trim() || '',
        url: it.getAttribute('data-url'),
      })).filter((x) => x.title);
      const more = gs.querySelector(SELECTORS.noticeMore);
      return { title: titleEl ? titleEl.textContent.trim() : null, items, more: more ? more.getAttribute('data-href') : null };
    })
    .filter((g) => g.title && g.items.length);
  if (!groups.length) return;

  let section = root.querySelector('.bl-notices-section');
  if (!section) {
    section = el('div', { class: 'bl-section bl-notices-section' });
    section.appendChild(el('div', { class: 'bl-section-title', text: '新闻公告' }));
    // Insert before quick services if present, else append.
    const quick = root.querySelector('.bl-quick')?.closest('.bl-section');
    if (quick) root.insertBefore(section, quick);
    else root.appendChild(section);
  }
  const wrap = el('div', { class: 'bl-notices' });
  groups.forEach((g) => {
    const col = el('div', { class: 'bl-notice-col' });
    const h3 = el('h3', { text: g.title });
    if (g.more) h3.appendChild(el('a', { href: absUrl(g.more), target: '_blank', text: '更多 ›' }));
    col.appendChild(h3);
    g.items.forEach((it) => {
      const href = absUrl(it.url);
      const titleNode = href
        ? el('a', { href, target: '_blank', text: it.title })
        : el('span', { text: it.title });
      col.appendChild(el('div', { class: 'bl-notice-item' }, [
        el('span', { class: 'bl-date', text: it.month + '-' + it.day }),
        titleNode,
      ]));
    });
    wrap.appendChild(col);
  });
  const old = section.querySelector('.bl-notices');
  if (old) old.remove();
  section.appendChild(wrap);
}

function buildCatalog(root) {
  let section = root.querySelector('.bl-catalog-section');
  if (!section) {
    section = el('div', { class: 'bl-section bl-catalog-section' });
    const notices = root.querySelector('.bl-notices-section');
    if (notices) root.insertBefore(section, notices);
    else root.appendChild(section);
  }
  section.innerHTML = '';

  // Merge additions into catalog entries.
  const verifiedAdds = ADDITIONS.filter((a) => a.status === 'verified')
    .map((a) => ({ ...a, _add: true }));
  const candidates = ADDITIONS.filter((a) => a.status === 'candidate');
  const all = [...catalog, ...verifiedAdds];

  const titleRow = el('div', { class: 'bl-section-title' });
  titleRow.appendChild(el('span', { text: '数据库目录（' + all.length + '）' }));
  if (catalogSource === 'snapshot') {
    titleRow.appendChild(el('span', { class: 'bl-snapshot', text: '快照 ' + SNAPSHOT_DATE }));
  }
  section.appendChild(titleRow);

  // Filter state
  const state = { lang: 'all', letter: '', type: '', q: '' };

  const filterbar = el('div', { class: 'bl-filterbar' });
  const searchInput = el('input', { type: 'text', placeholder: '搜索数据库名称 / 拼音…', style: 'min-width:220px' });
  searchInput.addEventListener('input', () => { state.q = searchInput.value.trim().toLowerCase(); render(); });
  filterbar.appendChild(searchInput);

  const typeSel = el('select');
  typeSel.appendChild(el('option', { value: '', text: '全部类型' }));
  const types = new Set();
  all.forEach((e) => String(e.types || '').split(/[,，]/).forEach((t) => { if (t.trim()) types.add(t.trim()); }));
  [...types].sort().forEach((t) => typeSel.appendChild(el('option', { value: t, text: t })));
  typeSel.addEventListener('change', () => { state.type = typeSel.value; render(); });
  filterbar.appendChild(typeSel);
  section.appendChild(filterbar);

  // Language tabs
  const langTabs = el('div', { class: 'bl-tabs' });
  const langDefs = [['all', '全部'], ['zh', '中文'], ['en', '外文']];
  const langEls = langDefs.map(([val, label]) => el('div', {
    class: 'bl-tab' + (val === 'all' ? ' bl-active' : ''),
    text: label,
    onclick() {
      state.lang = val;
      langEls.forEach((x, i) => x.classList.toggle('bl-active', langDefs[i][0] === val));
      render();
    },
  }));
  langEls.forEach((x) => langTabs.appendChild(x));
  section.appendChild(langTabs);

  // Letter filter (from pinyin first letter)
  const letters = el('div', { class: 'bl-letters' });
  const letterSet = new Set(['#']);
  all.forEach((e) => {
    const c = (e.pinyin || e.name || '?').charAt(0).toUpperCase();
    letterSet.add(/[A-Z]/.test(c) ? c : '#');
  });
  const letterEls = {};
  [...letterSet].sort().forEach((L) => {
    const node = el('div', { class: 'bl-letter', text: L, onclick() {
      state.letter = state.letter === L ? '' : L;
      Object.values(letterEls).forEach((x) => x.classList.remove('bl-active'));
      if (state.letter) node.classList.add('bl-active');
      render();
    } });
    letterEls[L] = node;
    letters.appendChild(node);
  });
  section.appendChild(letters);

  const cards = el('div', { class: 'bl-cards' });
  section.appendChild(cards);

  // Candidate (待验证) collapsible group
  const candGroup = el('details', { class: 'bl-cand-group' });
  candGroup.appendChild(el('summary', { text: '待验证补充资源（' + candidates.length + '）— 馆方目录未列，机构权限待实测' }));
  const candCards = el('div', { class: 'bl-cards', style: 'margin-top:10px' });
  candGroup.appendChild(candCards);
  section.appendChild(candGroup);

  function entryCard(e) {
    const isAdd = !!e._add;
    const typesArr = Array.isArray(e.types) ? e.types : String(e.types || '').split(/[,，]/).map((t) => t.trim()).filter(Boolean);
    const badges = el('div', { class: 'bl-badges' });
    typesArr.slice(0, 3).forEach((t) => badges.appendChild(el('span', { class: 'bl-badge', text: t })));
    if (e.classify) badges.appendChild(el('span', { class: 'bl-badge', text: e.classify }));
    if (isAdd) badges.appendChild(el('span', { class: 'bl-badge bl-b-add', text: '补充' }));
    if (e.carsiUrl || (isAdd && e.carsiSp)) badges.appendChild(el('span', { class: 'bl-badge bl-b-carsi', text: 'CARSI' }));

    const nameAttrs = e.url
      ? { class: 'bl-card-name', href: e.url, target: '_blank', text: e.name }
      : { class: 'bl-card-name bl-nolink', text: e.name + (e.note ? '（' + e.note + '）' : '') };
    const card = el('div', { class: 'bl-card' }, [
      el('a', nameAttrs),
      badges,
    ]);
    if (e.summary) {
      const s = e.summary.length > 90 ? e.summary.slice(0, 90) + '…' : e.summary;
      card.appendChild(el('div', { class: 'bl-card-summary', text: s }));
    }
    const btns = el('div', { class: 'bl-card-btns' });
    if (e.url) btns.appendChild(el('a', { class: 'bl-btn', href: e.url, target: '_blank', text: '访问' }));
    if (e.carsiUrl) {
      btns.appendChild(el('a', { class: 'bl-btn bl-btn-carsi', href: e.carsiUrl, target: '_blank', text: 'CARSI' }));
    } else if (isAdd && e.carsiSp) {
      btns.appendChild(el('a', {
        class: 'bl-btn bl-btn-carsi', href: CARSI_WAYF, target: '_blank',
        text: 'CARSI', title: 'CARSI 统一认证入口（校外）；SP 直达链接待验证',
      }));
    }
    if (btns.children.length) card.appendChild(btns);
    return card;
  }

  function render() {
    cards.innerHTML = '';
    const q = state.q;
    const list = all.filter((e) => {
      if (state.lang !== 'all' && e.lang !== state.lang) return false;
      if (state.type && !String(e.types || '').includes(state.type)) return false;
      if (state.letter) {
        const c = (e.pinyin || e.name || '?').charAt(0).toUpperCase();
        const L = /[A-Z]/.test(c) ? c : '#';
        if (L !== state.letter) return false;
      }
      if (q) {
        const hay = (e.name + ' ' + e.pinyin + ' ' + (e.nameEn || '')).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    list.forEach((e) => cards.appendChild(entryCard(e)));
    if (!list.length) cards.appendChild(el('div', { text: '无匹配条目', style: 'color:#999;font-size:13px' }));
  }

  function renderCandidates() {
    candCards.innerHTML = '';
    candidates.forEach((e) => {
      const card = entryCard({ ...e, _add: true });
      card.appendChild(el('span', { class: 'bl-badge bl-b-cand', text: '待验证', style: 'margin-top:6px' }));
      candCards.appendChild(card);
    });
  }

  render();
  renderCandidates();
}

// ---------------------------------------------------------------------------
// Database navigation page
// ---------------------------------------------------------------------------

const DB_CSS = `
.bl-banner { background: #ede7f6; border: 1px solid #b39ddb; color: #4527a0; border-radius: 6px; padding: 10px 14px; margin: 10px 0; font-size: 13px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.bl-banner button { border: 1px solid #5e35b1; background: #fff; color: #5e35b1; border-radius: 4px; padding: 3px 10px; font-size: 12px; cursor: pointer; }
ul.serachTab-body.bl-add-row { border-top: 1px dashed #b39ddb; }
.bl-add-badge { display: inline-block; font-size: 11px; padding: 1px 7px; border-radius: 9px; background: #ede7f6; color: #5e35b1; margin-left: 6px; }
.bl-add-badge.bl-cand { background: #fff3e0; color: #e65100; }
`;

function runDbPage() {
  addStyle(DB_CSS);
  sweepJunk();
  watchJunk();
  // The page re-renders header widgets after our sweep; keep sweeping.
  const junkIv = setInterval(sweepJunk, 1000);
  setTimeout(() => clearInterval(junkIv), 30000);

  // Wait for the catalog list to render (async via list.action), then enhance.
  waitForRows(() => {
    refreshCatalog(() => {
      insertDbGear();
      injectAdditions(); // idempotent; needed when user flips to original mode
      insertBanner();
      if (loadSettings().mode === 'original') return; // 原版模式：仅清理+注入，不重构
      rebuildDbPage();
    });
  });
}

// ---------------------------------------------------------------------------
// Database page enhanced mode (rebuild)
// ---------------------------------------------------------------------------

const DB_REBUILD_CSS = `
html.bl-db-rebuild body > *:not(.bl-db-root):not(.bl-settings-mask):not(.bl-settings-panel) { display: none !important; }
.bl-db-root { font-family: "Microsoft YaHei", sans-serif; color: #222; max-width: 1200px; margin: 0 auto; padding: 16px; }
.bl-db-topbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 0; border-bottom: 2px solid #1e6ea8; margin-bottom: 16px; }
.bl-db-topbar .bl-db-logo { font-size: 20px; font-weight: 700; color: #1e6ea8; margin-right: auto; }
.bl-db-topbar a, .bl-db-topbar .bl-db-gear { color: #1e6ea8; text-decoration: none; font-size: 14px; cursor: pointer; padding: 4px 8px; border-radius: 4px; }
.bl-db-topbar a:hover, .bl-db-topbar .bl-db-gear:hover { background: #e8f2fa; }
.bl-db-stats { font-size: 13px; color: #666; margin-bottom: 12px; }
.bl-db-searchbox { display: flex; border: 2px solid #1e6ea8; border-radius: 6px; overflow: hidden; margin-bottom: 12px; max-width: 480px; }
.bl-db-searchbox input { flex: 1; border: 0; outline: 0; padding: 10px 14px; font-size: 14px; }
.bl-db-filterbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }
.bl-db-filterbar input, .bl-db-filterbar select { padding: 6px 10px; border: 1px solid #cfe0ef; border-radius: 4px; font-size: 13px; }
.bl-db-tabs { display: flex; gap: 6px; margin-bottom: 12px; flex-wrap: wrap; }
.bl-db-letters { display: flex; flex-wrap: wrap; gap: 3px; margin-bottom: 12px; }
.bl-db-letter { min-width: 24px; text-align: center; padding: 3px 5px; border: 1px solid #dde7f0; border-radius: 4px; cursor: pointer; font-size: 12px; background: #fff; }
.bl-db-letter.bl-active { background: #1e6ea8; color: #fff; border-color: #1e6ea8; }
.bl-db-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 10px; }
.bl-db-card { border: 1px solid #e3ebf3; border-radius: 8px; padding: 12px 14px; background: #fff; }
.bl-db-card:hover { border-color: #1e6ea8; }
.bl-db-card-name { font-size: 15px; font-weight: 700; color: #1e6ea8; text-decoration: none; word-break: break-all; }
.bl-db-badges { margin: 6px 0; display: flex; flex-wrap: wrap; gap: 5px; }
.bl-db-badge { font-size: 11px; padding: 2px 8px; border-radius: 10px; background: #eef4f9; color: #4a7ba6; }
.bl-db-badge.bl-b-carsi { background: #e6f7e9; color: #2e7d32; }
.bl-db-badge.bl-b-cand { background: #fff3e0; color: #e65100; }
.bl-db-badge.bl-b-add { background: #ede7f6; color: #5e35b1; }
.bl-db-card-summary { font-size: 12px; color: #888; margin-top: 6px; line-height: 1.5; }
.bl-db-card-btns { margin-top: 8px; display: flex; gap: 6px; }
.bl-db-btn { font-size: 12px; padding: 4px 12px; border-radius: 4px; border: 1px solid #1e6ea8; color: #1e6ea8; background: #fff; cursor: pointer; text-decoration: none; }
.bl-db-btn:hover { background: #1e6ea8; color: #fff; }
.bl-db-btn.bl-btn-carsi { border-color: #2e7d32; color: #2e7d32; }
.bl-db-btn.bl-btn-carsi:hover { background: #2e7d32; color: #fff; }
.bl-db-cand-group { margin-top: 16px; }
.bl-db-cand-group summary { cursor: pointer; font-size: 14px; color: #e65100; }
.bl-db-snapshot { font-size: 12px; color: #999; font-weight: 400; }
`;

function insertDbGear() {
  // Gear button on the original DB page header (top-right area).
  if (document.querySelector('.bl-db-gear')) return;
  const settings = loadSettings();
  const gear = el('a', {
    class: 'bl-db-gear', title: 'BetterLibrary 设置',
    href: 'javascript:;',
    onclick() { openSettingsPanel(); },
  });
  if (settings.icons) {
    const link = el('link', { rel: 'stylesheet', href: FA_CSS_URL });
    document.head.appendChild(link);
    gear.appendChild(el('i', { class: 'fa-solid fa-gear' }));
  } else {
    gear.textContent = '⚙ 设置';
  }
  const host = document.querySelector('.dataSearch') || document.querySelector('#listtablehtml');
  if (host) host.appendChild(gear);
}

function rebuildDbPage() {
  if (document.querySelector('.bl-db-root')) return;
  document.documentElement.classList.add('bl-db-rebuild');
  addStyle(DB_REBUILD_CSS);
  // Hide the original list containers (they stay in DOM; site JS keeps working).
  addStyle('#chcontainer, #encontainer { display: none !important; }');

  const root = el('div', { class: 'bl-db-root' });
  document.body.appendChild(root);

  // Topbar: back to library home + original page link + gear.
  const bar = el('div', { class: 'bl-db-topbar' });
  bar.appendChild(el('span', { class: 'bl-db-logo', text: '数据库导航' }));
  bar.appendChild(el('a', { href: 'https://library.shou.edu.cn/', text: '← 返回首页' }));
  bar.appendChild(el('a', {
    href: location.href, text: '原版页面', title: '在新标签打开原页面',
    onclick(e) { e.preventDefault(); window.open(location.href, '_blank'); },
  }));
  const gear = el('a', { class: 'bl-db-gear', title: 'BetterLibrary 设置', href: 'javascript:;', onclick() { openSettingsPanel(); } });
  if (loadSettings().icons) gear.appendChild(el('i', { class: 'fa-solid fa-gear' }));
  else gear.textContent = '⚙ 设置';
  bar.appendChild(gear);
  root.appendChild(bar);

  buildDbCatalog(root);

  const toggle = el('button', {
    class: 'bl-toggle-original', text: '返回原版',
    onclick() {
      const s = loadSettings();
      s.mode = 'original';
      saveSettings(s);
      document.documentElement.classList.remove('bl-db-rebuild');
      root.remove();
      const restore = el('button', {
        class: 'bl-toggle-original', text: '恢复增强版',
        onclick() {
          s.mode = 'enhanced';
          saveSettings(s);
          restore.remove();
          location.reload();
        },
      });
      document.body.appendChild(restore);
      // In original mode the original lists must be visible again, with
      // addition rows injected (they were absent while the rebuild was active).
      const styleTags = document.querySelectorAll('style');
      styleTags.forEach((st) => {
        if (st.textContent.includes('#chcontainer, #encontainer')) st.remove();
      });
      injectAdditions();
    },
  });
  root.appendChild(toggle);
}

function buildDbCatalog(root) {
  const verifiedAdds = ADDITIONS.filter((a) => a.status === 'verified');
  const candidates = ADDITIONS.filter((a) => a.status === 'candidate');
  const all = [
    ...catalog.map((e) => ({ ...e, _src: 'official' })),
    ...verifiedAdds.map((a) => ({
      id: null, name: a.name, pinyin: '', url: a.url || '', carsiUrl: '',
      lang: a.lang, types: (a.types || []).join(','), classify: '', flag: '',
      summary: a.note || '', _add: true, carsiSp: a.carsiSp,
    })),
  ];

  const titleRow = el('div', { class: 'bl-section-title', style: 'font-size:17px;font-weight:700;margin-bottom:10px;color:#1e6ea8;display:flex;align-items:center;gap:8px' });
  titleRow.appendChild(el('span', { text: '全部数据库（' + all.length + '）' }));
  if (catalogSource === 'snapshot') {
    titleRow.appendChild(el('span', { class: 'bl-db-snapshot', text: '快照 ' + SNAPSHOT_DATE }));
  }
  root.appendChild(titleRow);

  const state = { lang: 'all', letter: '', type: '', q: '' };

  const searchbox = el('div', { class: 'bl-db-searchbox' });
  const searchInput = el('input', { type: 'text', placeholder: '搜索数据库名称 / 拼音…' });
  searchInput.addEventListener('input', () => { state.q = searchInput.value.trim().toLowerCase(); render(); });
  searchbox.appendChild(searchInput);
  root.appendChild(searchbox);

  const filterbar = el('div', { class: 'bl-db-filterbar' });
  const typeSel = el('select');
  typeSel.appendChild(el('option', { value: '', text: '全部类型' }));
  const types = new Set();
  all.forEach((e) => String(e.types || '').split(/[,，]/).forEach((t) => { if (t.trim()) types.add(t.trim()); }));
  [...types].sort().forEach((t) => typeSel.appendChild(el('option', { value: t, text: t })));
  typeSel.addEventListener('change', () => { state.type = typeSel.value; render(); });
  filterbar.appendChild(typeSel);
  root.appendChild(filterbar);

  const langTabs = el('div', { class: 'bl-db-tabs' });
  const langDefs = [['all', '全部'], ['zh', '中文'], ['en', '外文']];
  const langEls = langDefs.map(([val, label]) => el('div', {
    class: 'bl-tab' + (val === 'all' ? ' bl-active' : ''), text: label,
    onclick() {
      state.lang = val;
      langEls.forEach((x, i) => x.classList.toggle('bl-active', langDefs[i][0] === val));
      render();
    },
  }));
  langEls.forEach((x) => langTabs.appendChild(x));
  root.appendChild(langTabs);

  const letters = el('div', { class: 'bl-db-letters' });
  const letterSet = new Set(['#']);
  all.forEach((e) => {
    const c = (e.pinyin || e.name || '?').charAt(0).toUpperCase();
    letterSet.add(/[A-Z]/.test(c) ? c : '#');
  });
  [...letterSet].sort().forEach((L) => {
    const node = el('div', { class: 'bl-db-letter', text: L, onclick() {
      state.letter = state.letter === L ? '' : L;
      letters.querySelectorAll('.bl-db-letter').forEach((x) => x.classList.remove('bl-active'));
      if (state.letter) node.classList.add('bl-active');
      render();
    } });
    letters.appendChild(node);
  });
  root.appendChild(letters);

  const cards = el('div', { class: 'bl-db-cards' });
  root.appendChild(cards);

  const candGroup = el('details', { class: 'bl-db-cand-group' });
  candGroup.appendChild(el('summary', { text: '待验证补充资源（' + candidates.length + '）— 馆方目录未列，机构权限待实测' }));
  const candCards = el('div', { class: 'bl-db-cards', style: 'margin-top:10px' });
  candGroup.appendChild(candCards);
  root.appendChild(candGroup);

  function entryCard(e) {
    const isAdd = !!e._add;
    const typesArr = String(e.types || '').split(/[,，]/).map((t) => t.trim()).filter(Boolean);
    const badges = el('div', { class: 'bl-db-badges' });
    typesArr.slice(0, 3).forEach((t) => badges.appendChild(el('span', { class: 'bl-db-badge', text: t })));
    if (e.classify) badges.appendChild(el('span', { class: 'bl-db-badge', text: e.classify }));
    if (isAdd) badges.appendChild(el('span', { class: 'bl-db-badge bl-b-add', text: '补充' }));
    if (e.carsiUrl || (isAdd && e.carsiSp)) badges.appendChild(el('span', { class: 'bl-db-badge bl-b-carsi', text: 'CARSI' }));

    const nameAttrs = e.url
      ? { class: 'bl-db-card-name', href: e.url, target: '_blank', text: e.name }
      : { class: 'bl-db-card-name', text: e.name, style: 'color:#666' };
    const card = el('div', { class: 'bl-db-card' }, [el('a', nameAttrs), badges]);
    if (e.summary) {
      const s = e.summary.length > 90 ? e.summary.slice(0, 90) + '…' : e.summary;
      card.appendChild(el('div', { class: 'bl-db-card-summary', text: s }));
    }
    const btns = el('div', { class: 'bl-db-card-btns' });
    if (e.url) btns.appendChild(el('a', { class: 'bl-db-btn', href: e.url, target: '_blank', text: '访问' }));
    if (e.carsiUrl) {
      btns.appendChild(el('a', { class: 'bl-db-btn bl-btn-carsi', href: e.carsiUrl, target: '_blank', text: 'CARSI' }));
    } else if (isAdd && e.carsiSp) {
      btns.appendChild(el('a', { class: 'bl-db-btn bl-btn-carsi', href: CARSI_WAYF, target: '_blank', text: 'CARSI', title: 'CARSI 统一认证入口（校外）' }));
    }
    if (btns.children.length) card.appendChild(btns);
    return card;
  }

  function render() {
    cards.innerHTML = '';
    const list = all.filter((e) => {
      if (state.lang !== 'all' && e.lang !== state.lang) return false;
      if (state.type && !String(e.types || '').includes(state.type)) return false;
      if (state.letter) {
        const c = (e.pinyin || e.name || '?').charAt(0).toUpperCase();
        const L = /[A-Z]/.test(c) ? c : '#';
        if (L !== state.letter) return false;
      }
      if (state.q) {
        const hay = (e.name + ' ' + e.pinyin + ' ' + (e.nameEn || '')).toLowerCase();
        if (!hay.includes(state.q)) return false;
      }
      return true;
    });
    list.forEach((e) => cards.appendChild(entryCard(e)));
    if (!list.length) cards.appendChild(el('div', { text: '无匹配条目', style: 'color:#999;font-size:13px' }));
  }

  candidates.forEach((a) => {
    const card = entryCard({
      id: null, name: a.name, pinyin: '', url: a.url || '', carsiUrl: '',
      lang: a.lang, types: (a.types || []).join(','), classify: '', flag: '',
      summary: a.note || '', _add: true, carsiSp: a.carsiSp,
    });
    card.appendChild(el('span', { class: 'bl-db-badge bl-b-cand', text: '待验证', style: 'margin-top:6px' }));
    candCards.appendChild(card);
  });

  render();
}

function waitForRows(cb) {
  const zh = document.querySelector(SELECTORS.dbListZh);
  if (zh && zh.querySelector(SELECTORS.dbRow)) { cb(); return; }
  let fired = false;
  const finish = () => { if (!fired) { fired = true; mo.disconnect(); clearTimeout(to); cb(); } };
  const mo = new MutationObserver(() => {
    const z = document.querySelector(SELECTORS.dbListZh);
    if (z && z.querySelector(SELECTORS.dbRow)) finish();
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  const to = setTimeout(finish, 5000);
}

function makeAddRow(add, num) {
  const typesText = (add.types || []).join(', ');
  const url = add.url || '';
  const badges = [];
  badges.push(el('span', { class: 'bl-add-badge', text: '补充' }));
  if (add.status === 'candidate') badges.push(el('span', { class: 'bl-add-badge bl-cand', text: '待验证' }));

  const titleLink = el('a', {
    title: add.name + (add.note ? '（' + add.note + '）' : ''),
    target: '_blank',
    href: url || 'javascript:;',
    text: add.name,
  });
  badges.forEach((b) => titleLink.appendChild(b));

  const tr4 = el('li', { class: 'tr4' });
  if (url) {
    tr4.appendChild(el('span', {
      class: 'bluebgBtn', text: '公网',
      onclick() { window.open(url, '_blank'); },
    }));
  }
  if (add.carsiSp) {
    tr4.appendChild(el('span', {
      class: 'redbgBtn', text: 'CARSI',
      title: 'CARSI 统一认证入口（校外）',
      onclick() { window.open(CARSI_WAYF, '_blank'); },
    }));
  }

  return el('li', {}, [
    el('ul', { class: 'serachTab-ul serachTab-body bl-add-row' }, [
      el('li', { class: 'tr0' }),
      el('li', { class: 'tr1', text: String(num) }),
      el('li', { class: 'dataTit tr2' }, [titleLink]),
      el('li', { class: 'tr3 showDataType', title: typesText, text: typesText }),
      tr4,
    ]),
  ]);
}

function injectAdditions() {
  const lists = {
    zh: document.querySelector(SELECTORS.dbListZh),
    en: document.querySelector(SELECTORS.dbListEn),
  };
  for (const add of ADDITIONS) {
    const target = lists[add.lang] || lists.zh;
    if (!target) continue;
    // Idempotent: skip if a row for this addition already exists.
    if ([...target.querySelectorAll('ul.serachTab-body.bl-add-row')]
      .some((row) => row.textContent.includes(add.name))) continue;
    const existing = [...target.querySelectorAll(SELECTORS.dbRow + ' li.tr1')]
      .map((n) => parseInt(n.textContent.trim(), 10))
      .filter((n) => !isNaN(n));
    const next = (existing.length ? Math.max(...existing) : 0) + 1;
    target.appendChild(makeAddRow(add, next));
  }
}

function insertBanner() {
  if (document.querySelector('.bl-banner')) return;
  const verified = ADDITIONS.filter((a) => a.status === 'verified').length;
  const cand = ADDITIONS.length - verified;
  const banner = el('div', { class: 'bl-banner' });
  banner.appendChild(el('span', {
    text: '本页含 ' + ADDITIONS.length + ' 条补充资源（馆方目录未列）：已验证 ' + verified + ' 条，待验证 ' + cand + ' 条。补充行不参与上方搜索/筛选。',
  }));
  if (cand > 0) {
    let hidden = false;
    banner.appendChild(el('button', {
      text: '隐藏待验证',
      onclick(e) {
        hidden = !hidden;
        document.querySelectorAll('ul.serachTab-body.bl-add-row').forEach((row) => {
          if (row.querySelector('.bl-cand')) row.style.display = hidden ? 'none' : '';
        });
        e.target.textContent = hidden ? '显示待验证' : '隐藏待验证';
      },
    }));
  }
  const listtable = document.querySelector('#listtablehtml');
  if (listtable) listtable.insertBefore(banner, listtable.firstChild);
  else document.body.insertBefore(banner, document.body.firstChild);
}

// ---------------------------------------------------------------------------
// Page dispatch
// ---------------------------------------------------------------------------

function boot() {
  registerMenuCommands();
  if (isHome) buildHome();
  else if (isDbPage) runDbPage();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}