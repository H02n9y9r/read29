// Run with node --test tests/read29.test.cjs after installing Playwright and Chromium.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { chromium } = require('playwright');

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.READ29_BROWSER });
});
after(async () => browser?.close());

async function fixture(t, mockClock = true) {
  const context = await browser.newContext();
  t.after(() => context.close());
  // All requests are fulfilled locally, including the reader URL.
  await context.route('**/*', route => route.fulfill({ contentType: 'text/html', body: `
    <meta charset="utf-8">
    <div class="qd-book-content" style="height:80px;overflow:auto"><p style="height:400px">正文</p></div>
    <nav><button>上一页</button><button id="next" onclick="turns++">下一页</button><button>退出阅读</button></nav>
    <script>window.turns = 0;</script>` }));
  if (mockClock) {
    await context.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await context.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  }
  async function open(id, setup) {
    const page = await context.newPage();
    await page.goto('https://hd.yjsexam.com:7935/#/page/book/read/' + id);
    if (setup) await page.evaluate(setup);
    await page.addScriptTag({ path: join(__dirname, '..', 'read29.user.js') });
    return page;
  }
  return { open, clock: context.clock };
}

const total = page => page.locator('#total').textContent();
const turns = page => page.evaluate(() => window.turns);
const background = page => page.evaluate(() => {
  Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  document.hasFocus = () => false;
  window.dispatchEvent(new Event('blur'));
  document.dispatchEvent(new Event('visibilitychange'));
});

test('后台到期翻一页，回调延迟不连翻，保留旧版时间', async t => {
  const { open, clock } = await fixture(t);
  const page = await open(1, () => localStorage.setItem('read29.totalMilliseconds.v1', '7000'));
  assert.equal(await total(page), '00:00:07');
  await background(page);
  await clock.runFor(29 * 60000 - 1);
  assert.equal(await turns(page), 0);
  await clock.runFor(1);
  assert.equal(await turns(page), 1);
  assert.equal(await total(page), '00:29:07');
  await clock.fastForward(60 * 60000);
  assert.equal(await turns(page), 2);
  assert.equal(await total(page), '01:29:07');
  assert.equal(await page.locator('#countdown strong').textContent(), '29:00');
});

test('前后台重叠时间只计一次，关闭与离开不计时', async t => {
  const { open, clock } = await fixture(t);
  const a = await open(1);
  await background(a);
  await clock.runFor(9000);
  const b = await open(2);
  await clock.runFor(21000);
  assert.equal(await total(a), '00:00:30');
  await b.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(await total(b), '00:00:30');
  await a.locator('button[aria-label^="停止"]').evaluate(el => el.click());
  await clock.runFor(2000);
  await b.evaluate(() => history.pushState({}, '', '#/page/book/category'));
  await clock.runFor(5000);
  assert.equal(await b.locator('#total').count(), 0);
  const c = await open(3);
  assert.equal(await total(c), '00:00:32');
});

test('提示只响应正文滚动，换书后重新提示，无法翻页仍累计', async t => {
  const { open, clock } = await fixture(t);
  const page = await open(1);
  const status = () => page.locator('#hint').textContent();
  assert.match(await status(), /滚动正文/);
  await page.evaluate(() => document.dispatchEvent(new Event('scroll')));
  assert.match(await status(), /滚动正文/);
  await page.locator('.qd-book-content').dispatchEvent('scroll');
  assert.match(await status(), /等待网站/);
  await page.evaluate(() => history.pushState({}, '', '#/page/book/read/2'));
  assert.match(await status(), /滚动正文/);
  await page.evaluate(() => { document.querySelector('#next').disabled = true; });
  await background(page);
  await clock.fastForward(29 * 60000);
  assert.match(await page.locator('#countdown').textContent(), /已暂停/);
  await clock.runFor(15000);
  assert.equal(await turns(page), 0);
  assert.equal(await total(page), '00:29:15');
});

test('超过两分半未检测到计时请求时提醒', async t => {
  const { open, clock } = await fixture(t);
  const page = await open(1);
  await page.locator('.qd-book-content').dispatchEvent('scroll');
  await clock.runFor(151000);
  assert.match(await page.locator('#hint').textContent(), /核对任务页/);
});

test('浏览器资源计时能识别网站计时请求', async t => {
  // Chromium 的原生资源时间戳使用真实时钟。
  const { open } = await fixture(t, false);
  const page = await open(1);
  await page.evaluate(() => fetch('/mock/book/reading').then(r => r.text()));
  await page.getByText(/网站计时请求 \d\d:\d\d:\d\d/).waitFor({ timeout: 2000 });
});
