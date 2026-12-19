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

async function fixture(t) {
  const context = await browser.newContext();
  t.after(() => context.close());
  // All requests are fulfilled locally, including the reader URL.
  await context.route('**/*', route => route.fulfill({ contentType: 'text/html', body: `
    <meta charset="utf-8">
    <div class="qd-book-content" style="height:80px;overflow:auto"><p style="height:400px">正文</p></div>
    <nav><button>上一页</button><button id="next" onclick="turns++">下一页</button><button>退出阅读</button></nav>
    <script>window.turns = 0;</script>` }));
  await context.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await context.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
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
const setHidden = (page, hidden) => page.evaluate(value => {
  Object.defineProperty(document, 'hidden', { value, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('read29.elapsed.v2'))?.total);

test('后台到期翻一页，回调延迟不连翻，保留旧版时间', async t => {
  const { open, clock } = await fixture(t);
  const page = await open(1, () => localStorage.setItem('read29.totalMilliseconds.v1', '7000'));
  assert.equal(await total(page), '00:00:07');
  await setHidden(page, true);
  await clock.runFor(29 * 60000 - 1);
  assert.equal(await turns(page), 0);
  await clock.runFor(1);
  assert.equal(await turns(page), 1);
  assert.equal(await saved(page), 29 * 60000 + 7000);
  await clock.fastForward(60 * 60000);
  assert.equal(await turns(page), 2);
  await setHidden(page, false);
  assert.equal(await total(page), '01:29:07');
  assert.equal(await page.locator('#countdown strong').textContent(), '29:00');
});

test('前后台重叠时间只计一次，关闭与离开不计时', async t => {
  const { open, clock } = await fixture(t);
  const a = await open(1);
  await setHidden(a, true);
  await clock.runFor(9000);
  const b = await open(2);
  await clock.runFor(21000);
  await setHidden(a, false);
  assert.equal(await total(a), '00:00:30');
  await setHidden(b, true);
  await setHidden(b, false);
  assert.equal(await total(b), '00:00:30');
  await a.locator('button[aria-label^="停止"]').evaluate(el => el.click());
  await clock.runFor(2000);
  await b.evaluate(() => history.pushState({}, '', '#/page/book/category'));
  await clock.runFor(5000);
  assert.equal(await b.locator('#total').count(), 0);
  const c = await open(3);
  assert.equal(await total(c), '00:00:32');
});

test('换书重置倒计时，无法翻页仍累计，回到前台立即刷新', async t => {
  const { open, clock } = await fixture(t);
  const page = await open(1);
  await clock.runFor(3000);
  await page.evaluate(() => history.pushState({}, '', '#/page/book/read/2'));
  assert.equal(await page.locator('#countdown strong').textContent(), '29:00');
  await page.evaluate(() => { document.querySelector('#next').disabled = true; });
  await setHidden(page, true);
  await clock.fastForward(29 * 60000);
  assert.match(await page.locator('#countdown').textContent(), /已暂停/);
  await clock.runFor(15000);
  await setHidden(page, false);
  assert.equal(await turns(page), 0);
  assert.equal(await total(page), '00:29:18');
});

test('前台显示秒数，后台停止重绘，稳定运行时每分钟只读写一次', async t => {
  const { open, clock } = await fixture(t);
  const page = await open(1, () => {
    localStorage.setItem('read29.elapsed.v2', JSON.stringify({ total: 3000, through: 1 }));
    window.counts = { getItem: 0, setItem: 0, observers: 0, listeners: 0 };
    for (const name of ['getItem', 'setItem']) {
      const original = Storage.prototype[name];
      Storage.prototype[name] = function (...args) {
        if (args[0].startsWith('read29.')) counts[name]++;
        return original.apply(this, args);
      };
    }
    window.PerformanceObserver = class { observe() { counts.observers++; } };
    const listen = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, ...args) {
      if (type === 'scroll' || type === 'storage') counts.listeners++;
      return listen.call(this, type, ...args);
    };
  });
  const counts = () => page.evaluate(() => window.counts);
  assert.equal(await page.locator('#hint').count(), 0);
  await clock.runFor(59000);
  assert.equal(await total(page), '00:01:02');
  assert.deepEqual(await counts(), { getItem: 1, setItem: 0, observers: 0, listeners: 0 });
  await clock.runFor(1000);
  assert.deepEqual(await counts(), { getItem: 2, setItem: 1, observers: 0, listeners: 0 });
  await setHidden(page, true);
  const start = await counts();
  await clock.runFor(185000);
  assert.equal(await total(page), '00:01:03');
  assert.equal((await counts()).setItem - start.setItem, 3);
  await setHidden(page, false);
  assert.equal(await total(page), '00:04:08');
  assert.equal(await page.locator('#countdown strong').textContent(), '24:55');
  await clock.runFor(1000);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  assert.equal(await saved(page), 249000);
});

test('本地存储不可用时仍可后台计时和翻页', async t => {
  const { open, clock } = await fixture(t);
  const page = await open(1, () => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('disabled'); } });
  });
  assert.equal(await page.locator('#total-label').textContent(), '本页累计');
  await setHidden(page, true);
  await clock.fastForward(29 * 60000);
  await setHidden(page, false);
  assert.equal(await total(page), '00:29:00');
  assert.equal(await turns(page), 1);
});
