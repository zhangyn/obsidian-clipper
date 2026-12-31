/* Obsidian 网页剪藏 - Service Worker */

const DEFAULTS = {
  mode: 'rest',              // 'rest' = Local REST API；'uri' = obsidian:// 协议
  vault: '',                 // URI 模式使用；留空则使用最近打开的 Vault
  protocol: 'http',
  host: '127.0.0.1',
  port: 27123,
  apiKey: '',
  folder: 'Clips',
  dateSubfolder: true,       // 笔记按保存当天日期建子目录：Clips/2026-12-31/xxx.md
  attachmentFolder: 'Clips/_attachments',
  localizeImages: true,
  tags: '',
  includeFrontmatter: true,
  includeTitleHeading: true,
  includeSourceLine: true,
  includeSelection: true,
  datePrefix: false,
  appendMode: false,
  openAfterSave: false,
  selectionOnlyDefault: false
};

async function getSettings() {
  const stored = await chrome.storage.local.get(null);
  return { ...DEFAULTS, ...stored };
}

/* ---------------- 模板渲染 ---------------- */

function yq(s) {
  return '"' + String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ') + '"';
}

function sanitizeFileName(name) {
  let n = String(name || '')
    .replace(/[\\/:*?"<>|#^\[\]]/g, ' ')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  n = n.replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (n.length > 100) n = n.slice(0, 100).trim();
  return n || '未命名笔记';
}

function normalizeFolder(folder) {
  return String(folder || '')
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s && s !== '.' && s !== '..')
    .join('/');
}

function normalizeTags(input) {
  const arr = Array.isArray(input) ? input : String(input || '').split(/[\s,，;；]+/);
  const out = [];
  for (const raw of arr) {
    const t = String(raw)
      .trim()
      .replace(/^#+/, '')
      .replace(/[\\/:*?"<>|#^\[\]\s]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function blockquote(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => (l.trim() ? '> ' + l : '>'))
    .join('\n');
}

function buildFileName(title, settings) {
  let name = sanitizeFileName(title);
  if (settings.datePrefix) name = todayStr() + '-' + name;
  return name;
}

function renderNote(payload) {
  const o = { ...(payload.settings || {}) };
  const meta = payload.meta || {};
  const title = String(payload.title || meta.title || '未命名笔记').replace(/\s+/g, ' ').trim() || '未命名笔记';
  const baseFolder = normalizeFolder(payload.folder !== undefined && payload.folder !== null ? payload.folder : o.folder);
  const useDateSubfolder = payload.dateSubfolder !== undefined ? !!payload.dateSubfolder : o.dateSubfolder !== false;
  const folder = useDateSubfolder ? normalizeFolder((baseFolder ? baseFolder + '/' : '') + todayStr()) : baseFolder;
  const tags = normalizeTags(payload.tags !== undefined && payload.tags !== null ? payload.tags : o.tags);

  let fileName = String(payload.fileName || '').trim();
  if (fileName) {
    fileName = fileName.replace(/\.md$/i, '');
    fileName = sanitizeFileName(fileName);
    if (o.datePrefix && !/^\d{4}-\d{2}-\d{2}-/.test(fileName)) fileName = todayStr() + '-' + fileName;
  } else {
    fileName = buildFileName(title, o);
  }
  const relPath = (folder ? folder + '/' : '') + fileName + '.md';

  const markdown = String(payload.markdown || '').trim();
  const selection = String(payload.selection || '').trim();
  const selectionOnly = !!payload.selectionOnly;
  const includeSelection = payload.includeSelection !== undefined ? !!payload.includeSelection : !!o.includeSelection;
  const append = !!o.appendMode && o.mode === 'rest';

  const sourceLineParts = [];
  if (meta.url) {
    const site = meta.siteName || (() => { try { return new URL(meta.url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } })();
    sourceLineParts.push(`来源：[${site || meta.url}](${meta.url})`);
  }
  if (meta.author) sourceLineParts.push(`作者：${meta.author}`);
  if (meta.published) sourceLineParts.push(`发布：${meta.published}`);
  const sourceLine = sourceLineParts.length ? '> ' + sourceLineParts.join(' · ') : '';

  let selectionSection = '';
  if (includeSelection && (selectionOnly ? selection : selection)) {
    selectionSection = (selectionOnly ? '' : '## 选中内容\n\n') + blockquote(selection);
  }

  const bodyParts = [];
  if (selectionOnly) {
    bodyParts.push(selectionSection || '');
  } else {
    if (o.includeTitleHeading && !append) bodyParts.push('# ' + title);
    if (o.includeSourceLine && sourceLine) bodyParts.push(sourceLine);
    if (selectionSection) bodyParts.push(selectionSection);
    if (markdown) bodyParts.push(markdown);
  }
  const body = bodyParts.filter(Boolean).join('\n\n').trim();

  let text;
  if (append) {
    const sectionParts = ['## ' + title];
    if (o.includeSourceLine && sourceLine) sectionParts.push(sourceLine);
    if (selectionSection) sectionParts.push(selectionSection);
    if (markdown) sectionParts.push(markdown);
    text = '\n\n---\n\n' + sectionParts.join('\n\n') + '\n';
  } else {
    let frontmatter = '';
    if (o.includeFrontmatter) {
      const lines = ['---', `title: ${yq(title)}`];
      if (meta.url) lines.push(`source: ${yq(meta.url)}`);
      if (meta.author) lines.push(`author: ${yq(meta.author)}`);
      if (meta.published) lines.push(`published: ${yq(meta.published)}`);
      lines.push(`created: ${yq(new Date().toISOString())}`);
      if (tags.length) {
        lines.push('tags:');
        for (const t of tags) lines.push('  - ' + yq(t));
      }
      lines.push('---');
      frontmatter = lines.join('\n');
    }
    text = (frontmatter ? frontmatter + '\n\n' : '') + body + '\n';
  }

  return {
    title,
    fileName,
    folder,
    relPath,
    tags,
    text,
    wordCount: payload.wordCount || 0
  };
}

/* ---------------- 保存 ---------------- */

function restBase(o) {
  const host = o.host || '127.0.0.1';
  const port = o.port || (o.protocol === 'https' ? 27124 : 27123);
  return `${o.protocol || 'http'}://${host}:${port}`;
}

function encodePath(relPath) {
  return relPath.split('/').filter(Boolean).map(encodeURIComponent).join('/');
}

async function restSave(o, relPath, text, append) {
  if (!o.apiKey) {
    const err = new Error('尚未填写 Local REST API 的 API Key，请先到扩展设置中填写。');
    err.code = 'NO_API_KEY';
    throw err;
  }
  const url = `${restBase(o)}/vault/${encodePath(relPath)}`;
  let res;
  try {
    res = await fetch(url, {
      method: append ? 'POST' : 'PUT',
      headers: {
        Authorization: `Bearer ${o.apiKey}`,
        'Content-Type': 'text/markdown; charset=utf-8'
      },
      body: text
    });
  } catch (e) {
    const err = new Error(`无法连接 Obsidian Local REST API（${restBase(o)}）。请确认 Obsidian 已打开、已启用 Local REST API 插件，并且地址/端口正确。`);
    err.code = 'NETWORK';
    throw err;
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`保存失败：HTTP ${res.status}${body ? ' - ' + body.slice(0, 200) : ''}`);
    err.code = res.status === 401 ? 'UNAUTHORIZED' : 'HTTP';
    throw err;
  }
}

function makeUriParams(o, relPath, extra) {
  const enc = encodeURIComponent;
  const parts = [];
  if (o.vault) parts.push('vault=' + enc(o.vault));
  parts.push('file=' + enc(relPath));
  if (extra && extra.clipboard) parts.push('clipboard=true');
  else if (extra && extra.content !== undefined) parts.push('content=' + enc(extra.content));
  return parts.join('&');
}

const URI_CONTENT_LIMIT = 6000;

/* ---------------- 图片本地化 ---------------- */

const IMG_MAX_BYTES = 10 * 1024 * 1024;
const IMG_TIMEOUT_MS = 10000;
const IMG_CONCURRENCY = 4;

function restoreImageTokens(text, images) {
  let out = String(text || '');
  if (!out || !Array.isArray(images)) return out;
  for (const im of images) {
    if (!im || !im.token || !out.includes(im.token)) continue;
    out = out.split(im.token).join(im.markdown || imageMd(im.alt, im.url, im.title));
  }
  return out;
}

function imageMd(alt, link, title) {
  const a = String(alt || '').replace(/[\n\r]+/g, ' ').replace(/[\[\]]/g, '').trim();
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  return '![' + a + '](' + String(link || '').replace(/\)/g, '%29').replace(/ /g, '%20') + (t ? ' "' + t.replace(/"/g, '\\"') + '"' : '') + ')';
}

function relativeLink(fromDir, toPath) {
  const from = normalizeFolder(fromDir).split('/').filter(Boolean);
  const to = normalizeFolder(toPath).split('/').filter(Boolean);
  const file = to.pop() || '';
  let i = 0;
  while (i < from.length && i < to.length && from[i] === to[i]) i++;
  const parts = [];
  for (let j = i; j < from.length; j++) parts.push('..');
  for (let j = i; j < to.length; j++) parts.push(to[j]);
  parts.push(file);
  return parts.join('/');
}

function detectImageExt(buf, contentType) {
  const b = new Uint8Array(buf);
  const has = (off, str) => {
    if (b.length < off + str.length) return false;
    for (let i = 0; i < str.length; i++) if (b[off + i] !== str.charCodeAt(i)) return false;
    return true;
  };
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (has(0, 'GIF8')) return 'gif';
  if (has(0, 'RIFF') && has(8, 'WEBP')) return 'webp';
  if (has(0, 'BM')) return 'bmp';
  if (b.length >= 12 && has(4, 'ftyp') && (has(8, 'avif') || has(8, 'avis'))) return 'avif';
  if (b.length >= 4 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return 'ico';
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('svg')) return 'svg';
  if (ct.startsWith('image/')) {
    const map = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/gif': 'gif',
      'image/webp': 'webp',
      'image/bmp': 'bmp',
      'image/avif': 'avif',
      'image/x-icon': 'ico',
      'image/vnd.microsoft.icon': 'ico',
      'image/tiff': 'tif'
    };
    return map[ct] || '';
  }
  try {
    const head = new TextDecoder().decode(b.slice(0, 512)).trimStart();
    if (/^<(\?xml[^>]*>\s*)?<svg[\s>]/i.test(head)) return 'svg';
  } catch (e) {}
  return '';
}

async function imageHash12(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(d))
    .slice(0, 6)
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
}

async function fetchImageBytes(url) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), IMG_TIMEOUT_MS) : null;
  try {
    const res = await fetch(url, ctrl ? { signal: ctrl.signal, redirect: 'follow' } : { redirect: 'follow' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const len = parseInt(res.headers.get('content-length') || '0', 10);
    if (len && len > IMG_MAX_BYTES) throw new Error('图片过大');
    const buf = await res.arrayBuffer();
    if (!buf || !buf.byteLength) throw new Error('空响应');
    if (buf.byteLength > IMG_MAX_BYTES) throw new Error('图片过大');
    const ext = detectImageExt(buf, ct);
    if (!ext) throw new Error('不是图片');
    const mime = ct && ct.startsWith('image/') ? ct : 'image/' + (ext === 'jpg' ? 'jpeg' : ext === 'svg' ? 'svg+xml' : ext);
    return { buf, ext, contentType: mime };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function restPutBinary(o, relPath, buf, contentType) {
  const url = `${restBase(o)}/vault/${encodePath(relPath)}`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${o.apiKey}`,
      'Content-Type': contentType || 'application/octet-stream'
    },
    body: buf
  });
  if (!res.ok) {
    let body = '';
    try {
      body = await res.text();
    } catch (e) {}
    throw new Error(`附件保存失败：HTTP ${res.status}${body ? ' - ' + body.slice(0, 120) : ''}`);
  }
}

async function localizeNoteImages(noteText, noteRelPath, images, settings) {
  const stats = { total: 0, localized: 0, failed: 0 };
  let text = String(noteText || '');
  const list = (Array.isArray(images) ? images : []).filter((im) => im && im.token && text.includes(im.token));
  if (!list.length) return { text, stats };
  stats.total = list.length;

  const attachFolder = normalizeFolder(
    settings.attachmentFolder !== undefined && settings.attachmentFolder !== null ? settings.attachmentFolder : 'Clips/_attachments'
  );
  const noteDir = String(noteRelPath || '').split('/').slice(0, -1).join('/');
  const byUrl = new Map();
  const replacements = new Map();

  const upload = (im) => {
    const url = String(im.url || '');
    if (!/^https?:\/\//i.test(url)) return Promise.resolve(null);
    if (!byUrl.has(url)) {
      byUrl.set(
        url,
        (async () => {
          try {
            const { buf, ext, contentType } = await fetchImageBytes(url);
            const hash = await imageHash12(buf);
            const attPath = (attachFolder ? attachFolder + '/' : '') + todayStr() + '/' + hash + '.' + ext;
            await restPutBinary(settings, attPath, buf, contentType);
            return attPath;
          } catch (e) {
            return null;
          }
        })()
      );
    }
    return byUrl.get(url);
  };

  let idx = 0;
  const workers = [];
  for (let w = 0; w < Math.min(IMG_CONCURRENCY, list.length); w++) {
    workers.push(
      (async () => {
        while (idx < list.length) {
          const im = list[idx++];
          const attPath = await upload(im);
          if (attPath) {
            replacements.set(im.token, imageMd(im.alt, relativeLink(noteDir, attPath), im.title));
            stats.localized++;
          } else {
            replacements.set(im.token, im.markdown || imageMd(im.alt, im.url, im.title));
            stats.failed++;
          }
        }
      })()
    );
  }
  await Promise.all(workers);

  for (const im of list) {
    const rep = replacements.get(im.token);
    if (rep !== undefined) text = text.split(im.token).join(rep);
  }
  return { text, stats };
}

async function saveNote(payload, opts) {
  opts = opts || {};
  const stored = await getSettings();
  const settings = { ...stored, ...(payload.settings || {}) };
  const note = renderNote({ ...payload, settings });
  const mode = settings.mode;
  const images = (payload.meta && payload.meta.images) || [];
  let imageStats = null;
  if (mode === 'rest' && settings.localizeImages && settings.apiKey) {
    const localized = await localizeNoteImages(note.text, note.relPath, images, settings);
    note.text = localized.text;
    imageStats = localized.stats;
  } else {
    note.text = restoreImageTokens(note.text, images);
  }

  if (mode === 'uri') {
    if (opts.clipboardSupported) {
      const params = makeUriParams(settings, note.relPath, { clipboard: true });
      return {
        ok: true,
        mode: 'uri',
        relPath: note.relPath,
        text: note.text,
        useClipboard: true,
        uri: 'obsidian://new?' + params
      };
    }
    const params = makeUriParams(settings, note.relPath, { content: note.text });
    const inlineUri = 'obsidian://new?' + params;
    if (inlineUri.length > URI_CONTENT_LIMIT) {
      const err = new Error(`内容较长（URL 约 ${inlineUri.length} 字符），超出 obsidian:// 协议的安全长度。请点击扩展图标用弹窗保存（走剪贴板），或在设置中改用 Local REST API 模式。`);
      err.code = 'URI_TOO_LONG';
      throw err;
    }
    return { ok: true, mode: 'uri', relPath: note.relPath, text: note.text, useClipboard: false, uri: inlineUri };
  }

  await restSave(settings, note.relPath, note.text, settings.appendMode);

  if (settings.openAfterSave) {
    try {
      const enc = encodeURIComponent;
      let openUri = 'obsidian://open?file=' + enc(note.relPath);
      if (settings.vault) openUri += '&vault=' + enc(settings.vault);
      await chrome.tabs.create({ url: openUri, active: true });
    } catch (e) {}
  }

  return { ok: true, mode: 'rest', relPath: note.relPath, text: note.text, wordCount: note.wordCount, imageStats };
}

/* ---------------- 通知 ---------------- */

function notify(title, message) {
  try {
    chrome.notifications.create({
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title,
      message: String(message || '').slice(0, 400)
    }, () => void chrome.runtime.lastError);
  } catch (e) {}
}

/* ---------------- 从标签页提取并保存（右键菜单 / 快捷键） ---------------- */

async function extractFromTab(tabId, selectionOnly) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['lib/markdown.js', 'lib/extract.js']
  });
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: (selOnly) => window.__obsClipExtract.extract({ selectionOnly: selOnly, withSelection: true }),
    args: [!!selectionOnly]
  });
  return results && results[0] ? results[0].result : null;
}

async function saveFromTab(tab, selectionOnly) {
  if (!tab || !tab.id) throw new Error('没有可用的标签页');
  if (!/^(https?|file):/i.test(tab.url || '')) {
    throw new Error('当前页面不支持提取（仅支持 http/https/file 页面）');
  }
  const data = await extractFromTab(tab.id, selectionOnly);
  if (!data) throw new Error('页面内容提取失败');
  if (selectionOnly && !data.selection) throw new Error('当前页面没有选中的文字');

  const settings = await getSettings();
  const result = await saveNote({
    meta: data,
    markdown: data.markdown,
    selection: data.selection,
    title: data.title,
    selectionOnly: selectionOnly,
    includeSelection: selectionOnly ? true : settings.includeSelection,
    wordCount: data.wordCount,
    settings
  }, { clipboardSupported: false });

  if (result.mode === 'uri') {
    // 后台无法可靠写剪贴板，用 tabs.create 打开 obsidian:// 链接。
    // 注意：不能自动关闭这个标签页，否则 Chrome 的外部协议确认框也会跟着消失。
    await chrome.tabs.create({ url: result.uri, active: true });
  }
  return result;
}

function notifyResult(r) {
  const st = r && r.imageStats;
  const imgTip = st && st.total ? `\n图片：${st.localized}/${st.total} 已本地化` + (st.failed ? `，${st.failed} 张保留原链接` : '') : '';
  if (r && r.mode === 'uri') {
    notify('已发送到 Obsidian', '请在浏览器弹出的确认框中点击「打开 Obsidian」：\n' + r.relPath);
  } else {
    notify('已保存到 Obsidian', r.relPath + imgTip);
  }
}

/* ---------------- 右键菜单 ---------------- */

function createMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'save-page',
      title: '保存此页面到 Obsidian',
      contexts: ['page', 'link', 'image', 'video', 'audio']
    });
    chrome.contextMenus.create({
      id: 'save-selection',
      title: '保存选中文字到 Obsidian',
      contexts: ['selection']
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  createMenus();
});

chrome.runtime.onStartup.addListener(() => {
  createMenus();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const selectionOnly = info.menuItemId === 'save-selection';
  if (selectionOnly && !info.selectionText) return;
  saveFromTab(tab, selectionOnly)
    .then((r) => {
      notifyResult(r);
    })
    .catch((e) => {
      notify('保存失败', e.message || String(e));
    });
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'save-page') return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const r = await saveFromTab(tab, false);
    notifyResult(r);
  } catch (e) {
    notify('保存失败', e.message || String(e));
  }
});

/* ---------------- 消息 ---------------- */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      switch (msg && msg.type) {
        case 'getSettings':
          sendResponse({ ok: true, settings: await getSettings(), defaults: DEFAULTS });
          break;

        case 'render': {
          const payload = msg.payload || {};
          const rendered = renderNote(payload);
          rendered.text = restoreImageTokens(rendered.text, (payload.meta && payload.meta.images) || []);
          sendResponse({ ok: true, ...rendered });
          break;
        }

        case 'save':
          sendResponse(await saveNote(msg.payload || {}, { clipboardSupported: !!msg.clipboardSupported }));
          break;

        case 'testConnection': {
          const o = { ...(await getSettings()), ...(msg.settings || {}) };
          if (o.mode === 'uri') {
            sendResponse({ ok: true, message: 'URI 模式无需测试连接；点击保存时会直接唤起 Obsidian。' });
            break;
          }
          if (!o.apiKey) throw new Error('请先填写 API Key');
          let res;
          try {
            res = await fetch(`${restBase(o)}/vault/`, {
              headers: { Authorization: `Bearer ${o.apiKey}` }
            });
          } catch (e) {
            throw new Error(`无法连接到 ${restBase(o)}，请确认 Obsidian 已打开且 Local REST API 插件已启用（HTTP 端口默认 27123）。`);
          }
          if (res.status === 401) throw new Error('API Key 无效（HTTP 401）');
          if (!res.ok) throw new Error(`服务返回 HTTP ${res.status}`);
          let count = '';
          try {
            const files = await res.json();
            if (Array.isArray(files)) count = `，Vault 中约有 ${files.length} 个文件`;
          } catch (e) {}
          sendResponse({ ok: true, message: `连接成功${count}` });
          break;
        }

        case 'openOptions':
          await chrome.runtime.openOptionsPage();
          sendResponse({ ok: true });
          break;

        case 'notify':
          notify(msg.title || 'Obsidian 网页剪藏', msg.message || '');
          sendResponse({ ok: true });
          break;

        default:
          sendResponse({ ok: false, error: '未知消息类型' });
      }
    } catch (e) {
      sendResponse({ ok: false, error: e && e.message ? e.message : String(e), code: e && e.code });
    }
  })();
  return true;
});
