// 富文本只保留这几种格式；粘贴进来的网页、Word 内容和存储前的内容都过一遍。
const KEEP = { P: 'p', DIV: 'div', H1: 'h1', H2: 'h2', H3: 'h3', H4: 'h3', H5: 'h3', H6: 'h3',
  UL: 'ul', OL: 'ol', LI: 'li', BLOCKQUOTE: 'blockquote', B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', BR: 'br' };
const DROP = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE', 'HEAD', 'IFRAME', 'OBJECT', 'EMBED',
  'SVG', 'MATH', 'NOSCRIPT', 'TEMPLATE', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA']);
const SAFE_HREF = /^(https?:|mailto:)/i;

const parse = (html) => new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html').body;

function clean(src, dst) {
  for (const n of src.childNodes) {
    if (n.nodeType === 3) { dst.appendChild(document.createTextNode(n.textContent)); continue; }
    if (n.nodeType !== 1 || DROP.has(n.tagName)) continue;
    let el = null;
    if (n.tagName === 'A') {
      const href = (n.getAttribute('href') || '').trim();
      if (SAFE_HREF.test(href)) { el = document.createElement('a'); el.setAttribute('href', href); }
    } else if (KEEP[n.tagName]) {
      el = document.createElement(KEEP[n.tagName]);
    }
    if (!el) { clean(n, dst); continue; }
    if (n.tagName !== 'BR') clean(n, el);
    dst.appendChild(el);
  }
}

export function sanitize(html) {
  const out = document.createElement('div');
  clean(parse(html), out);
  return out.innerHTML;
}

// 复制到简历用：标题和段落各占一行，列表前面加 • 或序号。
export function toPlainText(html) {
  const lines = [];
  let cur = '';
  const flush = () => {
    const line = cur.replace(/\s+/g, ' ').trim();
    if (line) lines.push(line);
    cur = '';
  };
  (function walk(node) {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { cur += n.textContent; continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName;
      if (tag === 'BR') { flush(); continue; }
      if (tag === 'UL' || tag === 'OL') {
        flush();
        let i = 0;
        for (const li of n.children) {
          if (li.tagName !== 'LI') continue;
          i += 1;
          cur = tag === 'OL' ? `${i}. ` : '• ';
          walk(li);
          flush();
        }
        continue;
      }
      if (/^(P|DIV|H1|H2|H3|BLOCKQUOTE|LI)$/.test(tag)) { flush(); walk(n); flush(); continue; }
      walk(n);
    }
  })(parse(html));
  flush();
  return lines.join('\n');
}
