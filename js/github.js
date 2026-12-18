// GitHub Contents API 的最小封装。数据仓库里每个事件一个 JSON 文件，截图单独存成图片。
export class ConflictError extends Error {}
export class AuthError extends Error {}

// 测试时可以把接口指到本地模拟服务。
const apiBase = () => localStorage.getItem('prep.apiBase') || 'https://api.github.com';

export function b64FromBytes(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
// 中文必须先转成 UTF-8 字节再 base64，直接 btoa 会乱码。
export const b64FromText = (text) => b64FromBytes(new TextEncoder().encode(text));

export function createClient({ repo, token }) {
  const [owner, name] = repo.split('/');
  const base = `${apiBase()}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const enc = (path) => path.split('/').map(encodeURIComponent).join('/');

  async function call(method, url, { body, raw } = {}) {
    let res;
    try {
      res = await fetch(base + url, {
        method,
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error('连不上 GitHub，请检查网络');
    }
    if (res.status === 401) throw new AuthError('访问密钥无效或已过期');
    return res;
  }

  async function failure(res, what) {
    let msg = '';
    try { msg = (await res.json()).message || ''; } catch { /* 不是 JSON */ }
    if (res.status === 403 && /rate limit/i.test(msg)) return new Error('GitHub 请求太频繁，请稍后再试');
    if (res.status === 403 || res.status === 404) return new Error(`${what}失败：密钥没有这个仓库的读写权限`);
    return new Error(`${what}失败（HTTP ${res.status}${msg ? `：${msg}` : ''}）`);
  }

  // 409 是 sha 对不上；422 带 sha 字样是"文件已存在但没给 sha"，两者都说明云端已被别处改过。
  async function isConflict(res) {
    if (res.status === 409) return true;
    if (res.status !== 422) return false;
    try { return /sha/i.test((await res.clone().json()).message || ''); } catch { return false; }
  }

  return {
    async checkRepo() {
      const res = await call('GET', '');
      if (res.status === 404) throw new Error('找不到这个仓库，或者密钥没有它的权限。生成密钥时要勾选这个仓库，并在 Permissions 里添加 Contents（Read and write）。');
      if (!res.ok) throw await failure(res, '连接');
      return res.json();
    },

    async list(dir) {
      const res = await call('GET', `/contents/${enc(dir)}`);
      if (res.status === 404) return [];
      if (!res.ok) throw await failure(res, '读取列表');
      const json = await res.json();
      return Array.isArray(json)
        ? json.filter((f) => f.type === 'file').map((f) => ({ name: f.name, path: f.path, sha: f.sha }))
        : [];
    },

    async stat(path) {
      const res = await call('GET', `/contents/${enc(path)}`);
      if (res.status === 404) return null;
      if (!res.ok) throw await failure(res, '读取');
      return { sha: (await res.json()).sha };
    },

    async readText(path) {
      const res = await call('GET', `/contents/${enc(path)}`, { raw: true });
      if (!res.ok) throw await failure(res, '读取');
      return res.text();
    },

    async readBlob(path, type) {
      const res = await call('GET', `/contents/${enc(path)}`, { raw: true });
      if (!res.ok) throw await failure(res, '读取图片');
      const blob = await res.blob();
      return type ? new Blob([blob], { type }) : blob;
    },

    async put(path, content, sha, message) {
      const res = await call('PUT', `/contents/${enc(path)}`, {
        body: { message, content, ...(sha ? { sha } : {}) },
      });
      if (await isConflict(res)) throw new ConflictError('云端已被修改');
      if (!res.ok) throw await failure(res, '保存');
      return (await res.json()).content.sha;
    },

    async remove(path, sha, message) {
      const res = await call('DELETE', `/contents/${enc(path)}`, { body: { message, sha } });
      if (res.status === 404) return;
      if (await isConflict(res)) throw new ConflictError('云端已被修改');
      if (!res.ok) throw await failure(res, '删除');
    },
  };
}
