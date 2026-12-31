/* Obsidian 网页剪藏 - Options */
const $ = (id) => document.getElementById(id);

const TEXT_KEYS = ['vault', 'protocol', 'host', 'port', 'apiKey', 'folder', 'attachmentFolder', 'tags'];
const BOOL_KEYS = [
  'includeFrontmatter', 'includeTitleHeading', 'includeSourceLine',
  'includeSelection', 'selectionOnlyDefault', 'datePrefix', 'dateSubfolder', 'appendMode', 'openAfterSave', 'localizeImages'
];
let defaults = null;

function send(msg) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (res) => {
      const err = chrome.runtime.lastError;
      if (err) return reject(new Error(err.message));
      resolve(res || {});
    });
  });
}

function currentMode() {
  const checked = document.querySelector('input[name="mode"]:checked');
  return checked ? checked.value : 'rest';
}

function refreshModeUI() {
  const mode = currentMode();
  $('restFields').classList.toggle('hidden', mode !== 'rest');
  $('uriFields').classList.toggle('hidden', mode !== 'uri');
  document.querySelectorAll('.rest-only').forEach((el) => el.classList.toggle('hidden', mode !== 'rest'));
  document.querySelectorAll('.mode-option').forEach((el) => {
    el.classList.toggle('selected', el.querySelector('input').checked);
  });
}

function collect() {
  const out = { mode: currentMode() };
  for (const k of TEXT_KEYS) {
    let v = $(k).value;
    if (k === 'port') v = parseInt(v, 10) || (out.protocol === 'https' ? 27124 : 27123);
    out[k] = typeof v === 'string' ? v.trim() : v;
  }
  for (const k of BOOL_KEYS) out[k] = !!$(k).checked;
  return out;
}

function fill(settings) {
  const mode = settings.mode === 'uri' ? 'uri' : 'rest';
  document.querySelector(`input[name="mode"][value="${mode}"]`).checked = true;
  for (const k of TEXT_KEYS) {
    if ($(k)) $(k).value = settings[k] !== undefined && settings[k] !== null ? settings[k] : '';
  }
  for (const k of BOOL_KEYS) {
    if ($(k)) $(k).checked = !!settings[k];
  }
  refreshModeUI();
}

async function load() {
  const res = await send({ type: 'getSettings' });
  if (!res.ok) throw new Error(res.error || '读取设置失败');
  defaults = res.defaults;
  fill(res.settings);
}

async function save() {
  const data = collect();
  if (data.mode === 'rest' && !data.host) data.host = '127.0.0.1';
  if (data.mode === 'rest' && !data.port) data.port = data.protocol === 'https' ? 27124 : 27123;
  await chrome.storage.local.set(data);
  const el = $('saveResult');
  el.className = 'save-result';
  el.textContent = '✓ 设置已保存';
  setTimeout(() => {
    if (el.textContent === '✓ 设置已保存') el.textContent = '';
  }, 2500);
  return data;
}

async function testConnection() {
  const el = $('testResult');
  el.className = 'test-result';
  el.textContent = '正在测试…';
  const data = collect();
  const res = await send({ type: 'testConnection', settings: data });
  if (res.ok) {
    el.className = 'test-result ok';
    el.textContent = '✓ ' + res.message;
  } else {
    el.className = 'test-result err';
    el.textContent = '✗ ' + (res.error || '连接失败');
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  try {
    await load();
  } catch (e) {
    $('saveResult').className = 'save-result err';
    $('saveResult').textContent = '读取设置失败：' + e.message;
  }

  document.querySelectorAll('input[name="mode"]').forEach((r) => {
    r.addEventListener('change', refreshModeUI);
  });

  // 切换协议时，如果端口还是另一个协议的默认端口，自动跟着换
  $('protocol').addEventListener('change', () => {
    const port = parseInt($('port').value, 10);
    if (port === 27123 && $('protocol').value === 'https') $('port').value = 27124;
    else if (port === 27124 && $('protocol').value === 'http') $('port').value = 27123;
  });

  $('toggleKey').addEventListener('click', () => {
    const input = $('apiKey');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    $('toggleKey').textContent = show ? '隐藏' : '显示';
  });

  $('saveBtn').addEventListener('click', save);
  $('resetBtn').addEventListener('click', async () => {
    if (!defaults) return;
    if (!confirm('确定要把所有设置恢复为默认值吗？')) return;
    const { mode, ...rest } = defaults;
    await chrome.storage.local.set({ ...rest, mode: 'rest' });
    fill({ ...defaults });
    const el = $('saveResult');
    el.className = 'save-result';
    el.textContent = '已恢复默认设置';
  });
  $('testBtn').addEventListener('click', testConnection);

  // 回车快速保存
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') save();
  });
});
