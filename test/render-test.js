/* 无需浏览器的逻辑测试：node test/render-test.js */
const fs = require('fs');
const path = require('path');
const http = require('http');
const vm = require('vm');
const assert = require('assert');

const captured = [];
const PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    captured.push({ method: req.method, url: req.url, auth: req.headers.authorization, contentType: req.headers['content-type'], body });
    if (req.url === '/vault/' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ path: 'a.md' }, { path: 'b.md' }]));
    } else if (req.url === '/img/pic.png' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': PNG_BYTES.length });
      res.end(PNG_BYTES);
    } else if (req.method === 'GET') {
      res.writeHead(404, { 'Content-Type': 'text/html' });
      res.end('<html>not found</html>');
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
  JSON,
  crypto: globalThis.crypto,
  AbortController: globalThis.AbortController,
  TextDecoder: globalThis.TextDecoder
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

  assert.ok(/^Clips\/Web\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}-测试文章标题 含特殊字符 A\.md$/.test(note.relPath), 'relPath: ' + note.relPath);
  assert.ok(note.text.startsWith('---\n'), 'frontmatter start');
  assert.ok(note.text.includes('title: "测试文章标题 / 含特殊字符: A?"'));
  assert.ok(note.text.includes('source: "https://example.com/posts/2025/demo.html"'));
  assert.ok(note.text.includes('  - "reading"\n  - "web"\n  - "技术"'), 'tags in frontmatter: ' + note.text);
  assert.ok(note.text.includes('# 测试文章标题 / 含特殊字符: A?'));
  assert.ok(note.text.includes('> 来源：[示例站点](https://example.com/posts/2025/demo.html) · 作者：张三 · 发布：2025-03-08T10:00:00+08:00'));
  assert.ok(note.text.includes('## 选中内容\n\n> 选中的第一行\n> 选中的第二行'));
  assert.ok(note.text.includes('## 小标题\n\n正文段落。'));

  // 1b. dateSubfolder=false 时退回到不建日期子目录
  const flatNote = ctx.renderNote({
    meta,
    markdown: '正文段落。',
    selection: '',
    title: meta.title,
    fileName: '',
    folder: 'Clips/Web',
    tags: '',
    selectionOnly: false,
    includeSelection: false,
    settings: { ...settings, datePrefix: false, dateSubfolder: false }
  });
  assert.strictEqual(flatNote.relPath, 'Clips/Web/测试文章标题 含特殊字符 A.md', 'flat relPath: ' + flatNote.relPath);
  console.log('dateSubfolder=false ok:', flatNote.relPath);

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
  assert.ok(/^obsidian:\/\/new\?vault=My%20Vault&file=Clips%2F\d{4}-\d{2}-\d{2}%2F\d{4}-\d{2}-\d{2}-uri-note\.md&clipboard=true$/.test(uriRes.uri), uriRes.uri);
  console.log('URI (clipboard) ok:', uriRes.uri);

  // 5. URI 模式（内联内容）
  const uriRes2 = await ctx.saveNote({
    meta, markdown: '正文', selection: '', title: meta.title,
    fileName: 'uri-note', folder: 'Clips', tags: '', selectionOnly: false, includeSelection: false,
    settings: { ...settings, mode: 'uri', vault: '' }
  }, { clipboardSupported: false });
  assert.strictEqual(uriRes2.useClipboard, false);
  assert.ok(/^obsidian:\/\/new\?file=Clips%2F\d{4}-\d{2}-\d{2}%2F\d{4}-\d{2}-\d{2}-uri-note\.md&content=/.test(uriRes2.uri), uriRes2.uri);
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

  // 7. 图片本地化：下载 → PUT 哈希附件 → 笔记链接改写为相对路径
  captured.length = 0;
  const imgToken = '\u0003IMG0\u0003';
  const imgUrl = `http://127.0.0.1:${port}/img/pic.png`;
  const imgSettings = { ...settings, datePrefix: false, localizeImages: true, attachmentFolder: 'Clips/_attachments' };
  const imgRes = await ctx.saveNote({
    meta: { ...meta, images: [{ token: imgToken, url: imgUrl, alt: '示例图片', title: '', markdown: '![示例图片](' + imgUrl + ')' }] },
    markdown: '前文\n\n' + imgToken + '\n\n后文',
    selection: '', title: meta.title, fileName: 'img-note', folder: 'Clips/Web', tags: '',
    selectionOnly: false, includeSelection: false, settings: imgSettings
  }, {});
  const imgGet = captured.find((r) => r.method === 'GET' && r.url === '/img/pic.png');
  assert.ok(imgGet, 'GET image: ' + captured.map((r) => r.method + ' ' + r.url).join(', '));
  const attPut = captured.find((r) => r.method === 'PUT' && /^\/vault\/Clips\/_attachments\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{12}\.png$/.test(r.url));
  assert.ok(attPut, 'attachment PUT: ' + captured.map((r) => r.method + ' ' + r.url).join(', '));
  assert.strictEqual(attPut.auth, 'Bearer test-key');
  assert.strictEqual(attPut.contentType, 'image/png');
  const imgNotePut = captured.find((r) => r.method === 'PUT' && /\/img-note\.md$/.test(r.url));
  assert.ok(imgNotePut, 'note PUT');
  const attRel = decodeURIComponent(attPut.url).replace(/^\/vault\/Clips\//, '');
  assert.ok(imgNotePut.body.includes('![示例图片](../../' + attRel + ')'), 'relative link: ' + imgNotePut.body);
  assert.ok(!imgNotePut.body.includes('\u0003'), 'token replaced');
  assert.deepStrictEqual({ ...imgRes.imageStats }, { total: 1, localized: 1, failed: 0 });
  console.log('image localize ok:', attRel, '→ ../../' + attRel);

  // 8. 图片下载失败（404 返回 HTML）→ 保留原 URL，不影响笔记保存
  captured.length = 0;
  const badToken = '\u0003IMG0\u0003';
  const badUrl = `http://127.0.0.1:${port}/img/missing.png`;
  const badRes = await ctx.saveNote({
    meta: { ...meta, images: [{ token: badToken, url: badUrl, alt: '缺失图', title: '', markdown: '![缺失图](' + badUrl + ')' }] },
    markdown: '图：' + badToken,
    selection: '', title: meta.title, fileName: 'bad-note', folder: 'Clips/Web', tags: '',
    selectionOnly: false, includeSelection: false, settings: imgSettings
  }, {});
  const badNotePut = captured.find((r) => r.method === 'PUT' && /\/bad-note\.md$/.test(r.url));
  assert.ok(badNotePut, 'bad note PUT');
  assert.ok(badNotePut.body.includes('![缺失图](' + badUrl + ')'), 'fallback keeps remote URL: ' + badNotePut.body);
  assert.strictEqual(captured.filter((r) => r.method === 'PUT' && r.url.startsWith('/vault/Clips/_attachments/')).length, 0);
  assert.deepStrictEqual({ ...badRes.imageStats }, { total: 1, localized: 0, failed: 1 });
  console.log('image failure fallback ok');

  // 9. 关闭本地化 / render 不长出 token：还原为远端 URL
  const rawText = '图：' + imgToken;
  const restored = ctx.restoreImageTokens(rawText, [{ token: imgToken, url: imgUrl, alt: '示例图片', title: '', markdown: '![示例图片](' + imgUrl + ')' }]);
  assert.strictEqual(restored, '图：![示例图片](' + imgUrl + ')');
  const plainSettings = { ...imgSettings, localizeImages: false };
  captured.length = 0;
  await ctx.saveNote({
    meta: { ...meta, images: [{ token: imgToken, url: imgUrl, alt: '示例图片', title: '', markdown: '![示例图片](' + imgUrl + ')' }] },
    markdown: '图：' + imgToken,
    selection: '', title: meta.title, fileName: 'plain-note', folder: 'Clips/Web', tags: '',
    selectionOnly: false, includeSelection: false, settings: plainSettings
  }, {});
  assert.strictEqual(captured.length, 1, 'no image download when disabled');
  assert.ok(captured[0].body.includes('![示例图片](' + imgUrl + ')'), 'remote URL kept when disabled');
  console.log('localize disabled ok');

  server.close();
  console.log('\nAll render/save tests passed.');
})().catch((e) => {
  console.error('TEST FAILED:', e);
  server.close();
  process.exit(1);
});
