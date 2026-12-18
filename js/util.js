export const CATEGORIES = [
  ['intern', '实习'],
  ['project', '项目'],
  ['award', '奖项'],
  ['research', '科研'],
  ['practice', '实践'],
];

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// 月份统一存成 2025-09；浏览器不支持月份选择器时，手输 2025.9 / 2025/09 / 2025年9月 也认。
export function normMonth(value) {
  const v = String(value || '').trim();
  if (!v) return '';
  const m = v.match(/^(\d{4})\s*[-./年]\s*(\d{1,2})\s*月?$/);
  if (!m || +m[2] < 1 || +m[2] > 12) return null;
  return `${m[1]}-${m[2].padStart(2, '0')}`;
}

// end 为空表示单个时间点（如获奖），'now' 表示至今。
export function fmtRange(start, end) {
  const f = (m) => m.replace('-', '.');
  if (end === 'now') return `${start ? f(start) : '?'} – 至今`;
  if (start && end && end !== start) return `${f(start)} – ${f(end)}`;
  return start ? f(start) : end ? f(end) : '';
}
