/* 无需浏览器的逻辑测试：node test/render-test.js */
const fs = require('fs');
const path = require('path');
const http = require('http');
const vm = require('vm');
const assert = require('assert');

const captured = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    captured.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
    if (req.url === '/vault/' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ path: 'a.md' }, { path: 'b.md' }]));
    } else {
      res.writeHead(204);
      res.end();
    }
  });
});

const chromeStub = {
  runtime: {
    onInstalled: { addListener() {} },
    onStartup: { addListener() {} },
    onMessage: { addListener() {} },
    onConnect: { addListener() {} },
    lastError: null
  },
  contextMenus: { removeAll(cb) { cb && cb(); }, create() {}, onClicked: { addListener() {} } },
  commands: { onCommand: { addListener() {} } },
  notifications: { create() {} },
  tabs: { create: async () => ({ id: 99 }), remove: async () => {}, query: async () => [] },
  storage: { local: { get: async () => ({}), set: async () => {} } },
  scripting: { executeScript: async () => [] }
};

const ctx = {
  chrome: chromeStub,
  console,
  fetch,
  URL,
  URLSearchParams,
  setTimeout,
  clearTimeout,
  Promise,
  Date,
  Math,
  JSON
};
vm.createContext(ctx);
const code = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
vm.runInContext(code, ctx, { filename: 'background.js' });

const meta = {
  title: '测试文章标题 / 含特殊字符: A?',
  url: 'https://example.com/posts/2025/demo.html',
  siteName: '示例站点',
  author: '张三',
  published: '2025-03-08T10:00:00+08:00',
  description: '摘要',
  selection: '选中的第一行\n选中的第二行'
};

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const settings = {
    ...(await ctx.getSettings()),
    mode: 'rest',
    protocol: 'http',
    host: '127.0.0.1',
    port,
    apiKey: 'test-key',
    folder: 'Clips/Web',
    tags: 'reading, #web 技术',
    datePrefix: true,
    includeSelection: true
  };

  // 1. renderNote 模板
  const note = ctx.renderNote({
    meta,
    markdown: '## 小标题\n\n正文段落。',
    selection: meta.selection,
    title: meta.title,
    fileName: '',
    folder: settings.folder,
    tags: settings.tags,
    selectionOnly: false,
    includeSelection: true,
    settings
  });
  console.log('--- relPath ---\n' + note.relPath);
  console.log('--- text ---\n' + note.text);

  assert.ok(/^Clips\/Web\/\d{4}-\d{2}-\d{2}-测试文章标题 含特殊字符 A\.md$/.test(note.relPath), 'relPath: ' + note.relPath);
  assert.ok(note.text.startsWith('---\n'), 'frontmatter start');
  assert.ok(note.text.includes('title: "测试文章标题 / 含特殊字符: A?"'));
  assert.ok(note.text.includes('source: "https://example.com/posts/2025/demo.html"'));
  assert.ok(note.text.includes('  - "reading"\n  - "web"\n  - "技术"'), 'tags in frontmatter: ' + note.text);
  assert.ok(note.text.includes('# 测试文章标题 / 含特殊字符: A?'));
  assert.ok(note.text.includes('> 来源：[示例站点](https://example.com/posts/2025/demo.html) · 作者：张三 · 发布：2025-03-08T10:00:00+08:00'));
  assert.ok(note.text.includes('## 选中内容\n\n> 选中的第一行\n> 选中的第二行'));
  assert.ok(note.text.includes('## 小标题\n\n正文段落。'));

  // 2. REST 保存（PUT）
  const res = await ctx.saveNote({
    meta,
    markdown: '正文段落。',
    selection: '',
    title: meta.title,
    fileName: '我的笔记',
    folder: 'Clips/Web',
    tags: 'reading',
    selectionOnly: false,
    includeSelection: false,
    wordCount: 4,
    settings
  }, { clipboardSupported: false });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.mode, 'rest');
  assert.strictEqual(captured.length, 1);
  const req = captured[0];
  assert.strictEqual(req.method, 'PUT');
  assert.ok(req.url.startsWith('/vault/Clips/Web/') && req.url.endsWith(encodeURIComponent('我的笔记') + '.md'), 'url: ' + req.url);
  assert.strictEqual(req.auth, 'Bearer test-key');
  assert.ok(req.body.includes('title: '), 'body has frontmatter');
  console.log('\nREST PUT ok:', req.method, req.url);

  // 3. 追加模式（POST）
  captured.length = 0;
  await ctx.saveNote({
    meta, markdown: '追加的正文。', selection: '', title: meta.title,
    fileName: '我的笔记', folder: 'Clips/Web', tags: '', selectionOnly: false,
    includeSelection: false, settings: { ...settings, appendMode: true }
  }, {});
  assert.strictEqual(captured[0].method, 'POST');
  assert.ok(captured[0].body.startsWith('\n\n---\n\n## 测试文章标题'));
  assert.ok(!captured[0].body.includes('title: "'), 'append should skip frontmatter');
  console.log('REST POST ok:', captured[0].method, captured[0].url);

  // 4. URI 模式（剪贴板）
  const uriRes = await ctx.saveNote({
    meta, markdown: '正文', selection: '', title: meta.title,
    fileName: 'uri-note', folder: 'Clips', tags: '', selectionOnly: false, includeSelection: false,
    settings: { ...settings, mode: 'uri', vault: 'My Vault' }
  }, { clipboardSupported: true });
  assert.strictEqual(uriRes.mode, 'uri');
  assert.strictEqual(uriRes.useClipboard, true);
  assert.ok(/^obsidian:\/\/new\?vault=My%20Vault&file=Clips%2F\d{4}-\d{2}-\d{2}-uri-note\.md&clipboard=true$/.test(uriRes.uri), uriRes.uri);
  console.log('URI (clipboard) ok:', uriRes.uri);

  // 5. URI 模式（内联内容）
  const uriRes2 = await ctx.saveNote({
    meta, markdown: '正文', selection: '', title: meta.title,
    fileName: 'uri-note', folder: 'Clips', tags: '', selectionOnly: false, includeSelection: false,
    settings: { ...settings, mode: 'uri', vault: '' }
  }, { clipboardSupported: false });
  assert.strictEqual(uriRes2.useClipboard, false);
  assert.ok(/^obsidian:\/\/new\?file=Clips%2F\d{4}-\d{2}-\d{2}-uri-note\.md&content=/.test(uriRes2.uri), uriRes2.uri);
  assert.ok(uriRes2.uri.includes('%23%20%E6%B5%8B%E8%AF%95'), 'content encoded');
  console.log('URI (inline) ok, length =', uriRes2.uri.length);

  // 6. 仅保存选中内容
  const selNote = ctx.renderNote({
    meta, markdown: '不应出现', selection: '只保存这段', title: meta.title,
    fileName: 'sel', folder: '', tags: '', selectionOnly: true, includeSelection: true, settings
  });
  assert.ok(selNote.text.includes('> 只保存这段'));
  assert.ok(!selNote.text.includes('不应出现'), 'selectionOnly excludes article body');
  console.log('selectionOnly ok');

  server.close();
  console.log('\nAll render/save tests passed.');
})().catch((e) => {
  console.error('TEST FAILED:', e);
  server.close();
  process.exit(1);
});
