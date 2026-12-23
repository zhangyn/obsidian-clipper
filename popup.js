/* Obsidian 网页剪藏 - Popup */
const $ = (id) => document.getElementById(id);

let settings = null;
let extractData = null;
let activeTab = null;
let currentPreview = '';

function send(msg) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (res) => {
      const err = chrome.runtime.lastError;
      if (err) return reject(new Error(err.message));
      resolve(res || {});
    });
  });
}

function setStatus(kind, text) {
  const el = $('status');
  el.className = 'status ' + kind;
  el.textContent = text;
  el.classList.remove('hidden');
}

function showError(text) {
  $('loading').classList.add('hidden');
  $('content').classList.add('hidden');
  const box = $('errorBox');
  box.textContent = text;
  box.classList.remove('hidden');
}

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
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

function updateModeText() {
  if (!settings) return;
  if (settings.mode === 'uri') {
    $('modeText').textContent = 'obsidian:// 协议' + (settings.vault ? ' · ' + settings.vault : ' · 最近使用的 Vault');
  } else {
    $('modeText').textContent = `Local REST API · ${settings.protocol}://${settings.host}:${settings.port}`;
  }
}

async function injectAndExtract(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['lib/markdown.js', 'lib/extract.js']
  });
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => window.__obsClipExtract.extract({ selectionOnly: false, withSelection: true })
  });
  return results && results[0] ? results[0].result : null;
}

function currentSelectionMode() {
  const box = $('selectionBox');
  if (box.classList.contains('hidden')) return { selectionOnly: false, includeSelection: false };
  return {
    selectionOnly: $('selectionOnly').checked,
    includeSelection: $('includeSelection').checked || $('selectionOnly').checked
  };
}

function restoreImageTokens(text, images) {
  let out = String(text || '');
  if (!out || !Array.isArray(images)) return out;
  for (const im of images) {
    if (!im || !im.token || !out.includes(im.token)) continue;
    out = out.split(im.token).join(im.markdown || `![${im.alt || ''}](${im.url || ''})`);
  }
  return out;
}

function refreshPreview() {
  if (!extractData) return;
  const mode = currentSelectionMode();
  let text = '';
  if (mode.selectionOnly) {
    text = extractData.selection || '';
  } else {
    text = restoreImageTokens(extractData.markdown || '', extractData.images);
  }
  if (!text) {
    currentPreview = '';
    $('preview').textContent = '（没有可预览的正文内容）';
    $('previewMore').textContent = '';
    return;
  }
  const limit = 900;
  currentPreview = text;
  $('preview').textContent = text.slice(0, limit) + (text.length > limit ? ' …' : '');
  $('previewMore').textContent = text.length > limit ? `共 ${text.length} 字符` : '';
}

function fillUI() {
  const data = extractData;
  $('pageTitle').textContent = data.title || activeTab.title || '未命名页面';
  $('pageUrl').textContent = data.url || activeTab.url || '';
  $('pageUrl').title = data.url || activeTab.url || '';

  const stats = [];
  if (data.wordCount) stats.push(`${data.wordCount} 字`);
  if (data.charCount) stats.push(`${data.charCount} 字符`);
  const min = Math.max(1, Math.ceil((data.wordCount || 0) / 300));
  if (data.wordCount) stats.push(`约 ${min} 分钟`);
  $('metaStats').textContent = stats.join(' · ');
  const authorBits = [];
  if (data.author) authorBits.push('作者：' + data.author);
  if (data.published) authorBits.push('发布：' + String(data.published).slice(0, 10));
  $('metaAuthor').textContent = authorBits.join(' · ');

  let name = sanitizeFileName(data.title || activeTab.title || '未命名笔记');
  if (settings.datePrefix) name = todayStr() + '-' + name;
  $('fileName').value = name;
  $('folder').value = settings.folder || '';
  $('tags').value = settings.tags || '';

  const sel = (data.selection || '').trim();
  if (sel) {
    $('selectionBox').classList.remove('hidden');
    $('selectionLen').textContent = `(${sel.length} 字)`;
    $('includeSelection').checked = !!settings.includeSelection;
    $('selectionOnly').checked = !!settings.selectionOnlyDefault;
    if (!settings.includeSelection) $('includeSelection').checked = true;
  }

  refreshPreview();

  $('loading').classList.add('hidden');
  $('content').classList.remove('hidden');
  $('saveBtn').disabled = false;
  $('saveBtn').focus();
}

function buildPayload() {
  const mode = currentSelectionMode();
  const data = extractData || {};
  return {
    meta: data,
    markdown: data.markdown || '',
    selection: data.selection || '',
    title: data.title || activeTab.title || '未命名笔记',
    fileName: $('fileName').value.trim(),
    folder: $('folder').value.trim(),
    tags: $('tags').value.trim(),
    selectionOnly: mode.selectionOnly,
    includeSelection: mode.includeSelection,
    wordCount: data.wordCount || 0,
    settings
  };
}

function openObsidianUri(uri) {
  const a = document.createElement('a');
  a.href = uri;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 100);
}

async function doSave() {
  if (!extractData) return;
  const btn = $('saveBtn');
  btn.disabled = true;
  setStatus('info', '正在保存…');

  try {
    const payload = buildPayload();
    const res = await send({
      type: 'save',
      payload,
      clipboardSupported: settings.mode === 'uri'
    });
    if (!res.ok) throw new Error(res.error || '保存失败');

    if (res.mode === 'uri') {
      let uri = res.uri;
      if (res.useClipboard) {
        let clipboardOk = false;
        try {
          await navigator.clipboard.writeText(res.text);
          clipboardOk = true;
        } catch (e) {
          clipboardOk = false;
        }
        if (!clipboardOk) {
          const res2 = await send({ type: 'save', payload, clipboardSupported: false });
          if (!res2.ok) throw new Error(res2.error || '保存失败');
          uri = res2.uri;
        }
      }
      openObsidianUri(uri);
      setStatus('ok', '已生成笔记：' + res.relPath + '\n请在浏览器弹出的确认框中点击「打开 Obsidian」。\n（勾选「始终允许」后再点一次，之后就不会再询问）');
      btn.disabled = false;
      // 不要自动 window.close()：弹窗一旦关闭，Chrome 的外部协议确认框也会一起消失
      return;
    }

    const imgTip =
      res.imageStats && res.imageStats.total
        ? `\n图片：${res.imageStats.localized}/${res.imageStats.total} 张已下载到本地` +
          (res.imageStats.failed ? `，${res.imageStats.failed} 张失败已保留原链接` : '')
        : '';
    setStatus('ok', '已保存到 Obsidian：' + res.relPath + imgTip);
    btn.disabled = false;
  } catch (e) {
    setStatus('err', e.message || String(e));
    btn.disabled = false;
  }
}

async function doCopy() {
  if (!extractData) return;
  try {
    const res = await send({ type: 'render', payload: buildPayload() });
    if (!res.ok) throw new Error(res.error || '生成失败');
    await navigator.clipboard.writeText(res.text);
    setStatus('ok', `已复制 Markdown（${res.text.length} 字符），可直接粘贴到 Obsidian。`);
  } catch (e) {
    setStatus('err', e.message || String(e));
  }
}

async function init() {
  try {
    const res = await send({ type: 'getSettings' });
    settings = res.settings;
    updateModeText();

    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTab = tabs && tabs[0];
    if (!activeTab) {
      showError('找不到当前标签页。');
      return;
    }
    if (!/^(https?|file):/i.test(activeTab.url || '')) {
      showError('当前页面不支持剪藏（浏览器内置页面、扩展商店等页面无法注入脚本）。\n请切换到普通网页后重试。');
      return;
    }

    extractData = await injectAndExtract(activeTab.id);
    if (!extractData) {
      showError('页面内容提取失败。');
      return;
    }
    fillUI();
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    if (/Cannot access|cannot be scripted|Missing host permission|chrome:\/\//i.test(msg)) {
      showError('无法访问此页面（浏览器内置页面、Chrome 商店等受限页面不允许扩展运行）。\n请切换到普通网页后重试。');
    } else {
      showError('初始化失败：' + msg);
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  $('saveBtn').addEventListener('click', doSave);
  $('copyBtn').addEventListener('click', doCopy);
  $('openOptions').addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
  $('includeSelection').addEventListener('change', () => {
    if ($('includeSelection').checked === false && $('selectionOnly').checked) {
      $('includeSelection').checked = true;
    }
  });
  $('selectionOnly').addEventListener('change', () => {
    if ($('selectionOnly').checked) $('includeSelection').checked = true;
    refreshPreview();
  });
  $('includeSelection').addEventListener('change', refreshPreview);
  $('fileName').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') doSave();
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') doSave();
  });
  init();
});
