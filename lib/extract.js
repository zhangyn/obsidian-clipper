/* 网页正文抽取（Readability 精简版）+ 元数据收集 → 供 popup / background 调用 */
(function () {
  if (window.__obsClipExtract) return;

  const NEG_SELECTOR = [
    'nav', 'footer', 'aside', 'form', 'button', 'dialog',
    '[role="navigation"]', '[role="complementary"]', '[role="banner"]', '[role="dialog"]',
    '[aria-hidden="true"]', '[hidden]',
    '.comment', '#comments', '.comments', '.share', '.social', '.social-share',
    '.related', '.recommend', '.recommended', '.ad', '.ads', '.adsbygoogle',
    '.advertisement', '.promo', '.breadcrumb', '.breadcrumbs', '.cookie-banner',
    '.newsletter', '.subscribe', '.popup', '.modal', '.sidebar', '.toolbar',
    '.pagination', '.pager', '.author-bio', '.copyright', '.post-nav',
    '.post-navigation', '.tags-list', '.widget', '#sidebar', '#footer', '#header'
  ].join(',');

  const NEG_WORD = /(comment|sidebar|footer|nav|menu|advert|adsbygoogle|\bads?\b|share|social|related|recommend|promo|breadcrumb|cookie|banner|popup|modal|paywall|subscribe|newsletter|toolbar|pagination|pager|widget|sponsor)/i;
  const POS_WORD = /(article|content|main|post|entry|blog|story|text|rich_media|markdown|prose|detail|body)/i;

  function metaContent(names) {
    for (const n of names) {
      const el =
        document.querySelector(`meta[property="${n}"]`) ||
        document.querySelector(`meta[name="${n}"]`) ||
        document.querySelector(`meta[itemprop="${n}"]`);
      if (el && el.content && el.content.trim()) return el.content.trim();
    }
    return '';
  }

  function collectMeta() {
    const url = location.href;
    let title =
      metaContent(['og:title', 'twitter:title', 'title']) ||
      (document.querySelector('h1') && document.querySelector('h1').innerText.trim()) ||
      document.title ||
      url;
    title = title.replace(/\s+/g, ' ').trim();

    let author = metaContent(['author', 'article:author', 'twitter:creator', 'byl']);
    // 过滤掉作者为 URL 的情况
    if (/^https?:\/\//i.test(author)) {
      const m = /\/(?:u|user|profile|@)\/?([^/?#]+)/i.exec(author);
      author = m ? m[1] : '';
    }
    author = author.replace(/^@/, '').trim();

    let published =
      metaContent(['article:published_time', 'datePublished', 'og:published_time', 'pubdate', 'publishdate', 'date']) || '';
    if (!published) {
      const t = document.querySelector('time[datetime]');
      if (t) published = t.getAttribute('datetime') || '';
    }
    if (!published) {
      const m = /\/(20\d{2})\/(\d{1,2})\/(\d{1,2})\//.exec(location.pathname);
      if (m) published = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    }
    published = String(published).trim();

    let siteName = metaContent(['og:site_name', 'application-name', 'twitter:site']);
    if (!siteName) siteName = location.hostname.replace(/^www\./, '');
    siteName = siteName.replace(/^@/, '').trim();

    const description = metaContent(['og:description', 'twitter:description', 'description']);

    return { title, url, author, published, siteName, description };
  }

  function stripTag(el) {
    if (!el) return;
    el.querySelectorAll('script,style,noscript,iframe,svg,canvas,form,nav,footer,header,aside,dialog,template,button,input,select,textarea,link,meta,object,embed').forEach((n) => n.remove());
    el.querySelectorAll('[hidden],[aria-hidden="true"]').forEach((n) => n.remove());
    el.querySelectorAll('[style]').forEach((n) => {
      const s = (n.getAttribute('style') || '').toLowerCase().replace(/\s+/g, '');
      if (s.includes('display:none') || s.includes('visibility:hidden')) n.remove();
    });
  }

  function weightOf(el) {
    if (!el || el.nodeType !== 1) return 0;
    const cls = String(el.className || '') + ' ' + (el.id || '');
    let w = 0;
    if (POS_WORD.test(cls)) w += 25;
    if (NEG_WORD.test(cls)) w -= 25;
    if (el.tagName === 'ARTICLE' || el.tagName === 'MAIN') w += 20;
    if (el.tagName === 'BODY') w -= 10;
    return w;
  }

  function pickRoot(clone) {
    const scores = new Map();
    const add = (el, s) => {
      if (!el || el.nodeType !== 1) return;
      scores.set(el, (scores.get(el) || 0) + s);
    };

    clone.querySelectorAll('p,pre,td,blockquote').forEach((el) => {
      const text = (el.textContent || '').trim();
      if (text.length < 25) return;
      const punct = (text.match(/[，,。.;；!！?？]/g) || []).length;
      const score = 1 + punct + Math.min(text.length / 100, 3);
      const parent = el.parentElement;
      add(parent, score + weightOf(parent));
      if (parent && parent.parentElement) add(parent.parentElement, score / 2 + weightOf(parent.parentElement));
    });
    clone.querySelectorAll('article,main,[role="main"]').forEach((el) => add(el, 30 + weightOf(el)));

    let best = null;
    let bestScore = -Infinity;
    for (const [el, s] of scores) {
      if (!clone.contains(el)) continue;
      if (s > bestScore) {
        best = el;
        bestScore = s;
      }
    }
    return best;
  }

  function cleanRoot(root) {
    root.querySelectorAll(NEG_SELECTOR).forEach((n) => n.remove());
    // 去掉高链接密度的列表/模块
    root.querySelectorAll('div,section,ul').forEach((el) => {
      if (el === root) return;
      const text = (el.textContent || '').trim();
      if (text.length < 60) return;
      let linkLen = 0;
      el.querySelectorAll('a').forEach((a) => (linkLen += (a.textContent || '').trim().length));
      const pCount = el.querySelectorAll('p').length;
      if (pCount === 0 && linkLen / text.length > 0.65) el.remove();
    });
    // 去掉破坏结构的负面属性元素
    root.querySelectorAll('[class],[id]').forEach((el) => {
      if (el === root) return;
      const cls = String(el.className || '') + ' ' + (el.id || '');
      if (NEG_WORD.test(cls) && !POS_WORD.test(cls)) {
        const text = (el.textContent || '').trim();
        if (text.length > 0) el.remove();
      }
    });
  }

  function countWords(md) {
    const cjk = (md.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
    const latin = (md.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, ' ').match(/[A-Za-z0-9_'-]+/g) || []).length;
    return cjk + latin;
  }

  function extract(opts) {
    opts = opts || {};
    const meta = collectMeta();
    const converter = window.__obsClipMd;
    let selection = '';
    try {
      selection = (window.getSelection() ? window.getSelection().toString() : '').trim();
    } catch (e) {}

    const result = {
      ...meta,
      markdown: '',
      images: [],
      selection: opts.withSelection ? selection : '',
      wordCount: 0,
      charCount: 0,
      selectionOnly: !!opts.selectionOnly
    };

    if (opts.selectionOnly) {
      result.markdown = '';
      result.wordCount = countWords(selection);
      result.charCount = selection.length;
      return result;
    }

    const body = document.body;
    if (!body) return result;

    let md = '';
    let images = [];
    try {
      const clone = body.cloneNode(true);
      stripTag(clone);
      const root = pickRoot(clone) || clone.querySelector('article') || clone.querySelector('main') || clone;
      cleanRoot(root);
      const collected = [];
      md = converter.convert(root, location.href, { images: collected });
      images = collected;
      if (md.length < 200) {
        // 回退：整页正文
        const full = body.cloneNode(true);
        stripTag(full);
        full.querySelectorAll(NEG_SELECTOR).forEach((n) => n.remove());
        const fullImages = [];
        const fullMd = converter.convert(full, location.href, { images: fullImages });
        if (fullMd.length > md.length) {
          md = fullMd;
          images = fullImages;
        }
      }
    } catch (e) {
      md = '';
      images = [];
    }

    if (!md) {
      try {
        const fallbackImages = [];
        md = converter.convert(body, location.href, { images: fallbackImages });
        images = fallbackImages;
      } catch (e) {
        images = [];
      }
    }

    result.markdown = md;
    result.images = images;
    result.wordCount = countWords(md);
    result.charCount = md.length;
    return result;
  }

  window.__obsClipExtract = { extract };
})();
