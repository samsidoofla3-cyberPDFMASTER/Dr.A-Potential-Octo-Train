/* Dr.A Realm Mastery · acces.js : demander l'accès, et décider qui l'a.
   Firestore : acces/{compte} = {nom, mail, verifie, statut: attente | accepte | refuse, t, maj} ; acces_cles/{id} = {cle, t}.
   acces_avis/proprietaire = {l, t} : appareils du propriétaire à prévenir, par le serveur d'accès (route /avis).
   Rien n'est décidé ici : les règles Firestore refusent la clé et la synchronisation à un compte non accepté. Le propriétaire est désigné dans ces règles. */
(() => {
'use strict';
const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const PASSE = 'mst-acces', hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''), jour = t => new Date(t).toLocaleDateString('fr-FR', {day: 'numeric', month: 'long', year: 'numeric'});
const cible = () => { const x = decodeURIComponent(location.hash.slice(1)); return /^(\.\/|[a-z-]+\.html)(#.*)?$/.test(x) && !/^acces/.test(x) ? x : ''; }, gerer = () => location.hash === '#gerer';
let auth, base, qui = null, fiche = null, chef = false, membre = false, L = [], occ = false, err = '', mail = '', oter = '', minuterie;
const erreur = c => Object.assign(Error(c), {code: c}), delai = (p, ms = 12e3) => { let t; return Promise.race([p, new Promise((_, ko) => { t = setTimeout(() => ko(erreur('unavailable')), ms); })]).finally(() => clearTimeout(t)); };
const MSG = {'auth/invalid-credential': 'E-mail ou mot de passe incorrect.', 'auth/wrong-password': 'E-mail ou mot de passe incorrect.', 'auth/user-not-found': 'E-mail ou mot de passe incorrect.', 'auth/email-already-in-use': 'Un compte existe déjà avec cet e-mail. Touchez « Se connecter ».', 'auth/weak-password': 'Mot de passe trop court : 6 caractères au minimum.', 'auth/invalid-email': 'Cet e-mail n\'est pas valide.', 'auth/too-many-requests': 'Trop d\'essais. Attendez quelques minutes.', 'auth/user-disabled': 'Ce compte a été désactivé.', 'auth/popup-blocked': 'Le navigateur a bloqué la fenêtre de Google. Utilisez votre e-mail.', 'auth/popup-closed-by-user': '', 'auth/cancelled-popup-request': '', 'permission-denied': 'Le serveur refuse cette action.', 'resource-exhausted': 'La limite gratuite du jour est atteinte. Réessayez demain.', cle: 'Ce texte n\'est pas une clé valable.', push: 'La notification n\'est pas partie. Réessayez dans un moment.', 'push-cle': 'Le serveur d\'accès n\'a pas encore la clé des notifications (PUSH_CLE, chez Cloudflare).'};
const dire = e => { console.warn('Accès', e?.code || e); return MSG[e?.code] ?? 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.'; };
const info = t => { const e = $('#info'); e.textContent = t; clearTimeout(info.t); info.t = setTimeout(() => { e.textContent = ''; }, 6000); };
const D = (...c) => FB.doc(base, ...c);

async function demarrer() {
  if (auth) return; const {emulateur, apiKey, authDomain, projectId, appId} = window.MST_FIREBASE || {}; if (!apiKey) throw erreur('indisponible');
  const app = FB.initializeApp({apiKey, authDomain, projectId, ...(appId ? {appId} : {})}); auth = FB.initializeAuth(app, {persistence: [FB.indexedDBLocalPersistence, FB.browserLocalPersistence, FB.browserSessionPersistence, FB.inMemoryPersistence], popupRedirectResolver: FB.browserPopupRedirectResolver}); auth.languageCode = 'fr'; base = FB.initializeFirestore(app, {});
  if (emulateur) { FB.connectAuthEmulator(auth, `http://${emulateur}:9099`, {disableWarnings: true}); FB.connectFirestoreEmulator(base, emulateur, 8080); }
  await new Promise(ok => FB.onAuthStateChanged(auth, u => { qui = u; ok(); }));
}
/* ---------- Clés et laissez-passer de cet appareil ---------- */
const magasin = f => new Promise((ok, ko) => { const r = indexedDB.open('mst-acces', 1); r.onupgradeneeded = () => r.result.createObjectStore('cles'); r.onerror = () => ko(r.error); r.onsuccess = () => { const b = r.result, t = b.transaction('cles', 'readwrite'); f(t.objectStore('cles')); t.oncomplete = () => { b.close(); ok(); }; t.onerror = t.onabort = () => { b.close(); ko(t.error); }; }; });
const oublier = async () => { localStorage.removeItem(PASSE); localStorage.removeItem('mst-drive'); await magasin(s => s.clear()).catch(() => {}); };
async function prendreCles() {
  const l = []; (await delai(FB.getDocs(FB.query(FB.collection(base, 'acces_cles'), FB.limit(20))))).forEach(d => l.push([d.id, d.data().cle]));
  const K = await Promise.all(l.map(async ([id, c]) => [id, await crypto.subtle.importKey('raw', Uint8Array.from(atob(c), x => x.charCodeAt(0)), 'AES-GCM', false, ['decrypt'])])); await magasin(s => { s.clear(); K.forEach(([id, k]) => s.put(k, id)); }); return K.length;
}
const laisser = () => { sessionStorage.removeItem('mst-acces-essai'); localStorage.setItem(PASSE, JSON.stringify({uid: qui.uid, vu: Date.now(), ...(membre ? {equipe: 1} : {}), ...(chef ? {chef: 1, attente: L.filter(x => x.statut === 'attente').length} : {})})); };
const lister = async () => { const l = []; (await delai(FB.getDocs(FB.query(FB.collection(base, 'acces'), FB.limit(500))))).forEach(d => l.push({id: d.id, ...d.data()})); L = l.sort((a, b) => b.t - a.t); };

/* ---------- Notifications du propriétaire ---------- */
const PUSH = 'BHWgd3ZJcMsrM8EM227QQ6PGLoYhZM6OpUS0-dalqtGTpVN7abtBHEeLOw4UOTyBgMB-3Ed8u8MMpuxPg1ge_qs', SERVEUR = (window.MEET_REGLAGES?.serveur || '').replace(/\/$/, ''), peut = () => !!SERVEUR && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const avis = async () => { const r = await delai(fetch(SERVEUR + '/avis', {method: 'POST', headers: {authorization: 'Bearer ' + await qui.getIdToken()}, body: '{}'})), j = await r.json().catch(() => ({})); if (!r.ok) throw erreur(j.erreur === 'reglages' ? 'push-cle' : 'push'); return j.envoyes; };
const abonnement = async () => peut() && Notification.permission === 'granted' ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null;
const appareils = async () => { const d = await delai(FB.getDoc(D('acces_avis', 'proprietaire'))); try { const l = JSON.parse(d.data()?.l); return Array.isArray(l) ? l : []; } catch { return []; } };
const noterAppareils = l => delai(FB.setDoc(D('acces_avis', 'proprietaire'), {l: JSON.stringify(l.slice(0, 5)), t: Date.now()}));
const ici = () => { let i = localStorage.getItem('mst-avis'); if (!i) localStorage.setItem('mst-avis', i = crypto.randomUUID().slice(0, 8)); return i; };
/* L'adresse d'un appareil peut changer : elle est revue à chaque visite. */
async function ranger(s) { const l = await appareils(), i = ici(); if (l.find(x => x.i === i)?.e !== s.endpoint) await noterAppareils([{i, e: s.endpoint}, ...l.filter(x => x.i !== i && x.e !== s.endpoint)]); }
let averti = false;
const notifs = () => `<section class="note" id="avis"><h2>Notifications</h2>${!peut() ? '<p class="sm" style="margin:4px 0 0">Ce navigateur ne reçoit pas de notification. Ouvrez l\'application avec Chrome sur votre téléphone ou votre PC.</p>' : Notification.permission === 'denied' ? '<p class="sm" style="margin:4px 0 0">Les notifications sont bloquées pour ce site. Touchez l\'icône à gauche de l\'adresse, puis « Autorisations », « Notifications », « Autoriser ».</p>' : averti ? '<p class="sm" style="margin:4px 0 12px">Cet appareil vous avertit à chaque nouvelle demande, même application fermée.</p><div class="row"><button data-a="avisEssai">Envoyer un essai</button><button class="l red" data-a="avisNon">Ne plus m\'avertir ici</button></div>' : '<p class="sm" style="margin:4px 0 12px">Recevez une notification à chaque nouvelle demande, même application fermée.</p><button class="p" data-a="avisOui">M\'avertir sur cet appareil</button>'}</section>`;

/* Où en est ce compte ? */
async function voir() {
  clearTimeout(minuterie); if (!qui) return dessiner(); chef = false; const d = await delai(FB.getDoc(D('acces', qui.uid))); fiche = d.exists() ? d.data() : null;
  if (!fiche) try { await lister(); chef = true; } catch (e) { if (e.code !== 'permission-denied') throw e; }
  if (chef) try { const s = await abonnement(); averti = !!s; if (s) await ranger(s); } catch (e) { console.warn('Notifications', e?.code || e); }
  if (chef || fiche?.statut === 'accepte') {
    membre = !chef && await delai(FB.getDoc(D('equipe', qui.uid))).then(d => d.exists(), () => false); // collaborateur de l'espace équipe ?
    const n = await prendreCles(); if (n || !chef) laisser(); if (!n && !chef) err = 'Votre accès est accepté, mais les outils ne sont pas encore ouverts. Réessayez plus tard.';
    if (n && (!chef || cible()) && !gerer()) return location.replace(cible() || './');
  } else { await oublier(); if (fiche?.statut === 'attente' && qui.emailVerified !== fiche.verifie) await FB.setDoc(D('acces', qui.uid), {...fiche, verifie: qui.emailVerified}).catch(() => {}); }
  dessiner(); if (fiche?.statut === 'attente') minuterie = setTimeout(() => document.hidden ? (minuterie = 0) : agir(voir, 1), 3e4);
}
async function agir(f, muet) {
  if (occ) return; occ = true; const m = $('#aMail'); if (m) mail = m.value; if (!muet) err = ''; document.querySelectorAll('#page button').forEach(b => { b.disabled = true; });
  try { await f(); } catch (e) { if (!muet) err = dire(e); } finally { occ = false; dessiner(); }
}

/* ---------- Écrans ---------- */
const alerte = () => err ? `<p class="al" role="alert">${esc(err)}</p>` : '';
const connexion = () => `<section class="livre"><h2>Se connecter</h2><p class="mut" style="margin:6px 0 14px">Déjà un compte en ligne dans l'application ? Utilisez le même. Vos cours restent sur cet appareil.</p>${alerte()}${window.MST_FIREBASE?.google ? '<button class="p" data-a="google">Continuer avec Google</button>' : ''}<form id="aForm"><label class="l" for="aMail">E-mail</label><input id="aMail" type="email" autocomplete="email" required value="${esc(mail)}"><label class="l" for="aMdp">Mot de passe</label><input id="aMdp" type="password" autocomplete="current-password" minlength="6" required><div class="row mt"><button class="p">Se connecter</button><button type="button" data-a="creer">Créer un compte</button><button type="button" class="l" data-a="oublie">Mot de passe oublié</button></div></form><p class="mt"><a href="./#outils">Découvrir les treize outils</a></p></section>`;
const sortie = () => `<p class="mut sm mt">Connecté : ${esc(qui.email)}. <button class="l sm" data-a="sortir">Changer de compte</button></p>`;
const demande = () => `<section class="livre"><h2>Demander l'accès</h2><p class="mut" style="margin:6px 0 14px">Le propriétaire de l'application verra votre nom, votre e-mail et la date. Il pourra accepter ou refuser.</p>${alerte()}<form id="aDem"><label class="l" for="aNom">Votre nom et prénom</label><input id="aNom" autocomplete="name" minlength="2" maxlength="60" required value="${esc(qui.displayName || '')}"><div class="mt"><button class="p">Envoyer ma demande</button></div></form>${sortie()}</section>`;
const attente = () => `<section class="livre"><h2>En attente d'accord</h2><p style="margin:6px 0 14px">Votre demande du ${jour(fiche.t)} est arrivée. Vos outils s'ouvriront ici dès qu'elle sera acceptée.</p>${alerte()}${qui.emailVerified ? '' : '<p class="note sm">Confirmez votre e-mail pour que le propriétaire soit sûr que c\'est vous. <button class="l sm" data-a="confirmer">Recevoir le message de confirmation</button></p>'}<div class="row mt"><button class="p" data-a="verifier">Vérifier maintenant</button><button class="l red" data-a="annuler">Annuler ma demande</button></div>${sortie()}</section>`;
const refus = () => `<section class="livre"><h2>Accès fermé</h2><p style="margin:6px 0 14px">Le propriétaire n'a pas ouvert l'accès à ce compte, ou l'a retiré. Vos cours restent sur cet appareil. Parlez-lui si c'est une erreur.</p>${alerte()}<button data-a="verifier">Vérifier maintenant</button>${sortie()}</section>`;
const ligne = x => `<li class="livre" style="margin:0 0 12px"><b>${esc(x.nom)}</b><p class="mut sm" style="overflow-wrap:anywhere;margin:2px 0 10px">${esc(x.mail)}, ${x.verifie ? 'e-mail confirmé' : '<span class="red">e-mail non confirmé</span>'}. Demande du ${jour(x.t)}.</p><div class="row">${x.statut === 'accepte' ? `<button class="${oter === x.id ? 'red' : 'l red'}" data-a="retirer" data-id="${esc(x.id)}">${oter === x.id ? 'Confirmer le retrait' : 'Retirer l\'accès'}</button>` : `<button class="p" data-a="accepter" data-id="${esc(x.id)}">Accepter</button>${x.statut === 'attente' ? `<button class="l red" data-a="refuser" data-id="${esc(x.id)}">Refuser</button>` : ''}`}</div></li>`;
const bloc = (s, t, vide) => { const l = L.filter(x => x.statut === s); return l.length || vide ? `<section class="bloc"><h2>${t} (${l.length})</h2>${l.length ? `<ul style="list-style:none;padding:0;margin:14px 0 0">${l.map(ligne).join('')}</ul>` : `<p class="mut mt">${vide}</p>`}</section>` : ''; };
const admin = () => `${alerte()}${localStorage.getItem(PASSE) ? '' : `<section class="note"><h2>Ouvrir les outils</h2><p class="sm" style="margin:4px 0 0">À faire une seule fois : collez la clé des outils. Elle est rangée dans Firebase, et seuls les comptes acceptés la reçoivent.</p><form id="aCle"><label class="l" for="aK">Clé</label><input id="aK" autocomplete="off" spellcheck="false" required><div class="mt"><button class="p">Enregistrer la clé</button></div></form></section>`}
  ${averti ? '' : notifs()}${bloc('attente', 'Demandes', 'Aucune demande en attente.')}${averti ? notifs() : ''}${bloc('accepte', 'Comptes acceptés', 'Vous seul avez accès pour le moment.')}${bloc('refuse', 'Refusés ou retirés')}<p class="mut sm mt">Un accès retiré ferme tout de suite la synchronisation et MED STUDY MEET. Sur un appareil déjà ouvert, les outils se ferment à la prochaine vérification : sous 24 heures avec Internet, sous 30 jours sans Internet.</p>
  <div class="row mt"><button data-a="verifier">Actualiser</button>${localStorage.getItem(PASSE) ? '<a class="btn" href="./">Mes outils</a>' : ''}</div>${sortie()}`;
let etat = 'charge';
function dessiner() {
  const f = document.activeElement?.id, v = {}; document.querySelectorAll('#page input').forEach(e => { v[e.id] = e.value; });
  $('#pres').hidden = etat !== 'pret' || chef || (!!fiche && fiche.statut !== 'attente'); $('#nav').innerHTML = Commun.marque(); $('#tete').innerHTML = `<div class="hero"><div class="in"><div>${Commun.ARCHE}${Commun.marque()}<h1>${chef ? 'Gérer les accès' : 'Accès sur demande'}</h1><p class="mt">${chef ? 'Vous décidez qui utilise l\'application.' : 'Cette application est réservée aux personnes acceptées par son propriétaire.'}</p></div></div>${Commun.ECG}</div>`;
  $('#page').innerHTML = etat === 'charge' ? '<p class="mut" role="status">Vérification de votre accès…</p>' : etat === 'coupe' ? `<section class="livre"><h2>Connexion nécessaire</h2><p style="margin:6px 0 14px">Ouvrez l'application une fois avec Internet pour vérifier votre accès. Vos cours restent sur cet appareil.</p>${alerte()}<button class="p" data-a="reprendre">Réessayer</button></section>` : !qui ? connexion() : chef ? admin() : !fiche ? demande() : fiche.statut === 'attente' ? attente() : fiche.statut === 'accepte' ? `<section class="livre"><h2>Accès accepté</h2>${alerte()}<button class="p" data-a="verifier">Réessayer</button>${sortie()}</section>` : refus();
  for (const [i, x] of Object.entries(v)) { const e = document.getElementById(i); if (e && x) e.value = x; } if (f) document.getElementById(f)?.focus({preventScroll: true});
}
/* Appareil partagé : la session ne survit pas à la fermeture (même réglage que dans les outils). */
const duree = () => FB.setPersistence(auth, localStorage.getItem('mst-partage') === '1' ? FB.browserSessionPersistence : FB.indexedDBLocalPersistence);
const champs = () => { const f = $('#aForm'); return f.reportValidity() && [$('#aMail').value.trim(), $('#aMdp').value]; };
const entrer = nom => { const c = champs(); return c && agir(async () => { await duree(); qui = (await delai(FB[nom](auth, ...c), 2e4)).user; $('#aMdp').value = ''; await voir(); }); };
const statut = (id, s) => agir(async () => { const {id: _, ...x} = L.find(y => y.id === id), n = {...x, statut: s, maj: Date.now()}; await delai(FB.setDoc(D('acces', id), n)); oter = ''; await lister(); laisserChef(); info(`${n.nom} : ${s === 'accepte' ? 'accès accepté' : 'accès fermé'}.`); });
const laisserChef = () => { if (localStorage.getItem(PASSE)) laisser(); };
const actions = {
  creer: () => entrer('createUserWithEmailAndPassword'), google: () => agir(async () => { await duree(); qui = (await FB.signInWithPopup(auth, new FB.GoogleAuthProvider())).user; await voir(); }),
  oublie() { const m = $('#aMail'); if (m.reportValidity()) return agir(async () => { await delai(FB.sendPasswordResetEmail(auth, m.value.trim())); info('Si un compte existe pour cet e-mail, un message vient de partir. Regardez aussi les indésirables.'); }); },
  sortir: () => agir(async () => { await FB.signOut(auth); await oublier(); qui = fiche = null; chef = false; L = []; }),
  verifier: () => agir(async () => { await delai(qui.reload()).catch(() => {}); if (qui.emailVerified) await qui.getIdToken(true); await voir(); if (fiche?.statut === 'attente') info('Toujours en attente.'); }),
  annuler: () => agir(async () => { await delai(FB.deleteDoc(D('acces', qui.uid))); fiche = null; info('Demande annulée.'); }),
  confirmer: () => agir(async () => { const {emulateur, apiKey} = window.MST_FIREBASE, r = await delai(fetch(`${emulateur ? `http://${emulateur}:9099/` : 'https://'}identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(apiKey)}`, {method: 'POST', headers: {'content-type': 'application/json', 'x-firebase-locale': 'fr'}, body: JSON.stringify({requestType: 'VERIFY_EMAIL', idToken: await qui.getIdToken()})})); if (!r.ok) throw erreur(/TOO_MANY/.test(await r.text()) ? 'auth/too-many-requests' : 'unavailable'); info('Message envoyé. Ouvrez-le, touchez le lien, puis « Vérifier maintenant ». Regardez aussi les indésirables.'); }),
  avisOui: () => agir(async () => {
    if (await Notification.requestPermission() !== 'granted') return; await navigator.serviceWorker.register('sw.js'); const r = await delai(navigator.serviceWorker.ready, 3e4), o = Uint8Array.from(atob(PUSH.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const s = await delai(r.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: o}), 2e4).catch(e => { throw e.code === 'unavailable' ? e : erreur('push'); }); await ranger(s); averti = true; info('Cet appareil sera averti. Touchez « Envoyer un essai » pour vérifier.');
  }),
  avisNon: () => agir(async () => { await noterAppareils((await appareils()).filter(x => x.i !== ici())); await (await abonnement())?.unsubscribe(); averti = false; }),
  avisEssai: () => agir(async () => { const n = await avis(); info(n ? 'Essai envoyé. La notification arrive en quelques secondes.' : 'Aucun appareil n\'a pu être averti. Désactivez puis réactivez les notifications ici.'); }),
  accepter: d => statut(d.id, 'accepte'), refuser: d => statut(d.id, 'refuse'), retirer(d) { if (oter !== d.id) { oter = d.id; return dessiner(); } return statut(d.id, 'refuse'); }, reprendre: () => lancer()
};
document.addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (b) actions[b.dataset.a](b.dataset); });
document.addEventListener('submit', e => { e.preventDefault(); const i = e.target.id;
  if (i === 'aForm') entrer('signInWithEmailAndPassword'); else if (i === 'aDem') { const nom = $('#aNom').value.replace(/\s+/g, ' ').trim(); if (nom.length > 1) agir(async () => { await delai(FB.setDoc(D('acces', qui.uid), {nom: nom.slice(0, 60), mail: qui.email, verifie: qui.emailVerified, statut: 'attente', t: Date.now()})); if (SERVEUR) avis().catch(e => console.warn('Avis au propriétaire', e.code || e)); await voir(); }); }
  else if (i === 'aCle') { const k = $('#aK').value.trim(); agir(async () => { if (!/^[A-Za-z0-9+/]{43}=$/.test(k)) throw erreur('cle'); const o = Uint8Array.from(atob(k), x => x.charCodeAt(0)); await delai(FB.setDoc(D('acces_cles', hex(await crypto.subtle.digest('SHA-256', o)).slice(0, 8)), {cle: k, t: Date.now()})); await prendreCles(); laisser(); info('Clé enregistrée. Les outils sont ouverts.'); }); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && fiche?.statut === 'attente' && !minuterie) agir(voir, 1); });
navigator.serviceWorker?.addEventListener('message', e => { if (e.data === 'acces' && qui) agir(voir, 1); });
async function lancer() {
  etat = 'charge'; err = ''; dessiner();
  try { if (!navigator.onLine) throw erreur('unavailable'); await delai(demarrer(), 15e3); etat = 'pret'; await voir(); }
  catch (e) { err = navigator.onLine ? dire(e) : ''; let p = null; try { p = JSON.parse(localStorage.getItem(PASSE)); } catch {}
    if (p?.uid && Date.now() - p.vu < 2592e6 && !gerer()) { sessionStorage.setItem('mst-acces-essai', Date.now()); return location.replace(cible() || './'); } // le réseau a manqué : le laissez-passer sert encore
    etat = 'coupe'; dessiner(); }
}
if (window.lienFerme?.(cible())) location.replace(cible()); else { lancer(); Maj.demarrer(info); } // un lien bloqué ne mène plus à la demande d'accès
})();
