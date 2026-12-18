// 本机缓存和 GitHub 之间的同步。
// 每次修改先存本机（关掉页面也不丢），停止输入几秒后再推到云端；
// 推送时带上次看到的 sha，云端被别的设备改过就标记冲突，不会覆盖。
import { idb } from './idb.js';
import { ConflictError, AuthError, b64FromText, b64FromBytes } from './github.js';
import { toPlainText } from './richtext.js';
import { compress } from './images.js';
import { uid } from './util.js';

const PUSH_DELAY = 2500;
const eventPath = (id) => `events/${id}.json`;

export const store = { records: new Map(), client: null, busy: 0, error: '', authError: false, lastSync: 0 };

const listeners = new Set();
export const on = (fn) => listeners.add(fn);
const emit = (kind, id) => listeners.forEach((fn) => fn(kind, id));

// GitHub 上对同一分支的并发提交会互相报 409，所以所有读写排队执行。
let queue = Promise.resolve();
function exclusive(fn) {
  const run = queue.then(async () => {
    store.busy += 1;
    emit('status');
    try { return await fn(); } finally { store.busy -= 1; emit('status'); }
  });
  queue = run.catch(() => {});
  return run;
}

function noteError(e) {
  if (e instanceof AuthError) store.authError = true;
  store.error = e.message;
}
function noteOk() {
  store.error = '';
  store.lastSync = Date.now();
}

export function isBlank(d) {
  return !d.title.trim() && !d.start && !(d.company || '').trim() && !(d.award || '').trim() && !toPlainText(d.detail) && !d.versions.length && !d.blocks.length;
}

function persist(rec) {
  return idb.put('events', { id: rec.data.id, data: rec.data, sha: rec.sha, dirty: rec.dirty, conflict: rec.conflict });
}

export async function loadLocal() {
  for (const r of await idb.all('events')) {
    store.records.set(r.id, { data: r.data, sha: r.sha || null, dirty: r.dirty, conflict: r.conflict, rev: 0 });
  }
}

export function setClient(client) {
  store.client = client;
  store.authError = false;
  store.error = '';
}

export function summary() {
  let dirty = 0;
  let conflicts = 0;
  for (const r of store.records.values()) {
    if (r.conflict) conflicts += 1;
    else if (r.dirty && (r.sha || !isBlank(r.data))) dirty += 1;
  }
  return { dirty, conflicts };
}

export function createEvent(data) {
  const rec = { data, sha: null, dirty: true, conflict: false, rev: 0 };
  store.records.set(data.id, rec);
  persist(rec);
  emit('change', data.id);
}

const timers = new Map();
function schedule(id) {
  clearTimeout(timers.get(id));
  timers.set(id, setTimeout(() => push(id), PUSH_DELAY));
}

export function update(id, mutate) {
  const rec = store.records.get(id);
  if (!rec) return;
  mutate(rec.data);
  rec.data.updatedAt = Date.now();
  rec.dirty = true;
  rec.rev += 1;
  persist(rec);
  emit('change', id);
  schedule(id);
}

export function push(id) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  return exclusive(async () => {
    const rec = store.records.get(id);
    if (!rec || !rec.dirty || rec.conflict || !store.client || !navigator.onLine) return;
    if (!rec.sha && isBlank(rec.data)) return; // 空白的新事件不上传
    const rev = rec.rev;
    const content = b64FromText(JSON.stringify(rec.data, null, 2));
    const message = `更新：${rec.data.title.trim() || '未命名事件'}`;
    try {
      try {
        rec.sha = await store.client.put(eventPath(id), content, rec.sha, message);
      } catch (e) {
        if (!(e instanceof ConflictError)) throw e;
        // 409 也可能只是分支上刚好有别的提交；文件本身没被改过就重试一次。
        const remote = await store.client.stat(eventPath(id));
        if ((remote?.sha || null) !== rec.sha) throw e;
        rec.sha = await store.client.put(eventPath(id), content, rec.sha, message);
      }
      if (rec.rev === rev) rec.dirty = false;
      noteOk();
    } catch (e) {
      if (e instanceof ConflictError) rec.conflict = true;
      else noteError(e);
    }
    if (store.records.get(id) !== rec) return; // 推送期间被删除了
    await persist(rec);
    emit('change', id);
    if (rec.dirty && !rec.conflict && !store.error) schedule(id); // 推送期间又有新修改
  });
}

export function flushNow() {
  return Promise.all([...store.records.keys()].filter((id) => store.records.get(id).dirty).map(push));
}

export function pull() {
  if (!store.client || !navigator.onLine) return Promise.resolve();
  return exclusive(async () => {
    try {
      const files = (await store.client.list('events')).filter((f) => f.name.endsWith('.json'));
      const remote = new Map(files.map((f) => [f.name.slice(0, -5), f.sha]));
      await Promise.all([...remote].map(async ([id, sha]) => {
        const rec = store.records.get(id);
        if (rec && rec.sha === sha) return;
        if (rec && rec.dirty) {
          rec.conflict = true;
          await persist(rec);
          emit('change', id);
          return;
        }
        const data = JSON.parse(await store.client.readText(eventPath(id)));
        const next = { data, sha, dirty: false, conflict: false, rev: 0 };
        store.records.set(id, next);
        await persist(next);
        emit('remote', id);
      }));
      // 以前同步过、云端已经没有了：在别的设备上删掉了。
      for (const [id, rec] of [...store.records]) {
        if (remote.has(id) || !rec.sha) continue;
        if (rec.dirty) { rec.conflict = true; await persist(rec); emit('change', id); continue; }
        store.records.delete(id);
        await idb.del('events', id);
        emit('removed', id);
      }
      noteOk();
    } catch (e) {
      noteError(e);
    }
  }).then(flushNow);
}

export function useRemote(id) {
  return exclusive(async () => {
    const remote = await store.client.stat(eventPath(id));
    if (!remote) {
      store.records.delete(id);
      await idb.del('events', id);
      emit('removed', id);
      return;
    }
    const data = JSON.parse(await store.client.readText(eventPath(id)));
    const next = { data, sha: remote.sha, dirty: false, conflict: false, rev: 0 };
    store.records.set(id, next);
    await persist(next);
    emit('remote', id);
  });
}

export async function keepMine(id) {
  await exclusive(async () => {
    const rec = store.records.get(id);
    const remote = await store.client.stat(eventPath(id));
    rec.sha = remote ? remote.sha : null;
    rec.conflict = false;
    rec.dirty = true;
    await persist(rec);
  });
  await push(id);
}

export function removeLocal(id) {
  clearTimeout(timers.get(id));
  store.records.delete(id);
  idb.del('events', id);
  emit('removed', id);
}

export async function removeEvent(id) {
  const rec = store.records.get(id);
  if (!rec) return;
  const online = store.client && navigator.onLine;
  if (rec.sha && !online) throw new Error('删除需要联网');
  if (online) {
    await exclusive(async () => {
      for (const f of await store.client.list(`images/${id}`)) {
        await store.client.remove(f.path, f.sha, '删除图片');
        idb.del('blobs', f.path);
      }
      const remote = await store.client.stat(eventPath(id));
      if (remote) await store.client.remove(eventPath(id), remote.sha, `删除：${rec.data.title.trim() || '未命名事件'}`);
    });
  }
  removeLocal(id);
}

export async function uploadImage(eventId, file) {
  if (!store.client || !navigator.onLine) throw new Error('上传图片需要联网');
  const blob = await compress(file);
  const path = `images/${eventId}/${uid()}.jpg`;
  const content = b64FromBytes(new Uint8Array(await blob.arrayBuffer()));
  await exclusive(() => store.client.put(path, content, null, '上传图片'));
  await idb.put('blobs', { path, blob });
  return { path };
}

const urls = new Map();
export async function imageURL(path) {
  if (urls.has(path)) return urls.get(path);
  let rec = await idb.get('blobs', path);
  if (!rec) {
    if (!store.client) return null;
    rec = { path, blob: await store.client.readBlob(path, 'image/jpeg') };
    await idb.put('blobs', rec);
  }
  const url = URL.createObjectURL(rec.blob);
  urls.set(path, url);
  return url;
}

export async function deleteImage(path) {
  if (!store.client || !navigator.onLine) throw new Error('删除图片需要联网');
  await exclusive(async () => {
    const remote = await store.client.stat(path);
    if (remote) await store.client.remove(path, remote.sha, '删除图片');
  });
  idb.del('blobs', path);
}

export async function clearLocal() {
  timers.forEach(clearTimeout);
  timers.clear();
  store.records.clear();
  store.client = null;
  await idb.clear('events');
  await idb.clear('blobs');
}
