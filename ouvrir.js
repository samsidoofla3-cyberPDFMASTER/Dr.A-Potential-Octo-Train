/* Dr.A Realm Mastery · ouvrir.js : ouvre le code chiffré d'un outil, seulement pour un compte accepté.
   La clé vient de Firebase (acces.js) et reste sur l'appareil sous une forme que la page peut utiliser, mais pas relire.
   Le laissez-passer vaut 30 jours hors connexion ; avec Internet, il est revu une fois par jour. */
(() => {
const JOUR = 864e5, ici = document.currentScript, code = ici.dataset.code;
/* Lien d'invitation bloqué (med-study-meet-reglages.js) : rien ne s'ouvre, ni l'outil ni la demande d'accès. */
if (window.lienFerme?.(location.hash)) { addEventListener('hashchange', () => location.reload()); document.querySelector('main').innerHTML = '<section class="note"><h1>Ce lien n\'est plus valable</h1><p>La personne qui vous l\'a envoyé l\'a fermé. Demandez-lui une nouvelle invitation.</p></section>'; return; }
const lire = (o, k) => { try { return JSON.parse(o.getItem(k)); } catch { return null; } }, p = lire(localStorage, 'mst-acces'), age = Date.now() - (p?.vu || 0);
const demander = () => location.replace('acces.html#' + encodeURIComponent((location.pathname.split('/').pop() || './') + location.hash));
/* Accueil sans laissez-passer : la présentation publique reste affichée. L'application installée, elle, va droit à la connexion. */
const ancre = location.hash.slice(1);
if (!p?.uid && document.querySelector('[data-vitrine]') && (ancre ? document.getElementById(ancre) : !matchMedia('(display-mode: standalone)').matches)) return;
if (!p?.uid || age > 30 * JOUR || age < -JOUR) return demander();
if (age > JOUR && navigator.onLine && Date.now() - (lire(sessionStorage, 'mst-acces-essai') || 0) > 36e5) return demander();
const cle = id => new Promise((ok, ko) => { const r = indexedDB.open('mst-acces', 1); r.onupgradeneeded = () => r.result.createObjectStore('cles'); r.onerror = () => ko(r.error); r.onsuccess = () => { const b = r.result, q = b.transaction('cles').objectStore('cles').get(id); q.onsuccess = () => { b.close(); ok(q.result); }; q.onerror = () => { b.close(); ko(q.error); }; }; });
const ouvrir = async nom => {
  const o = new Uint8Array(await (await fetch(nom)).arrayBuffer()), K = await cle([...o.slice(4, 8)].map(x => x.toString(16).padStart(2, '0')).join('')); // « DRA1 », clé (4), vecteur (12), contenu
  if (!K) { if (Date.now() - (lire(sessionStorage, 'mst-acces-cle') || 0) < 6e4) throw Error('clé absente'); sessionStorage.setItem('mst-acces-cle', Date.now()); demander(); return new Promise(() => {}); } // une seule demande : pas d'aller-retour sans fin
  const z = await crypto.subtle.decrypt({name: 'AES-GCM', iv: o.slice(8, 20)}, K, o.slice(20)), s = document.createElement('script');
  s.src = URL.createObjectURL(new Blob([await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()], {type: 'text/javascript'}));
  return new Promise((ok, ko) => { s.onload = () => { URL.revokeObjectURL(s.src); ok(); }; s.onerror = () => ko(Error('lecture : ' + nom)); document.body.append(s); });
};
window.Ouvrir = ouvrir; // pour un fichier chargé plus tard, comme lib-generation.js
ouvrir(code).then(() => sessionStorage.removeItem('mst-acces-cle')).catch(e => { console.warn('Ouverture', e); const m = document.querySelector('main'); if (m) m.innerHTML = '<p class="note">Cet outil ne s\'est pas ouvert. Fermez puis rouvrez l\'application avec Internet. Vos cours restent sur cet appareil.</p>'; });
})();
