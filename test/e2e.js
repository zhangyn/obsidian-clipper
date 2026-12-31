/* 端到端测试：真实 Chrome 加载扩展 → 提取页面 → 写入模拟的 Local REST API
 * 运行：node test/e2e.js
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const assert = require('assert');
function loadPlaywright() {
  const candidates = [
    'playwright',
    'D:/env/node/node-v24.11.1-win-x64/node_modules/@playwright/mcp/node_modules/playwright',
    'C:/Users/zyn/AppData/Roaming/npm/node_modules/@playwright/cli/node_modules/playwright'
  ];
  for (const c of candidates) {
    try {
      return require(c);
    } catch (e) {}
  }
  throw new Error('找不到 playwright，请先安装（npm i playwright 或使用全局 Playwright CLI 自带的）');
}
const { chromium } = loadPlaywright();

const ROOT = path.join(__dirname, '..');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const saved = [];
function startFakeObsidian() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        if (req.url === '/vault/' && req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify([{ path: 'x.md' }]));
          return;
        }
        if (req.headers.authorization !== 'Bearer e2e-key') {
          res.writeHead(401);
          res.end('Unauthorized');
          return;
        }
        saved.push({
          method: req.method,
          url: req.url,
          body,
          auth: req.headers.authorization,
          contentType: req.headers['content-type'],
          attachment: !/\.md$/i.test(decodeURIComponent(req.url.split('?')[0]))
        });
        res.writeHead(204);
        res.end();
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

function startStatic() {
  return new Promise((resolve) => {
    const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.css': 'text/css' };
    const srv = http.createServer((req, res) => {
      const p = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(ROOT, p);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

(async () => {
  const apiSrv = await startFakeObsidian();
  const apiPort = apiSrv.address().port;
  const staticSrv = await startStatic();
  const staticPort = staticSrv.address().port;
  const articleUrl = `http://127.0.0.1:${staticPort}/test/sample.html`;

  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'obs-clip-e2e-'));
  // 可通过环境变量 E2E_CHROME 指定本地 Chromium/Chrome 可执行文件（Playwright 自带版本不匹配时用）
  const launchOpts = {
    headless: true,
    args: [
      `--disable-extensions-except=${ROOT}`,
      `--load-extension=${ROOT}`,
      '--no-sandbox',
      '--no-first-run'
    ]
  };
  if (process.env.E2E_CHROME) launchOpts.executablePath = process.env.E2E_CHROME;
  else launchOpts.channel = 'chromium';
  const context = await chromium.launchPersistentContext(userDir, launchOpts);

  try {
    let [sw] = context.serviceWorkers();
    for (let i = 0; i < 40 && !sw; i++) {
      await new Promise((r) => setTimeout(r, 250));
      sw = context.serviceWorkers()[0];
    }
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 20000 });
    const extId = new URL(sw.url()).host;
    console.log('extension id:', extId);

    // 配置扩展：REST 模式指向模拟服务
    await sw.evaluate(async (port) => {
      await chrome.storage.local.set({
        mode: 'rest',
        protocol: 'http',
        host: '127.0.0.1',
        port,
        apiKey: 'e2e-key',
        folder: 'Clips/Web',
        tags: 'e2e test',
        includeFrontmatter: true,
        includeTitleHeading: true,
        includeSourceLine: true,
        includeSelection: true
      });
    }, apiPort);

    // 1. 打开测试文章页
    const page = await context.newPage();
    await page.goto(articleUrl, { waitUntil: 'load' });
    console.log('article page loaded:', await page.title());

    // 2. 通过 service worker 调用 saveFromTab（与右键菜单 / 快捷键相同路径）
    const tabInfo = await sw.evaluate(async (url) => {
      const tabs = await chrome.tabs.query({});
      const t = tabs.find((x) => x.url === url) || tabs.find((x) => /sample\.html/.test(x.url || ''));
      return t ? { id: t.id, url: t.url } : null;
    }, articleUrl);
    assert.ok(tabInfo, 'article tab found');

    const saveRes = await sw.evaluate(async (tabId) => {
      try {
        const tab = await chrome.tabs.get(tabId);
        const r = await saveFromTab(tab, false);
        return r;
      } catch (e) {
        return { error: e.message || String(e) };
      }
    }, tabInfo.id);
    const noteSaves = () => saved.filter((s) => !s.attachment);
    const attSaves = () => saved.filter((s) => s.attachment);
    console.log('saveFromTab ->', JSON.stringify(saveRes).slice(0, 300));
    assert.ok(saveRes && saveRes.ok, 'saveFromTab ok: ' + JSON.stringify(saveRes));
    assert.strictEqual(noteSaves().length, 1, 'one note PUT received');
    assert.strictEqual(attSaves().length, 1, 'one attachment PUT received: ' + saved.map((s) => s.method + ' ' + s.url).join(', '));
    const att = attSaves()[0];
    console.log('attachment PUT', att.method, decodeURIComponent(att.url), att.contentType);
    assert.strictEqual(att.method, 'PUT');
    assert.strictEqual(att.auth, 'Bearer e2e-key');
    assert.ok(/^\/vault\/Clips\/_attachments\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{12}\.png$/.test(att.url), 'attachment url: ' + att.url);
    assert.ok(/^image\/png/.test(att.contentType || ''), 'attachment content-type: ' + att.contentType);
    const put = noteSaves()[0];
    console.log('PUT', put.method, decodeURIComponent(put.url));
    assert.strictEqual(put.method, 'PUT');
    assert.ok(put.url.startsWith('/vault/Clips/Web/') && put.url.endsWith('.md'));
    assert.ok(!put.body.startsWith('---\n', 0) || put.body.includes('title: "测试文章标题"'));
    assert.ok(put.body.includes('title: "测试文章标题"'));
    assert.ok(put.body.includes('source: "http://127.0.0.1:'));
    assert.ok(put.body.includes('# 测试文章标题'));
    assert.ok(put.body.includes('**加粗文字**'));
    assert.ok(put.body.includes('![示例图片](assets/') === false);
    const attRel = decodeURIComponent(att.url).replace(/^\/vault\/Clips\//, '');
    assert.ok(put.body.includes('![示例图片](../../' + attRel + ')'), 'local image link: ' + put.body.slice(0, 400));
    assert.ok(put.body.includes('| 名称 | 说明 |'));
    assert.ok(!put.body.includes('侧边栏文章'), 'sidebar excluded');
    assert.ok(!put.body.includes('评论区'), 'comments excluded');
    assert.ok(put.body.includes('  - "e2e"') && put.body.includes('  - "test"'), 'tags in frontmatter');

    // 3. 打开 popup 页面（作为普通标签页仅验证 UI 能加载；提取需 action 环境，这里直接验证脚本无报错）
    const popup = await context.newPage();
    const errors = [];
    popup.on('pageerror', (e) => errors.push(String(e)));
    popup.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await popup.goto(`chrome-extension://${extId}/popup.html`);
    await popup.waitForTimeout(1200);
    const popupBody = await popup.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 200));
    console.log('popup text:', popupBody);
    assert.ok(errors.length === 0, 'popup errors: ' + errors.join('\n'));

    // 4b. 模拟真实 action 弹窗环境：让 popup 的 tabs.query 返回文章页，验证完整提取+保存流程
    const savedBefore = noteSaves().length;
    const popup2 = await context.newPage();
    const p2errors = [];
    popup2.on('pageerror', (e) => p2errors.push(String(e)));
    popup2.on('console', (m) => { if (m.type() === 'error') p2errors.push(m.text()); });
    await popup2.addInitScript((tab) => {
      const orig = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = async (q) => {
        if (q && q.active && q.currentWindow) return [tab];
        return orig(q);
      };
    }, { id: tabInfo.id, url: articleUrl, title: '测试文章标题 - 示例站点' });
    await popup2.goto(`chrome-extension://${extId}/popup.html`);
    await popup2.waitForSelector('#content:not(.hidden)', { timeout: 10000 });
    const ui = await popup2.evaluate(() => ({
      title: document.getElementById('pageTitle').textContent,
      fileName: document.getElementById('fileName').value,
      folder: document.getElementById('folder').value,
      tags: document.getElementById('tags').value,
      stats: document.getElementById('metaStats').textContent,
      preview: document.getElementById('preview').textContent.slice(0, 120),
      selectionHidden: document.getElementById('selectionBox').classList.contains('hidden')
    }));
    console.log('popup UI:', JSON.stringify(ui, null, 2));
    assert.strictEqual(ui.title, '测试文章标题');
    assert.strictEqual(ui.fileName, '测试文章标题');
    assert.strictEqual(ui.folder, 'Clips/Web');
    assert.strictEqual(ui.tags, 'e2e test');
    assert.ok(ui.stats.includes('字'), 'stats shown');
    assert.ok(ui.preview.includes('测试文章标题'), 'preview has title');
    assert.ok(ui.selectionHidden, 'no selection on page');
    assert.ok(p2errors.length === 0, 'popup2 errors: ' + p2errors.join('\n'));

    await popup2.click('#saveBtn');
    await popup2.waitForFunction(() => {
      const s = document.getElementById('status');
      return s && !s.classList.contains('hidden') && /已保存|失败|错误/.test(s.textContent);
    }, { timeout: 10000 });
    const statusText = await popup2.textContent('#status');
    console.log('popup save status:', statusText);
    assert.ok(statusText.includes('已保存到 Obsidian'), statusText);
    assert.strictEqual(noteSaves().length, savedBefore + 1, 'popup triggered one PUT');
    const put2 = noteSaves()[noteSaves().length - 1];
    assert.ok(put2.body.includes('# 测试文章标题'));
    assert.ok(put2.body.includes('**加粗文字**'));
    assert.ok(put2.body.includes('![示例图片](../' + attRel + ')'), 'popup save uses local image');
    console.log('popup save PUT ok');

    // 4c. 仅保存选中文字（右键菜单「保存选中文字到 Obsidian」同一路径）
    await page.evaluate(() => {
      const p = document.querySelector('article p');
      const range = document.createRange();
      range.selectNodeContents(p);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    });
    const countBeforeSel = noteSaves().length;
    const selRes = await sw.evaluate(async (tabId) => {
      try {
        const tab = await chrome.tabs.get(tabId);
        return await saveFromTab(tab, true);
      } catch (e) {
        return { error: e.message || String(e) };
      }
    }, tabInfo.id);
    console.log('selection save ->', JSON.stringify(selRes).slice(0, 200));
    assert.ok(selRes && selRes.ok, 'selection save ok: ' + JSON.stringify(selRes));
    assert.strictEqual(noteSaves().length, countBeforeSel + 1);
    const selPut = noteSaves()[noteSaves().length - 1];
    assert.ok(selPut.body.includes('> 这是第一段正文，包含加粗文字'), 'selection quoted');
    assert.ok(!selPut.body.includes('## 二级标题'), 'selectionOnly excludes article body');
    console.log('selectionOnly PUT ok');

    // 5. 打开 options 页面，验证默认值渲染并测试连接
    const opt = await context.newPage();
    const optErrors = [];
    opt.on('pageerror', (e) => optErrors.push(String(e)));
    await opt.goto(`chrome-extension://${extId}/options.html`);
    await opt.waitForTimeout(600);
    const mode = await opt.evaluate(() => document.querySelector('input[name="mode"]:checked').value);
    assert.strictEqual(mode, 'rest');
    const folder = await opt.inputValue('#folder');
    assert.strictEqual(folder, 'Clips/Web');
    assert.strictEqual(await opt.inputValue('#attachmentFolder'), 'Clips/_attachments');
    assert.strictEqual(await opt.isChecked('#localizeImages'), true);
    await opt.click('#testBtn');
    await opt.waitForTimeout(800);
    const testText = await opt.textContent('#testResult');
    console.log('options test connection:', testText);
    assert.ok(testText.includes('连接成功'), testText);
    assert.ok(optErrors.length === 0, 'options errors: ' + optErrors.join('\n'));

    // 6. options 保存设置
    await opt.fill('#folder', 'Clips/New');
    await opt.click('#saveBtn');
    await opt.waitForTimeout(300);
    const stored = await sw.evaluate(() => chrome.storage.local.get('folder'));
    assert.strictEqual(stored.folder, 'Clips/New');
    console.log('options saved folder =', stored.folder);
    const attFolder = await sw.evaluate(() => chrome.storage.local.get('attachmentFolder'));
    assert.strictEqual(attFolder.attachmentFolder, 'Clips/_attachments');
    const localize = await sw.evaluate(() => chrome.storage.local.get('localizeImages'));
    assert.strictEqual(localize.localizeImages, true);

    console.log('\nE2E PASSED ✔');
  } finally {
    await context.close();
    apiSrv.close();
    staticSrv.close();
  }
})().catch((e) => {
  console.error('E2E FAILED:', e);
  process.exit(1);
});
