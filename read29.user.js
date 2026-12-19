// ==UserScript==
// @name         阅读翻页 · 29 分钟
// @namespace    local.read29
// @version      1.3.0
// @description  在本地累计阅读页打开时间（含后台），每隔 29 分钟自动点击下一页。
// @match        https://hd.yjsexam.com/*
// @run-at       document-end
// @noframes
// @grant        none
// @homepageURL  https://github.com/H02n9y9r/read29
// @updateURL    https://raw.githubusercontent.com/H02n9y9r/read29/main/read29.meta.js
// @downloadURL  https://raw.githubusercontent.com/H02n9y9r/read29/main/read29.user.js
// ==/UserScript==

(() => {
  'use strict';
  if (window !== window.top || location.origin !== 'https://hd.yjsexam.com:7935') return;
  const root = document.documentElement;
  if (root.hasAttribute('data-read29')) return;
  root.setAttribute('data-read29', '');

  const duration = 29 * 60 * 1000;
  const totalKey = 'read29.elapsed.v2';
  let book = '';
  let deadline = 0;
  let timer;
  let totalMs = 0;
  let readingSince = null;
  let canSave = true;
  let bookOpenedAt = 0;
  let firstScroll = null;
  let lastReport = null;

  const pad = value => String(value).padStart(2, '0');
  function formatTime(seconds, withHours = false) {
    const mmss = `${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
    return withHours ? `${pad(Math.floor(seconds / 3600))}:${mmss}` : mmss;
  }

  function parseTime(raw) {
    let saved;
    try { saved = JSON.parse(raw); } catch { return null; }
    return Number.isSafeInteger(saved?.total) && saved.total >= 0 &&
      Number.isSafeInteger(saved.through) && saved.through >= 0 ? saved : null;
  }

  function savedTime() {
    const saved = parseTime(localStorage.getItem(totalKey));
    if (saved) return saved;
    const old = Number(localStorage.getItem('read29.totalMilliseconds.v1'));
    return { total: Number.isSafeInteger(old) && old >= 0 ? old : 0, through: 0 };
  }

  // 使用可跨标签页比较的时间戳，后台回调延迟时按实际间隔结算。
  function trackReading() {
    const now = Math.floor(performance.timeOrigin + performance.now());
    const since = readingSince ?? now;
    totalMs += Math.max(0, now - since);
    if (canSave) {
      try {
        const saved = savedTime();
        // 其他阅读页已记录的区间只算一次，保留本页后台期间尚未写入的时间。
        // 若本轮回调的时间戳早于另一个标签页的记录，等本页追上再合并。
        if (readingSince === null || saved.through <= now) {
          const extra = Math.max(0, now - Math.max(since, saved.through));
          totalMs = Math.max(totalMs, saved.total + extra);
        }
        if (totalMs > saved.total) {
          localStorage.setItem(totalKey, JSON.stringify({ total: totalMs, through: now }));
        }
      } catch {
        canSave = false;
        totalLabel.textContent = '本页累计';
        totalLabel.title = '浏览器无法保存累计时间';
      }
    }
    readingSince = now;
    totalClock.textContent = formatTime(Math.floor(totalMs / 1000), true);
  }

  function bookId() {
    return location.hash.match(/^#\/page\/book\/read\/([^/?#]+)\/?(?:[?#]|$)/)?.[1] || '';
  }

  // 只在到点时查找，避免翻页工具栏重绘后仍点击旧节点。
  function nextButton() {
    const matches = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      if (node.data.length > 40 || node.data.replace(/\s/g, '') !== '下一页') continue;
      const label = node.parentElement;
      if (label.closest('[disabled], [aria-disabled="true"], .disabled, .is-disabled, [inert], [hidden]')) continue;
      if (!label.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;

      // 核对同一组工具栏上的文字，排除正文、书库分页和被弹窗遮挡的控件。
      for (let bar = label.parentElement; bar && bar !== document.body; bar = bar.parentElement) {
        const text = bar.innerText.replace(/\s/g, '');
        if (text.length > 120) break;
        if (!text.includes('上一页') || !text.includes('退出阅读')) continue;
        const box = label.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        if (label.contains(hit)) matches.add(label);
        break;
      }
    }
    return matches.size === 1 ? matches.values().next().value : null;
  }

  const panel = document.createElement('div');
  const view = panel.attachShadow({ mode: 'open' });
  view.innerHTML = `
    <style>
      :host { all: initial; position: fixed; bottom: 18px; right: 18px; z-index: 2147483646; }
      section { display: flex; align-items: center; padding: 4px 5px 4px 13px; gap: 2px;
        background: #fffef9; color: #34423e; border: 1px solid #d6dbd3; border-radius: 6px;
        box-shadow: 0 2px 10px #24382d14; font: 13px/1.4 system-ui, 'Microsoft YaHei', sans-serif; }
      .times { display: grid; gap: 2px; margin: 3px 7px 3px 0; white-space: nowrap; }
      .times > div { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      strong { color: #117162; font: 600 16px/1.4 Consolas, monospace; }
      #total { color: #34423e; font-size: 14px; }
      small { color: #576760; font-size: 12px; }
      small.warn { color: #865011; }
      button { display: grid; place-items: center; width: 30px; height: 30px; padding: 0;
        background: none; border: 0; border-radius: 4px; color: #576760; cursor: pointer; }
      button:hover, button:focus-visible { background: #e3f2ed; color: #116b5c; }
      svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2;
        stroke-linecap: round; stroke-linejoin: round; }
    </style>
    <section>
      <div class="times">
        <div id="countdown" role="timer">翻页倒计时<strong></strong></div>
        <div title="含后台打开时间，网站任务进度请到任务页查看"><span id="total-label">本地累计</span><strong id="total"></strong></div>
        <small id="hint" title="仅观察网站发出的计时请求。实际入账请查看网站任务页。"></small>
      </div>
      <button type="button" title="重新计时 29 分钟" aria-label="重新计时 29 分钟">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
      </button>
      <button type="button" title="停止本次计时并关闭" aria-label="停止本次计时并关闭">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
      </button>
    </section>`;
  const message = view.querySelector('#countdown');
  const clock = message.querySelector('strong');
  const totalClock = view.querySelector('#total');
  const totalLabel = view.querySelector('#total-label');
  const hint = view.querySelector('#hint');
  const [restart, close] = view.querySelectorAll('button');

  function showStatus() {
    let text = '开始阅读时请先滚动正文';
    let warn = true;
    if (firstScroll !== null || lastReport) {
      if (performance.now() - (lastReport?.at ?? firstScroll) > 150000) {
        text = '近期未见计时请求，请核对任务页';
      } else if (lastReport?.failed) {
        text = '计时请求异常，请检查网站';
      } else {
        text = lastReport ? '网站计时请求 ' + lastReport.time : '等待网站发送计时请求';
        warn = false;
      }
    }
    if (hint.textContent !== text) hint.textContent = text;
    hint.classList.toggle('warn', warn);
  }

  // 只读浏览器资源计时信息，不读取请求内容，也不代表平台已入账。
  if (window.PerformanceObserver) {
    new PerformanceObserver(list => {
      if (!panel.isConnected) return;
      for (const entry of list.getEntries()) {
        if (entry.startTime < bookOpenedAt || !['fetch', 'xmlhttprequest'].includes(entry.initiatorType)) continue;
        if (!/\/book\/reading\/?(?:[?#]|$)/.test(entry.name)) continue;
        const at = entry.startTime;
        if (lastReport && at < lastReport.at) continue;
        const date = new Date(performance.timeOrigin + at);
        const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':');
        lastReport = { at, time, failed: entry.responseStatus >= 400 };
        showStatus();
      }
    }).observe({ type: 'resource' });
  }

  function stop() {
    clearTimeout(timer);
    if (readingSince !== null) trackReading();
    readingSince = null;
    deadline = 0;
    panel.remove();
  }

  function resetCountdown() {
    deadline = Date.now() + duration;
    message.replaceChildren('翻页倒计时', clock);
  }

  function update() {
    clearTimeout(timer);
    const id = bookId();
    if (id !== book) {
      stop();
      book = id;
      if (book) {
        bookOpenedAt = performance.now();
        firstScroll = lastReport = null;
        resetCountdown();
        document.body.append(panel);
      }
    }
    if (!panel.isConnected) return;

    trackReading();
    showStatus();

    // 每次点击后重新计时 29 分钟；延迟执行时不补点错过的页数。
    const remaining = Math.max(0, deadline - Date.now());
    if (deadline && !remaining) {
      deadline = 0;
      const button = nextButton();
      if (button) {
        // 点击前更新期限，防止翻页触发的页面事件重复点击。
        resetCountdown();
        button.click();
        update();
        return;
      }
      message.textContent = '无法翻页，循环已暂停';
    }
    if (deadline) clock.textContent = formatTime(Math.ceil(remaining / 1000));
    // 后台降低写入频率，仍在到期时唤醒。翻页暂停后也继续累计。
    const delay = document.hidden ? 15000 : (remaining % 1000 || 1000);
    timer = setTimeout(update, remaining ? Math.min(delay, remaining) : delay);
  }

  restart.addEventListener('click', () => { resetCountdown(); update(); });
  close.addEventListener('click', stop);
  window.addEventListener('hashchange', update);
  window.addEventListener('popstate', update);
  window.addEventListener('pageshow', update);
  window.addEventListener('pagehide', () => { book = ''; stop(); });
  window.addEventListener('focus', update);
  window.addEventListener('blur', update);
  // 两页同时写入时，较短的记录可能后到。仅在累计进度不一致时重新核对。
  window.addEventListener('storage', event => {
    if (!canSave || readingSince === null || event.key !== totalKey) return;
    const other = parseTime(event.newValue);
    if (other && other.total - other.through !== totalMs - readingSince) trackReading();
  });
  document.addEventListener('scroll', event => {
    if (panel.isConnected && firstScroll === null && event.target.matches?.('.qd-book-content')) {
      firstScroll = performance.now();
      showStatus();
    }
  }, true);
  document.addEventListener('visibilitychange', update);
  document.addEventListener('resume', update);
  // 单页应用用 pushState 切换书籍时不一定触发 hashchange。
  if (window.navigation) window.navigation.addEventListener('currententrychange', update);
  else setInterval(update, 1000);
  update();
})();

/* Lucide RotateCcw and X icons (ISC)
Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

Feather X icon (MIT)
Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
