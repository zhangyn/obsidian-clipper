/* HTML -> Markdown 转换器（无依赖，供内容脚本注入使用） */
(function () {
  if (window.__obsClipMd) return;

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'SVG',
    'CANVAS', 'FORM', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'TEMPLATE',
    'NAV', 'FOOTER', 'ASIDE', 'DIALOG', 'LINK', 'META'
  ]);

  const BLOCK_TAGS = new Set([
    'ADDRESS', 'ARTICLE', 'DIV', 'DL', 'FIELDSET', 'FIGCAPTION', 'FIGURE',
    'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR',
    'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'UL'
  ]);

  function escapeMd(text) {
    return text
      .replace(/\\/g, '\\\\')
      .replace(/([`*_\[\]])/g, '\\$1')
      .replace(/~~/g, '\\~\\~');
  }

  function absUrl(url, base) {
    if (!url) return '';
    const u = String(url).trim();
    if (!u || /^(javascript|mailto|tel):/i.test(u)) return '';
    if (/^data:/i.test(u)) return u.length > 2000 ? '' : u;
    try {
      return new URL(u, base).href;
    } catch (e) {
      return u;
    }
  }

  function cleanInline(s) {
    return s
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, ' ')
      .replace(/\s+([,.;:!?，。；：！？])/g, '$1')
      .trim();
  }

  function getCodeLanguage(pre) {
    const code = pre.querySelector('code');
    const cls = (code && code.className) || pre.className || '';
    const m = /(?:language|lang)-([\w+#.-]+)/i.exec(cls);
    return m ? m[1] : '';
  }

  function convert(root, baseUrl, opts) {
    opts = opts || {};
    const images = Array.isArray(opts.images) ? opts.images : null;
    const preBlocks = [];
    let preSeq = 0;

    function protectPre(text) {
      const token = '\u0000PRE' + preSeq++ + '\u0000';
      preBlocks.push({ token, text });
      return token;
    }

    function walk(node, ctx) {
      if (node.nodeType === 3) {
        let t = node.nodeValue || '';
        if (ctx.pre) return t;
        t = t.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ');
        if (!t.trim()) return t;
        return escapeMd(t);
      }
      if (node.nodeType !== 1) return '';
      const tag = node.tagName;
      if (SKIP_TAGS.has(tag)) return '';
      if (tag === 'BR') return '\\\n';

      if (/^H[1-6]$/.test(tag)) {
        const level = Number(tag[1]);
        const text = inline(node, { ...ctx, heading: true }).replace(/\n+/g, ' ').trim();
        if (!text) return '';
        return '\n\n' + '#'.repeat(level) + ' ' + text + '\n\n';
      }

      switch (tag) {
        case 'P': {
          const inner = inline(node, ctx).trim();
          if (!inner) return '';
          // 防止 <p> 嵌套块级元素（如 p 里的 figure）
          if (inner.includes('\n\n')) return '\n\n' + inner + '\n\n';
          return '\n\n' + inner + '\n\n';
        }
        case 'HR':
          return '\n\n---\n\n';
        case 'STRONG':
        case 'B': {
          const inner = inline(node, ctx).trim();
          return inner ? '**' + inner + '**' : '';
        }
        case 'EM':
        case 'I': {
          const inner = inline(node, ctx).trim();
          return inner ? '*' + inner + '*' : '';
        }
        case 'DEL':
        case 'S':
        case 'STRIKE': {
          const inner = inline(node, ctx).trim();
          return inner ? '~~' + inner + '~~' : '';
        }
        case 'CODE': {
          if (ctx.pre) return node.textContent || '';
          const text = (node.textContent || '').trim();
          if (!text) return '';
          const fence = text.includes('`') ? '``' : '`';
          const pad = text.includes('`') ? ' ' : '';
          return fence + pad + text + pad + fence;
        }
        case 'PRE': {
          const text = (node.textContent || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
          if (!text.trim()) return '';
          const lang = getCodeLanguage(node);
          const fence = text.includes('```') ? '````' : '```';
          const block = '\n\n' + fence + lang + '\n' + text + '\n' + fence + '\n\n';
          return protectPre(block);
        }
        case 'BLOCKQUOTE': {
          const inner = blockChildren(node, ctx).trim();
          if (!inner) return '';
          const quoted = inner
            .split('\n')
            .map((line) => (line ? '> ' + line : '>'))
            .join('\n');
          return '\n\n' + quoted + '\n\n';
        }
        case 'UL':
        case 'OL':
          return '\n\n' + list(node, ctx, '') + '\n\n';
        case 'A': {
          const href = absUrl(node.getAttribute('href'), baseUrl);
          const inner = inline(node, ctx).trim();
          if (!href) return inner;
          if (!inner) return href;
          const title = (node.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
          const label = inner.replace(/\n/g, ' ');
          const isImageOnly = node.children.length === 1 && node.children[0].tagName === 'IMG';
          if (isImageOnly) return inner;
          return '[' + label + '](' + href.replace(/\)/g, '%29').replace(/ /g, '%20') + (title ? ' "' + title.replace(/"/g, '\\"') + '"' : '') + ')';
        }
        case 'IMG': {
          const src = pickImageSrc(node, baseUrl);
          if (!src) return '';
          const alt = (node.getAttribute('alt') || '').replace(/[\n\r]+/g, ' ').replace(/[\[\]]/g, '').trim();
          const title = (node.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
          const original = '![' + alt + '](' + src.replace(/\)/g, '%29').replace(/ /g, '%20') + (title ? ' "' + title.replace(/"/g, '\\"') + '"' : '') + ')';
          if (!images) return original;
          const token = '\u0003IMG' + images.length + '\u0003';
          images.push({ token, url: src, alt, title, markdown: original });
          return token;
        }
        case 'FIGURE': {
          const parts = [];
          for (const child of node.children) {
            if (child.tagName === 'FIGCAPTION') {
              const cap = inline(child, ctx).trim();
              if (cap) parts.push('*' + cap + '*');
            } else {
              const md = walk(child, ctx).trim();
              if (md) parts.push(md);
            }
          }
          return parts.length ? '\n\n' + parts.join('\n\n') + '\n\n' : '';
        }
        case 'TABLE':
          return '\n\n' + table(node, ctx) + '\n\n';
        case 'DL': {
          const lines = [];
          for (const child of node.children) {
            const t = inline(child, ctx).trim();
            if (!t) continue;
            if (child.tagName === 'DT') lines.push('\n**' + t + '**');
            else if (child.tagName === 'DD') lines.push(': ' + t);
          }
          return lines.length ? '\n\n' + lines.join('\n') + '\n\n' : '';
        }
        case 'FIGCAPTION':
        case 'CAPTION': {
          const inner = inline(node, ctx).trim();
          return inner ? '\n\n*' + inner + '*\n\n' : '';
        }
        default: {
          if (BLOCK_TAGS.has(tag)) return blockChildren(node, ctx);
          return walkChildren(node, ctx);
        }
      }
    }

    function walkChildren(node, ctx) {
      let out = '';
      for (const child of node.childNodes) out += walk(child, ctx);
      return out;
    }

    // 只处理行内内容：硬换行（\\\n）保留，其余换行折叠成空格
    function inline(node, ctx) {
      return walkChildren(node, ctx)
        .replace(/\\\n/g, '\u0002')
        .replace(/\n+/g, ' ')
        .replace(/\u0002/g, '\\\n');
    }

    // 处理块级容器；若只含行内内容则作为段落返回
    function blockChildren(node, ctx) {
      return walkChildren(node, ctx);
    }

    function pickImageSrc(img, base) {
      const attrs = ['data-src', 'data-original', 'data-actualsrc', 'data-lazy-src', 'data-url', 'src'];
      for (const a of attrs) {
        const v = img.getAttribute(a);
        if (!v) continue;
        if (a === 'src' && /^data:image\/gif;base64,R0lGOD/i.test(v)) continue; // 占位图
        const u = absUrl(v, base);
        if (u) return u;
      }
      const srcset = img.getAttribute('srcset') || img.getAttribute('data-srcset');
      if (srcset) {
        const first = srcset.split(',')[0].trim().split(/\s+/)[0];
        return absUrl(first, base);
      }
      return '';
    }

    function list(node, ctx, indent) {
      const ordered = node.tagName === 'OL';
      let idx = parseInt(node.getAttribute('start') || '1', 10);
      if (isNaN(idx)) idx = 1;
      const lines = [];
      for (const li of node.children) {
        if (li.tagName !== 'LI') continue;
        const marker = ordered ? idx++ + '. ' : '- ';
        const nested = [];
        let text = '';
        for (const child of li.childNodes) {
          if (child.nodeType === 1 && (child.tagName === 'UL' || child.tagName === 'OL')) {
            nested.push(child);
          } else {
            text += walk(child, ctx);
          }
        }
        text = text
          .replace(/\n{2,}/g, '\n')
          .replace(/\n/g, '\n' + indent + '  ')
          .trim();
        if (!text) {
          lines.push(indent + marker.trimEnd());
        } else {
          lines.push(indent + marker + text);
        }
        for (const n of nested) {
          const sub = list(n, ctx, indent + '  ');
          if (sub) lines.push(sub);
        }
      }
      return lines.join('\n');
    }

    function table(tbl, ctx) {
      const rows = [];
      const trs = tbl.querySelectorAll('tr');
      for (const tr of trs) {
        const cells = [];
        for (const cell of tr.children) {
          if (cell.tagName !== 'TD' && cell.tagName !== 'TH') continue;
          let text = inline(cell, ctx).trim();
          text = text.replace(/\|/g, '\\|').replace(/\n+/g, '<br>');
          cells.push(text);
        }
        if (cells.length) rows.push(cells);
      }
      if (!rows.length) return '';
      const width = Math.max(...rows.map((r) => r.length));
      for (const r of rows) while (r.length < width) r.push('');
      const out = [];
      out.push('| ' + rows[0].join(' | ') + ' |');
      out.push('| ' + rows[0].map(() => '---').join(' | ') + ' |');
      for (let i = 1; i < rows.length; i++) {
        out.push('| ' + rows[i].join(' | ') + ' |');
      }
      return out.join('\n');
    }

    let md = walk(root, { pre: false });
    md = md.replace(/\u0000PRE(\d+)\u0000/g, (_, n) => preBlocks[Number(n)].text);
    return cleanup(md);
  }

  function cleanup(md) {
    // 保护围栏代码块
    const fences = [];
    md = md.replace(/(`{3,})[^\n]*\n[\s\S]*?\n\1/g, (m) => {
      const token = '\u0001FENCE' + fences.length + '\u0001';
      fences.push(m);
      return token;
    });

    md = md
      .replace(/\r\n?/g, '\n')
      .replace(/\u00a0/g, ' ')
      .replace(/\n[ \t]+\n/g, '\n\n')
      .split('\n')
      .map((line) => (/^(\s{2,}|\s*([-*+]|\d+\.)\s)/.test(line) ? line.replace(/[ \t]+$/, '') : line.trim()))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n');

    // 清理空链接、空加粗等残留
    md = md
      .replace(/\[\s*\]\([^)]*\)/g, '')
      .replace(/\*\*\s*\*\*/g, '')
      .replace(/^\s+|\s+$/g, '');

    md = md.replace(/\u0001FENCE(\d+)\u0001/g, (_, n) => fences[Number(n)]);
    md = md.replace(/\n{3,}/g, '\n\n');
    return md.trim();
  }

  window.__obsClipMd = { convert, escapeMd };
})();
