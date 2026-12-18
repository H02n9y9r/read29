// ==UserScript==
// @name         阅读翻页 · 29 分钟
// @namespace    local.read29
// @version      1.2.1
// @description  统计前台累计阅读时间，每隔 29 分钟自动点击下一页，持续循环。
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
  const totalKey = 'read29.totalMilliseconds.v1';
  let book = '';
  let deadline = 0;
  let timer;
  let totalMs = 0;
  let readingSince = null;
  let canSave = true;

  const pad = value => String(value).padStart(2, '0');
  function formatTime(seconds, withHours = false) {
    const mmss = `${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
    return withHours ? `${pad(Math.floor(seconds / 3600))}:${mmss}` : mmss;
  }

  // 仅聚焦的阅读页累加；重新获得焦点时接续其他标签页保存的时长。
  function trackReading(active) {
    const now = Math.floor(performance.now());
    const elapsed = readingSince === null ? 0 : Math.max(0, now - readingSince);
    if (canSave) {
      try {
        if (readingSince === null) {
          const saved = Number(localStorage.getItem(totalKey));
          totalMs = Number.isSafeInteger(saved) && saved >= 0 ? saved : 0;
        }
        if (elapsed) localStorage.setItem(totalKey, String(totalMs + elapsed));
      } catch {
        canSave = false;
        totalLabel.textContent = '本页累计';
        totalLabel.title = '浏览器无法保存累计时间';
      }
    }
    totalMs += elapsed;
    readingSince = active ? now : null;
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
      .paused { color: #6c706e; }
      button { display: grid; place-items: center; width: 30px; height: 30px; padding: 0;
        background: none; border: 0; border-radius: 4px; color: #576760; cursor: pointer; }
      button:hover, button:focus-visible { background: #e3f2ed; color: #116b5c; }
      svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2;
        stroke-linecap: round; stroke-linejoin: round; }
    </style>
    <section>
      <div class="times">
        <div id="countdown" role="timer">翻页倒计时<strong></strong></div>
        <div title="本浏览器累计的前台阅读时间"><span id="total-label">总阅读时间</span><strong id="total"></strong></div>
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
  const [restart, close] = view.querySelectorAll('button');

  function stop() {
    clearTimeout(timer);
    if (readingSince !== null) trackReading(false);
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
        resetCountdown();
        document.body.append(panel);
      }
    }
    if (!panel.isConnected) return;

    const active = !document.hidden && document.hasFocus();
    trackReading(active);
    if (canSave) totalLabel.textContent = active ? '总阅读时间' : '累计已暂停';
    totalLabel.classList.toggle('paused', !active);

    // 每次点击后重新计时 29 分钟；延迟执行时不补点错过的页数。
    const remaining = Math.max(0, deadline - Date.now());
    if (active || remaining) {
      timer = setTimeout(update, document.hidden ? remaining : (remaining % 1000 || 1000));
    }
    if (!deadline) return;
    if (remaining <= 0) {
      deadline = 0;
      const button = nextButton();
      if (!button) {
        message.textContent = '无法翻页，循环已暂停';
        return;
      }
      // 点击前更新期限，防止翻页触发的页面事件重复点击。
      resetCountdown();
      button.click();
      update();
      return;
    }
    clock.textContent = formatTime(Math.ceil(remaining / 1000));
  }

  restart.addEventListener('click', () => { resetCountdown(); update(); });
  close.addEventListener('click', stop);
  window.addEventListener('hashchange', update);
  window.addEventListener('popstate', update);
  window.addEventListener('pageshow', update);
  window.addEventListener('pagehide', () => { book = ''; stop(); });
  window.addEventListener('focus', update);
  window.addEventListener('blur', update);
  document.addEventListener('visibilitychange', update);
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
