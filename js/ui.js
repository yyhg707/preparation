// 弹窗、菜单、提示条。用户内容一律走 textContent，不拼进 HTML。
const root = () => document.getElementById('modal-root');

function dialog({ message, input, value = '', placeholder = '', ok, danger }) {
  return new Promise((resolve) => {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `<div class="modal" role="dialog">
      <p class="modal-msg"></p>
      ${input ? '<input class="modal-input" maxlength="40">' : ''}
      <div class="modal-actions">
        <button class="btn" data-a="no">取消</button>
        <button class="btn ${danger ? 'danger' : 'primary'}" data-a="yes"></button>
      </div></div>`;
    mask.querySelector('.modal-msg').textContent = message;
    mask.querySelector('[data-a="yes"]').textContent = ok;
    const field = mask.querySelector('.modal-input');
    if (field) { field.value = value; field.placeholder = placeholder; }

    const done = (yes) => {
      mask.remove();
      resolve(input ? (yes ? field.value.trim() : null) : yes);
    };
    mask.addEventListener('click', (e) => {
      if (e.target === mask) return done(false);
      const a = e.target.closest('[data-a]');
      if (a) done(a.dataset.a === 'yes');
    });
    mask.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); done(false); }
      if (e.key === 'Enter' && field && !e.isComposing) done(true);
    });
    root().appendChild(mask);
    (field || mask.querySelector('[data-a="yes"]')).focus();
    if (field) field.select();
  });
}

export const confirmBox = (message, { ok = '删除', danger = true } = {}) => dialog({ message, ok, danger });
export const promptBox = (message, value = '', { ok = '确定', placeholder = '' } = {}) =>
  dialog({ message, input: true, value, placeholder, ok });

let toastTimer;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

let outside = null;
export function closeMenu() {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  if (outside) document.removeEventListener('pointerdown', outside, true);
  outside = null;
}

// items: [label, onClick, danger, disabled]
export function showMenu(anchor, items) {
  closeMenu();
  const menu = document.createElement('div');
  menu.className = 'menu';
  items.forEach(([label, , danger, disabled], i) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.dataset.i = i;
    if (danger) b.className = 'danger-t';
    b.disabled = !!disabled;
    menu.appendChild(b);
  });
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = `${r.bottom + 6}px`;
  menu.style.left = `${Math.max(8, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    closeMenu();
    items[+b.dataset.i][1]();
  });
  // 点菜单外面就关掉
  outside = (e) => { if (!menu.contains(e.target)) closeMenu(); };
  document.addEventListener('pointerdown', outside, true);
}
