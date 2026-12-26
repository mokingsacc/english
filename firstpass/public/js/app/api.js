// The only place the page talks to the server (CONTRACT.md has every route). The key comes from the link (#k=<key>),
// is kept in localStorage as fp.key (the Report a problem sheet reads it there) and goes in the X-Key header on every
// call. Every call answers { ok, status, data, error, offline }: error is the server's plain sentence, offline is true
// when the server could not be reached at all, or answered ok with something that is not First Pass's JSON (data is
// then null and nothing is read from it). Nothing here throws.
//   const api = createApi();  api.hasKey();  await api.listProjects();  await api.postChange(id, body)
// A new route: one method here that calls call().

const KEY = 'fp.key';
export const NOT_FIRST_PASS = 'The answer did not come from the First Pass server. A sign-in page on this network may be in the way.';

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* the key then lives for this page only */ } },
};

/** The parts of a page link: #k=<key>&p=<project>&o=<option>&do=<action>. */
export function parseLink(hash) {
  const out = {};
  for (const part of String(hash || '').replace(/^#/, '').split('&')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1)); } catch { /* a broken part is left out */ }
    }
  }
  return out;
}

/** The link for a project and option, without the key (the key is kept out of the address bar). */
export function linkFor({ p, o, act } = {}) {
  const parts = [];
  if (p) parts.push(`p=${encodeURIComponent(p)}`);
  if (o) parts.push(`o=${encodeURIComponent(o)}`);
  if (act) parts.push(`do=${encodeURIComponent(act)}`);
  return parts.length ? `#${parts.join('&')}` : '';
}

export function createApi({ base = '', timeoutMs = 10000 } = {}) {
  let key = null;
  const link = parseLink(typeof location !== 'undefined' ? location.hash : '');
  if (link.k) { key = link.k; store.set(KEY, key); } else key = store.get(KEY);

  async function call(method, path, body, { raw = false, timeout = timeoutMs } = {}) {
    const headers = {};
    if (key) headers['X-Key'] = key;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), timeout) : 0;
      // window.fetch is read at call time: report.js wraps it to add a traceparent and keep breadcrumbs.
      res = await globalThis.fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl ? ctl.signal : undefined });
      clearTimeout(timer);
    } catch {
      return { ok: false, status: 0, data: null, offline: true, error: 'The First Pass server could not be reached.' };
    }
    if (raw) return { ok: res.ok, status: res.status, data: res, error: res.ok ? null : await errorOf(res), offline: false };
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    // An answer that says ok but carries no JSON object did not come from First Pass: a sign-in page on a hotel or site
    // network, a proxy's notice, or an answer cut off on a weak line. It counts as no server, so a change waits and is
    // sent again, and nothing is read from it.
    if (res.ok && (data === null || typeof data !== 'object')) return { ok: false, status: res.status, data: null, offline: true, error: NOT_FIRST_PASS };
    // A server that stumbles (500 and up), is asked too much (429), or an answer that is not First Pass's own (a refusal page
    // of the network, which has no JSON) also count as no server: what she drew is kept and sent again, never dropped.
    const ours = data !== null && typeof data === 'object' && typeof data.error === 'string';
    const offline = !res.ok && (res.status >= 500 || res.status === 429 || res.status === 408 || !ours);
    const error = res.ok ? null : ours ? data.error : res.status >= 500 || res.status === 429 ? `The server answered ${res.status}.` : NOT_FIRST_PASS;
    return { ok: res.ok, status: res.status, data, error, offline, ...(offline && ours && res.status === 500 ? { fault: true } : {}) };
  }

  return {
    hasKey: () => !!key,
    link,
    call,
    me: () => call('GET', '/api/me'),
    listProjects: () => call('GET', '/api/projects'),
    createProject: (body) => call('POST', '/api/projects', body),
    getProject: (id) => call('GET', `/api/projects/${encodeURIComponent(id)}`),
    projectAt: (id, seq) => call('GET', `/api/projects/${encodeURIComponent(id)}?at=${seq}`),
    deleteProject: (id) => call('DELETE', `/api/projects/${encodeURIComponent(id)}`),
    restoreProject: (id) => call('POST', `/api/projects/${encodeURIComponent(id)}/restore`, {}),
    deletedProjects: () => call('GET', '/api/projects?deleted=1'),
    postChange: (id, body) => call('POST', `/api/projects/${encodeURIComponent(id)}/changes`, body),
    poll: (id, since) => call('GET', `/api/projects/${encodeURIComponent(id)}/changes?since=${since}`, undefined, { timeout: 8000 }),
    undo: (id, body) => call('POST', `/api/projects/${encodeURIComponent(id)}/undo`, body),
    // The jobs the chat asks of an open page (src/worker/api/asks.js, app/asks.js). The first waits for one, up to `wait` seconds.
    nextAsk: (wait) => call('GET', `/api/asks?wait=${wait}`, undefined, { timeout: (wait + 15) * 1000 }),
    takeAsk: (id) => call('POST', `/api/asks/${encodeURIComponent(id)}/take`, {}),
    answerAsk: (id, body) => call('POST', `/api/asks/${encodeURIComponent(id)}/answer`, body, { timeout: 30000 }),
    selfcheck: () => call('GET', '/api/selfcheck', undefined, { timeout: 25000 }),
    tileUrl: (z, x, y) => `${base}/tiles/naip/${z}/${x}/${y}`,
    // The public maps (src/worker/api/maps.js). q: { epsg, x, y, side } in feet, and n points a side for the ground, whose
    // data is the answer itself (its bytes are read with arrayBuffer()). The Geological Survey can take half a minute.
    findPlace: (words) => call('GET', `/api/maps/place?q=${encodeURIComponent(words)}`, undefined, { timeout: 60000 }),
    mapRoads: (q) => call('GET', `/api/maps/roads?${new URLSearchParams(q)}`, undefined, { timeout: 45000 }),
    mapGround: (q) => call('GET', `/api/maps/ground?${new URLSearchParams(q)}`, undefined, { timeout: 100000, raw: true }),
  };
}

async function errorOf(res) {
  try { const d = await res.clone().json(); if (d && d.error) return d.error; } catch { /* not JSON */ }
  return `The server answered ${res.status}.`;
}

function freshId() {
  const c = globalThis.crypto;
  if (c && c.randomUUID) return c.randomUUID().replace(/-/g, '').slice(0, 20);
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
let parts = 0;

/** What the ids of one command's changes begin with; `${newGroup()}-<n>` is step n of it (see newChangeId). */
export const newGroup = () => `g_${freshId()}`;

/**
 * A fresh change id (the server's batch id: a resend of the same change is answered, not applied twice). step: the
 * command and step it belongs to, "g_ab12-3": the server takes a command's changes back together (store/change.js).
 */
export const newChangeId = (step = null) => (step ? `${step}-${++parts}` : `pg_${freshId()}`);

/** The command a change came from ("g_ab12" of "g_ab12-3-1"), or null for a change that stands alone. */
export const commandOf = (id) => { const m = /^(g_[A-Za-z0-9]+)-\d+-\d+$/.exec(String(id || '')); return m ? m[1] : null; };
/** The step of a command a change came from ("g_ab12-3" of "g_ab12-3-1"), or null. */
export const stepOf = (id) => { const m = /^(g_[A-Za-z0-9]+-\d+)-\d+$/.exec(String(id || '')); return m ? m[1] : null; };
/** Whether a change id is the group itself or goes on from it. */
export const inGroup = (id, group) => id === group || String(id).startsWith(`${group}-`);
