/* MED STUDY TOOLS · sw.js : usage hors ligne et mises à jour séparées.
   versions.json donne la version de chaque outil et l'empreinte de ses fichiers. Un outil n'est remplacé que si tous ses fichiers
   sont arrivés complets ; sinon sa version précédente reste en service. Ce fichier n'a pas à changer quand un outil change. */
const C = 'mst-1', ETAT = 'etat-installe', url = f => new URL(f, registration.scope).href, LIBRE = 'connexion.js'; // connexion.js : réglage du propriétaire, sans empreinte
const lire = async c => { const r = await c.match(url(ETAT)); return r ? r.json() : {}; };
const sha = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
const prendre = async f => { const r = await fetch(url(f), {cache: 'no-store'}); if (!r.ok) throw Error('absent : ' + f); return r; };
let cours = null;
const verifier = () => cours ||= (async () => {
  const c = await caches.open(C), eu = await lire(c), l = await (await prendre('versions.json')).json(), bilan = {};
  for (const [nom, o] of Object.entries(l)) {
    if (eu[nom]?.v === o.v) continue;
    try {
      const neufs = [];
      for (const [f, e] of Object.entries(o.fichiers)) { if (eu[nom]?.fichiers[f] === e) continue; const r = await prendre(f), b = await r.arrayBuffer(); if (await sha(b) !== e) throw Error('incomplet : ' + f); neufs.push([f, new Response(b, {headers: {'content-type': r.headers.get('content-type') || 'application/octet-stream'}})]); }
      for (const [f, r] of neufs) await c.put(url(f), r);
      eu[nom] = o; await c.put(url(ETAT), new Response(JSON.stringify(eu))); bilan[nom] = 'installé';
    } catch (e) { bilan[nom] = 'version précédente gardée, ' + e.message; }
  }
  return bilan;
})().finally(() => { cours = null; });
const rafraichir = async () => { try { await (await caches.open(C)).put(url(LIBRE), await prendre(LIBRE)); } catch {} };
/* Première installation : tout doit être complet, sinon l'ancienne application reste en place. */
self.addEventListener('install', e => e.waitUntil((async () => { const b = await verifier(), rate = Object.values(b).filter(x => x !== 'installé'); if (rate.length) throw Error(rate.join(' ; ')); await (await caches.open(C)).put(url(LIBRE), await prendre(LIBRE)); })()));
/* Prise de main différée : le faire pendant l'ouverture d'une page peut la bloquer. */
self.addEventListener('install', () => { setTimeout(() => self.skipWaiting(), 8000); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k.startsWith('pdf-master-')).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'verifier') e.waitUntil(verifier().then(b => e.ports[0]?.postMessage(b), x => e.ports[0]?.postMessage({erreur: x.message}))); });
/* Nouvelle demande d'accès : le message reçu est vide, le détail se lit dans l'application (acces.js). */
self.addEventListener('push', e => e.waitUntil(registration.showNotification('Nouvelle demande d\'accès', {body: 'Touchez pour accepter ou refuser.', tag: 'mst-acces', renotify: true, icon: url('sigle-192.png'), badge: url('sigle-192.png')})));
self.addEventListener('notificationclick', e => { e.notification.close(); const u = url('acces.html') + '#gerer'; e.waitUntil(self.clients.matchAll({type: 'window'}).then(async l => { const p = l.find(c => c.url.startsWith(url('acces.html'))); if (p) { await p.focus(); p.postMessage('acces'); return; } return self.clients.openWindow(u); })); });
self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url); if (q.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(registration.scope)) return;
  const f = u.href.slice(registration.scope.length).split(/[?#]/)[0] || 'index.html'; if (f === LIBRE) e.waitUntil(rafraichir());
  e.respondWith(caches.open(C).then(c => c.match(url(f))).then(r => r || fetch(q)));
});
