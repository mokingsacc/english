// Beside's notifications. A ring shows "Mo is ringing" when Beside is closed, and opens the call when tapped. A message
// (a heart to an older copy of this file: kind "heart", k "msg") shows what was written: it arrives locked and is opened
// here, on this device, with the keys us.js keeps for it, so Beside's server and the push services never see the words.
// A heart and "a new device joined" show as gentle notifications that just open Beside.
// All arrive as encrypted web pushes from Beside's own server (beside-server/src/push.js).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const un64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const kept = () => new Promise((done) => {
  try {
    const q = indexedDB.open('beside', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('kv');
    q.onerror = () => done(null);
    q.onsuccess = () => {
      const db = q.result;
      try { const g = db.transaction('kv').objectStore('kv').get('us'); g.onsuccess = () => { done(g.result || null); db.close(); }; g.onerror = () => { done(null); db.close(); }; } catch (x) { done(null); db.close(); }
    };
  } catch (x) { done(null); }
});
// The message's own words, or '' when this device can't open it (the notification then says "Sent you a message").
async function wordsOf(d) {
  const c = d.c;
  if (!c || !d.id) return '';
  let m = c.o ? c.d : null;
  if (!m) {
    const us = await kept(), k = us && us.keys && us.keys[c.k];
    if (!k) return '';
    const key = await crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['decrypt']);
    const from = us.role === 'host' ? 'guest' : 'host';
    m = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(c.i), additionalData: new TextEncoder().encode('m:' + d.id + ':' + from) }, key, un64(c.t))));
  }
  return m && (m.t === 't' || m.t === 'p') && typeof m.x === 'string' ? m.x.slice(0, 300) : '';
}
async function showMessage(d) {
  let x = '';
  try { x = await Promise.race([wordsOf(d), new Promise((r) => setTimeout(() => r(''), 3000))]); } catch (e) { x = ''; }
  if (/^Missed /.test(d.body || '')) (await self.registration.getNotifications({ tag: 'beside-ring' })).forEach((n) => n.close()); // it has stopped ringing
  if (self.navigator && self.navigator.setAppBadge && d.go === 'chat') self.navigator.setAppBadge().catch(() => {});
  await self.registration.showNotification(d.title || 'Beside', {
    body: x || d.body || 'Sent you a message', tag: d.tag || 'beside-msg', renotify: true, icon: 'icon-192.png', vibrate: [60, 80, 60],
    data: { url: d.url || './', at: Date.now(), kind: 'msg', go: d.go === 'home' ? 'home' : 'chat' },
  });
}

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  // Every push must show a notification (Safari stops pushes to sites that don't).
  if (d.k === 'msg') { e.waitUntil(showMessage(d)); return; }
  const heart = d.kind === 'heart';
  e.waitUntil(self.registration.showNotification(d.title || (heart ? 'Beside' : 'Beside is ringing'), {
    body: heart ? d.body || 'Tap to open Beside.' : d.call === 'video' ? 'Video call' : d.call === 'voice' ? 'Voice call' : d.body || 'Tap to answer.',
    tag: heart ? (d.tag === 'beside-device' ? 'beside-device' : 'beside-heart') : 'beside-ring',
    renotify: true,
    requireInteraction: !heart,
    icon: 'icon-192.png',
    vibrate: heart ? [60, 80, 60] : [400, 200, 400, 200, 400],
    data: { url: d.url || './', at: Date.now(), kind: heart ? 'heart' : 'ring', call: d.call },
  }));
  // Beside open in a browser tab shows the ring itself too: their head, Answer and Not now.
  if (!heart) e.waitUntil(self.clients.matchAll({ type: 'window' }).then((all) => all.forEach((c) => c.postMessage({ beside: 'ringing', url: d.url || './', kind: d.call }))));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const dt = e.notification.data || {}, msg = dt.kind === 'msg', heart = dt.kind === 'heart' || msg;
  let url;
  try {
    const u = new URL(dt.url || './', self.location.href);
    if (u.origin !== self.location.origin) throw new Error('not ours');
    if (msg) u.searchParams.set('go', dt.go);
    if (!heart && Date.now() - (dt.at || 0) < 10 * 60 * 1000) { u.searchParams.set('answer', '1'); if (dt.call === 'video') u.searchParams.set('kind', 'video'); }
    url = u.href;
  } catch (x) { url = new URL('./', self.location.href).href; }
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Beside already open: bring it forward and tell it to answer (reloading it could end a call). The page itself
    // opens the rung link instead when it shows another room.
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) {
        if (heart) { try { await c.focus(); if (msg) c.postMessage({ beside: 'go', go: dt.go }); return; } catch (x) { /* open a new one */ } continue; }
        try { await c.focus(); c.postMessage({ beside: 'answer', fresh: url.includes('answer=1'), url, kind: dt.call }); return; } catch (x) { /* open a new one */ }
      }
    }
    await self.clients.openWindow(url);
  })());
});
