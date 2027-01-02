/* MED STUDY TOOLS · coffre.js : garde les clés d'IA chiffrées sur l'appareil, pour tous les outils.
   Sans phrase : AES-GCM avec une clé de chiffrement que le navigateur garde et refuse d'exporter. Elle protège d'une lecture des fichiers
   ou du stockage de l'application, pas d'une personne qui utilise ce navigateur déverrouillé.
   Avec phrase : la clé de chiffrement est calculée à partir de la phrase (PBKDF2), qui n'est enregistrée nulle part. */
window.Coffre = (() => {
const att = q => new Promise((ok, ko) => { q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); }), T = new TextEncoder(); let base = null;
const ouvrir = () => base ||= new Promise((ok, ko) => { if (!window.crypto?.subtle) return ko(Error('chiffrement')); const q = indexedDB.open('mst-coffre', 1); q.onupgradeneeded = () => q.result.createObjectStore('s'); q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); base = null; }; ok(q.result); }; q.onerror = () => ko(q.error); setTimeout(() => ko(Error('delai')), 5000); }).catch(e => { base = null; throw e; });
const prendre = async k => att((await ouvrir()).transaction('s').objectStore('s').get(k));
const poser = async f => { const t = (await ouvrir()).transaction('s', 'readwrite'); f(t.objectStore('s')); return new Promise((ok, ko) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => ko(t.error); }); };
async function maitre() {
  let c = await prendre('maitre'); if (c) return c; const n = await crypto.subtle.generateKey({name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
  await poser(s => { const q = s.get('maitre'); q.onsuccess = () => { if (!q.result) s.put(n, 'maitre'); }; }); return prendre('maitre'); // deux onglets ouverts ensemble gardent la même
}
const parPhrase = async (phrase, sel) => crypto.subtle.deriveKey({name: 'PBKDF2', salt: sel, iterations: 600000, hash: 'SHA-256'}, await crypto.subtle.importKey('raw', T.encode(phrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']), {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
async function ranger(nom, valeur, phrase = '') {
  const iv = crypto.getRandomValues(new Uint8Array(12)), sel = crypto.getRandomValues(new Uint8Array(16)), c = phrase ? await parPhrase(phrase, sel) : await maitre();
  const o = await crypto.subtle.encrypt({name: 'AES-GCM', iv, additionalData: T.encode(nom)}, c, T.encode(valeur)); await poser(s => s.put({iv, sel, o, phrase: !!phrase}, 'v/' + nom));
}
/* Rend null si rien n'est rangé. Une mauvaise phrase lève une erreur : AES-GCM vérifie le contenu. */
async function lire(nom, phrase = '') {
  const e = await prendre('v/' + nom); if (!e) return null;
  return new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: e.iv, additionalData: T.encode(nom)}, e.phrase ? await parPhrase(phrase, e.sel) : await maitre(), e.o));
}
const oter = nom => poser(s => s.delete('v/' + nom));
return {ranger, lire, oter};
})();

/* MED STUDY TOOLS · fournisseurs.js : les services d'IA que la passerelle (ia.js) sait utiliser. Seul ce fichier connaît leurs API.
   Ajouter un fournisseur : une entrée de plus avec Fournisseurs.ajouter(), et son adresse dans connect-src (index.html et outils/assembler.mjs).
   Aucun outil n'est à modifier. Aucune clé n'est écrite ici : chaque utilisateur apporte la sienne, gardée chiffrée par coffre.js.

   Contrat d'un fournisseur :
     id, nom, dest             identifiant, nom affiché, destinataire annoncé avant chaque envoi
     cleUrl, aide              page où créer une clé, et ce qu'il faut savoir avant de l'utiliser
     signe                     forme de ses clés, pour ne jamais envoyer la clé d'un service à un autre
     images                    lit-il les images ?
     fuseau, remise            fuseau où son quota du jour repart à zéro ; faux s'il n'a pas de quota par jour
     gratuit(modele)           le modèle a-t-il un quota gratuit, d'après la page de prix citée ?
     prix(modele)              [entrée, sortie] en dollars par million de jetons, ou rien
     modeles(cle, signal)      {noms, choix, infos} : modèles ouverts à cette clé, et celui proposé d'office
     relais(modele, noms)      modèles gratuits à essayer si le quota de celui-ci est atteint, dans l'ordre
     modelesAide               conseil affiché sous le choix du modèle ; facultatif
     legers(noms)              modèles gratuits plus rapides à proposer si la réponse tarde ; facultatif
     forts(noms)               modèles qui raisonnent mieux, pour la relecture « maximale » ; facultatif
     soin                      relecture proposée d'office : 'soignee' ou 'rapide'
     joindre(signal)           vrai si le service répond, même sans clé
     envoyer(demande, {cle, modele, infos}, signal)   {texte, modele, entree, sortie} ; demande.effort = 'fort' demande une réflexion plus longue
     voix, parler              facultatifs : voix = {max (caractères par demande), liste [[nom, ton]], tete [[nom, description]] (montrées en premier), modeles [[id, nom]], aide}
                               parler({texte, voix, style, modele}, {cle}, signal)   {pcm (16 bits, une voix), hz, modele, entree, sortie}
     copierVoix, mesVoix, oterVoix   facultatifs : copie de la voix de l'utilisateur, faite par mavoix.js. voix.copie = {accord (phrase à lire), aide, garde}
                               copierVoix({source, accord, nom}, {cle}, signal)   {id, fin} ; source et accord sont deux fichiers WAV. L'id sert ensuite de « voix » dans parler
                               mesVoix({cle}, signal)   [{id, nom, fin}] ; oterVoix(id, {cle}, signal)
   Erreurs : Fournisseurs.erreur(code, detail, {attente, jour, nul}), avec les codes de MESSAGES dans ia.js. */
window.Fournisseurs = (() => {
const L = new Map(), erreur = (code, detail = '', plus = {}) => Object.assign(Error(code), {code, detail, ...plus});
const b64 = blob => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = () => ko(erreur('image')); r.readAsDataURL(blob); });
/* Appel commun : une coupure du réseau, un arrêt demandé et une attente trop longue se disent de la même façon partout. Le délai court jusqu'au début de la
   réponse. Il est long pour une rédaction : Gemini a déjà mis 104 secondes pour une demande de quelques mots, avec une réponse valable. */
const COURT = 3e4, LONG = 29e4;
async function appel(url, o, signal, max = o.method === 'POST' ? LONG : COURT) {
  const c = new AbortController(), stop = () => c.abort(); let tard = false; const t = setTimeout(() => { tard = true; stop(); }, max); if (signal?.aborted) stop(); signal?.addEventListener('abort', stop); // le lien reste après la réponse, pour pouvoir arrêter sa lecture
  try { return await fetch(url, {...o, signal: c.signal, referrerPolicy: 'no-referrer', credentials: 'omit'}); } catch (e) { signal?.removeEventListener('abort', stop); throw erreur(signal?.aborted ? 'annule' : tard ? 'lent' : 'reseau', e.message); } finally { clearTimeout(t); }
}
const joint = async (url, o, signal) => { await appel(url, o, signal); return true; };

/* Son reçu : fichier WAV, ou échantillons bruts dont le débit est dans le type. */
function son(b, type = '') {
  const o = Uint8Array.from(atob(b), c => c.charCodeAt(0)), v = new DataView(o.buffer), mot = i => String.fromCharCode(...o.subarray(i, i + 4)); let d = 0, n = o.length, hz = +(type.match(/rate=(\d+)/)?.[1] || 24000);
  if (o.length > 12 && mot(0) === 'RIFF') for (let i = 12; i + 8 <= o.length;) { const k = mot(i), t = v.getUint32(i + 4, true); if (k === 'fmt ') { hz = v.getUint32(i + 12, true); if (v.getUint16(i + 10, true) !== 1 || v.getUint16(i + 22, true) !== 16) throw erreur('format', 'son inattendu'); } if (k === 'data') { d = i + 8; n = Math.min(t, o.length - d); break; } i += 8 + t + t % 2; }
  if (n < 2) throw erreur('format', 'son vide'); return {pcm: new Int16Array(o.buffer.slice(d, d + n - n % 2)), hz};
}

/* ---------- Gemini (Google) ---------- */
const GOOGLE = 'https://generativelanguage.googleapis.com/v1beta/';
/* Offre gratuite lue le 25 décembre 2026 sur aistudio.google.com/docs/pricing. Un modèle absent d'ici est montré « à vérifier ». */
const GRATUITS = /^gemini-(flash-latest|flash-lite-latest|helium|4-hydrogen|3\.8-flash|3\.6-flash|3\.5-flash-lite|3\.1-flash-lite|3-flash-preview|2\.5-flash-lite)$/;
const version = n => +(n.match(/^gemini-(\d+(?:\.\d+)?)-flash$/)?.[1] || 0), rang = n => (n === 'gemini-flash-latest' ? 200 : version(n) ? 100 + version(n) : /lite/.test(n) ? 10 : 50) + (+(n.match(/\d+(\.\d+)?/)?.[0] || 0)) / 100;
async function google(chemin, corps, signal, cle, methode) {
  const r = await appel(GOOGLE + chemin, {method: methode || (corps ? 'POST' : 'GET'), headers: {'x-goog-api-key': cle, ...(corps ? {'content-type': 'application/json'} : {})}, body: corps && JSON.stringify(corps)}, signal), j = await r.json().catch(() => ({}));
  if (r.ok) return j; const D = j.error?.details || [], d = JSON.stringify(j.error || ''), msg = String(j.error?.message || '').slice(0, 300);
  if (r.status === 429) { const V = D.flatMap(x => x.violations || []), s = parseFloat(D.find(x => x.retryDelay)?.retryDelay); throw erreur('quota', msg, {attente: s > 0 ? Math.ceil(s) : 0, jour: V.some(v => /PerDay/i.test(v.quotaId)), nul: V.some(v => String(v.quotaValue) === '0')}); }
  if (/reported as leaked/i.test(msg)) throw erreur('fuite', msg); throw erreur(/location is not supported/i.test(msg) ? 'pays' : /API_KEY|PERMISSION_DENIED|UNAUTHENTICATED/.test(d) || r.status === 401 || r.status === 403 ? 'cle' : r.status === 404 ? 'modele' : r.status >= 500 ? 'occupe' : 'demande', msg);
}
const gemini = {
  id: 'gemini', nom: 'Gemini (Google)', dest: 'Google (Gemini)', images: true, signe: /^(AIza[\w-]{20,}|AQ\.[\w.-]{10,})$/, fuseau: 'America/Los_Angeles', remise: true, cleUrl: 'https://aistudio.google.com/apikey', quotaUrl: 'https://aistudio.google.com/rate-limit',
  aide: 'Offre gratuite, sans carte bancaire, avec un compte Google. Avec cette offre, Google peut utiliser les textes envoyés pour améliorer ses produits.',
  modelesAide: 'Les modèles « lite » répondent vite. Les autres peuvent mieux raisonner, mais leur offre gratuite est parfois très lente.', gratuit: n => GRATUITS.test(n), prix: () => null,
  async modeles(cle, signal) {
    const l = []; let suite = '';
    do { const j = await google('models?pageSize=1000' + (suite && '&pageToken=' + encodeURIComponent(suite)), null, signal, cle); l.push(...(j.models || [])); suite = j.nextPageToken; } while (suite);
    const noms = l.filter(m => m.supportedGenerationMethods?.includes('generateContent')).map(m => m.name.replace('models/', '')).filter(n => /^gemini-/.test(n) && !/tts|image|live|audio|embed|robot|computer|transcri|research|decision/.test(n));
    /* Mesuré le 25 décembre 2026 avec une clé gratuite : 3,4 s pour le modèle léger, 104 et 123 s pour gemini-flash-latest. Un modèle déjà choisi est gardé. */
    return {noms, choix: noms.find(n => n === 'gemini-flash-lite-latest') || gemini.legers(noms)[0] || noms.find(n => n === 'gemini-flash-latest') || [...noms].sort((a, b) => version(b) - version(a))[0] || '', infos: {}};
  },
  relais: (modele, noms) => noms.filter(n => n !== modele && GRATUITS.test(n)).sort((a, b) => /lite/.test(modele) * (/lite/.test(b) - /lite/.test(a)) || rang(b) - rang(a)), // un modèle léger passe d'abord le relais à un autre modèle léger
  legers: noms => noms.filter(n => /lite/.test(n) && GRATUITS.test(n)).sort((a, b) => rang(b) - rang(a)),
  forts: noms => noms.filter(n => !/lite/.test(n) && GRATUITS.test(n)).sort((a, b) => rang(b) - rang(a)), soin: 'soignee',
  /* Voix lues le 25 décembre 2026 dans la documentation de Google ; ces deux modèles ont un quota gratuit. */
  /* « tete » : les voix montrées en premier, avec ce qu'on en dit ; « tons » : précision de jeu ajoutée au style. Pour changer la voix féminine, il suffit de changer son nom ici. */
  /* « eleve » : voix proposée pour l'étudiant d'un dialogue, bien différente de celle du professeur. « duo » : ces deux voix tiennent-elles dans une même demande ? Google le refuse pour une voix copiée. */
  voix: {max: 4000, eleve: v => /^(Charon|Iapetus|Sadaltager|Achird|Puck|Algieba)$/.test(v) ? 'Aoede' : 'Achird', duo: (a, b) => !/^voice_/.test(a) && !/^voice_/.test(b), tete: [['Sadaltager', 'savante, masculine'], ['Gacrux', 'savante, féminine']], tons: {Gacrux: 'knowledgeable, assured and precise; '}, modeles: [['gemini-3.8-flash-tts', 'Le plus naturel'], ['gemini-3.8-flash-lite-tts', 'Le plus léger']], aide: 'Avec l\'offre gratuite, Google limite le nombre de demandes par jour et peut utiliser les textes envoyés.',
    /* Phrase d'accord en français, mot pour mot, et durée de garde : documentation de Google lue le 25 décembre 2026. */
    copie: {accord: 'Je suis le propriétaire de cette voix et j\'autorise Google à utiliser cette voix pour créer un modèle de voix synthétique.', garde: 'Google la garde un an, et plus longtemps si elle sert.',
      aide: 'Vos deux enregistrements partent chez Google, qui fabrique la copie et la garde. Avec l\'offre gratuite, Google peut les utiliser pour améliorer ses produits, et des personnes peuvent les écouter. Avec une clé payante, Google ne s\'en sert pas pour ses produits.'},
    liste: [['Kore', 'ferme'], ['Charon', 'posée'], ['Sulafat', 'chaleureuse'], ['Iapetus', 'claire'], ['Erinome', 'nette'], ['Sadaltager', 'savante'], ['Vindemiatrix', 'douce'], ['Achird', 'amicale'], ['Gacrux', 'mûre et savante'], ['Aoede', 'légère'], ['Puck', 'enjouée'], ['Algieba', 'fluide']]},
  async parler({texte, tours, voix, voix2, style, modele}, {cle}, signal) {
    const NOMS = ['Professeur', 'Etudiant'], V = [voix, voix2], ton = (v, s) => (gemini.voix.tons[v] || '') + s, parts = tours ? tours.map(x => ({text: x.t, speech_metadata: {speaker: NOMS[x.q], style: ton(V[x.q], x.style)}})) : [{text: texte, speech_metadata: {style: ton(voix, style)}}], speechConfig = tours ? {multiSpeakerVoiceConfig: {speakerVoiceConfigs: NOMS.map((speaker, i) => ({speaker, voiceConfig: {prebuiltVoiceConfig: {voiceName: V[i]}}}))}} : {voiceConfig: {voice: voix}};
    const j = await google(`models/${encodeURIComponent(modele)}:generateContent`, {contents: [{role: 'user', parts}], generationConfig: {responseModalities: ['AUDIO'], speechConfig}}, signal, cle).catch(e => { throw /^voice_/.test(voix) && (e.code === 'modele' || (/^(demande|cle)$/.test(e.code) && /voice/i.test(e.detail))) ? erreur('mavoix', e.detail) : e; }), c = j.candidates?.[0], u = j.usageMetadata || {}, usage = {modele, entree: u.promptTokenCount || 0, sortie: u.candidatesTokenCount || 0}, d = c?.content?.parts?.find(p => p.inlineData)?.inlineData;
    if (j.promptFeedback?.blockReason || /SAFETY|PROHIBITED|RECITATION|BLOCKLIST/.test(c?.finishReason)) throw erreur('refus', '', {usage}); if (c?.finishReason === 'MAX_TOKENS') throw erreur('coupe', '', {usage}); if (!d?.data) throw erreur('format', 'pas de son', {usage});
    return {...usage, ...son(d.data, d.mimeType)};
  },
  async copierVoix({source, accord, nom}, {cle}, signal) {
    const wav = async b => ({mime_type: 'audio/wav', data: await b64(b)}), j = await google('voices', {store: true, voice: {model: 'gemini-3.8-flash-tts', type: 'replicated', display_name: nom, replicated: {source_audio: await wav(source), consent_audio: await wav(accord)}}}, signal, cle).catch(e => { throw e.code === 'demande' ? erreur('copie', e.detail) : e.code === 'modele' || (e.code === 'quota' && e.nul) || (e.code === 'cle' && !/API key not valid|expired/i.test(e.detail)) ? erreur('copieFermee', `${e.code === 'modele' ? 'erreur 404' : e.code === 'quota' ? 'quota à 0' : 'accès refusé'}${e.detail ? ', ' + e.detail : ''}`) : e; });
    return gemini.uneVoix(j.voice || j);
  },
  uneVoix: v => ({id: String(v.id || v.name || '').replace(/^voices\//, ''), nom: v.display_name || v.displayName || 'Ma voix', fin: v.expire_time || v.expireTime || ''}),
  mesVoix: async ({cle}, signal) => ((await google('voices?type=replicated', null, signal, cle)).voices || []).map(gemini.uneVoix),
  async oterVoix(id, {cle}, signal) { await google('voices/' + encodeURIComponent(id), null, signal, cle, 'DELETE'); },
  joindre: signal => joint(GOOGLE + 'models', {}, signal),
  /* Les modèles légers de la génération 3 réfléchissent au minimum si on ne le demande pas (documentation de Google, lue en décembre 2026). Les autres
     réfléchissent déjà, et la génération 2.5 refuse ce réglage. S'il est refusé, la demande repart sans lui. */
  async envoyer({systeme, texte, images = [], effort}, {cle, modele}, signal) {
    const parts = [{text: texte}]; for (const i of images) parts.push({inlineData: {mimeType: i.type, data: await b64(i)}});
    const aller = g => google(`models/${encodeURIComponent(modele)}:generateContent`, {systemInstruction: {parts: [{text: systeme}]}, contents: [{role: 'user', parts}], generationConfig: {responseMimeType: 'application/json', ...g}}, signal, cle), profond = effort === 'fort' && /lite/.test(modele) && !/-2\.5-/.test(modele);
    const j = await (profond ? aller({thinkingConfig: {thinkingLevel: 'high'}}).catch(e => { if (e.code !== 'demande' || !/think/i.test(e.detail)) throw e; return aller({}); }) : aller({})), c = j.candidates?.[0], u = j.usageMetadata || {}, usage = {modele: j.modelVersion || modele, entree: u.promptTokenCount || 0, sortie: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0)};
    if (j.promptFeedback?.blockReason || /SAFETY|PROHIBITED|RECITATION|BLOCKLIST/.test(c?.finishReason)) throw erreur('refus', '', {usage}); if (c?.finishReason === 'MAX_TOKENS') throw erreur('coupe', '', {usage});
    return {...usage, texte: (c?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('')};
  }
};

/* ---------- Claude (Anthropic) ---------- */
const ANTHROPIC = 'https://api.anthropic.com/v1/', entetes = cle => ({'x-api-key': cle, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true'}); // cet en-tête permet l'appel depuis un navigateur, avec la clé de l'utilisateur
/* Prix lus en décembre 2026, en dollars par million de jetons lus et écrits. Ils servent seulement à estimer la dépense. */
const PRIX = {'claude-fable-5-2': [8, 40], 'claude-fable-5-1': [10, 50], 'claude-fable-5': [10, 50], 'claude-opus-5-6': [4, 20], 'claude-opus-5-5': [4, 20], 'claude-opus-5': [5, 25], 'claude-opus-4-8': [5, 25], 'claude-opus-4-7': [5, 25], 'claude-opus-4-6': [5, 25], 'claude-sonnet-5-6': [2, 10], 'claude-sonnet-5-5': [2, 10], 'claude-sonnet-5': [2, 10], 'claude-sonnet-4-6': [3, 15], 'claude-haiku-5-5': [.1, .5], 'claude-haiku-4-5': [1, 5]};
const SECOURS = /^claude-(fable-5-[12]|opus-5(-[56])?|sonnet-5-[56])$/; // ces modèles peuvent écarter une question à tort : Anthropic la confie alors à un autre de ses modèles
const EFFORT = /^claude-(fable-5|opus-(5|4-[678])|sonnet-(5|4-6)|haiku-5-5)/; // modèles qui acceptent un niveau de réflexion
const base = n => n.replace(/-\d{8}$/, '');
function refusClaude(statut, x = {}, attente = 0) {
  const t = x.type, c = x.details?.error_code, m = String(x.message || '').slice(0, 300);
  if (c === 'enforced_spend_limit_reached' || t === 'billing_error' || statut === 402) return erreur('solde', m);
  if (t === 'rate_limit_error' || statut === 429) return erreur('quota', m, {attente}); if (/^(authentication|permission)_error$/.test(t) || statut === 401 || statut === 403) return erreur('cle', m);
  if (t === 'not_found_error') return erreur('modele', m); if (t === 'request_too_large' || statut === 413) return erreur('long', m);
  return erreur(/^(overloaded|api|timeout)_error$/.test(t) || statut >= 500 ? 'occupe' : 'demande', m);
}
async function anthropic(chemin, corps, signal, cle, plus = {}) {
  const r = await appel(ANTHROPIC + chemin, {method: corps ? 'POST' : 'GET', headers: {...entetes(cle), ...(corps ? {'content-type': 'application/json'} : {}), ...plus}, body: corps && JSON.stringify(corps)}, signal);
  if (!r.ok) throw refusClaude(r.status, (await r.json().catch(() => ({}))).error, Math.ceil(+r.headers.get('retry-after')) || 0); return r;
}
const claude = {
  id: 'claude', nom: 'Claude (Anthropic)', dest: 'Anthropic (Claude)', images: true, signe: /^sk-ant-/, fuseau: undefined, remise: false, cleUrl: 'https://platform.claude.com/settings/keys', quotaUrl: 'https://platform.claude.com/usage',
  aide: 'Payant à l\'usage : la clé demande un compte sur la console d\'Anthropic avec du crédit. Les abonnements Gratuit et Pro de claude.ai ne paient pas ces demandes.',
  gratuit: () => false, prix: n => PRIX[base(n)] || null,
  async modeles(cle, signal) {
    const l = []; let apres = '';
    for (;;) { const j = await (await anthropic('models?limit=1000' + (apres && '&after_id=' + encodeURIComponent(apres)), null, signal, cle)).json().catch(() => ({})); l.push(...(j.data || [])); if (!j.has_more || !j.last_id) break; apres = j.last_id; }
    const noms = l.map(m => m.id).filter(n => /^claude-/.test(n)), infos = Object.fromEntries(l.map(m => [m.id, {nom: m.display_name, max: m.max_tokens, ...(m.capabilities?.image_input?.supported === false ? {images: false} : {})}]));
    return {noms, choix: noms.find(n => n === 'claude-opus-5-6') || noms.find(n => /opus/.test(n)) || noms[0] || '', infos};
  },
  forts: noms => noms.filter(n => base(n) === 'claude-opus-5-6'), soin: 'rapide', // payant : une seconde demande n'est faite que si l'utilisateur la choisit
  relais: () => [], joindre: signal => joint(ANTHROPIC + 'models', {headers: entetes('')}, signal),
  /* La réponse arrive au fil de l'eau : une longue rédaction ne dépasse pas le délai d'une seule réponse. */
  async envoyer({systeme, texte, images = [], effort}, {cle, modele, infos}, signal) {
    const content = []; for (const i of images) content.push({type: 'image', source: {type: 'base64', media_type: i.type, data: await b64(i)}}); content.push({type: 'text', text: texte});
    const secours = SECOURS.test(base(modele)), r = await anthropic('messages', {model: modele, max_tokens: Math.min(infos?.max || 64000, 64000), stream: true, ...(systeme ? {system: systeme} : {}), messages: [{role: 'user', content}], ...(effort === 'fort' && EFFORT.test(base(modele)) ? {output_config: {effort: 'high'}} : {}), ...(secours ? {fallbacks: 'default'} : {})}, signal, cle, secours ? {'anthropic-beta': 'server-side-fallback-2026-07-01'} : {});
    const o = {texte: '', modele, entree: 0, sortie: 0}, lecteur = r.body.getReader(), dec = new TextDecoder(); let reste = '', fin = '', complet = false;
    const evenement = bloc => {
      const x = bloc.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join(''); if (!x) return; let e; try { e = JSON.parse(x); } catch { return; }
      if (e.type === 'error') throw refusClaude(0, e.error);
      if (e.type === 'message_start') { const u = e.message?.usage || {}; o.modele = e.message?.model || modele; o.entree = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0); }
      else if (e.type === 'content_block_start') { if (e.content_block?.type === 'fallback') o.modele = e.content_block.to?.model || o.modele; else if (e.content_block?.type === 'text') o.texte += e.content_block.text || ''; }
      else if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') o.texte += e.delta.text;
      else if (e.type === 'message_delta') { fin = e.delta?.stop_reason || fin; o.sortie = e.usage?.output_tokens || o.sortie; } else if (e.type === 'message_stop') complet = true;
    };
    try { for (;;) { const {done, value} = await lecteur.read(); reste += done ? dec.decode() : dec.decode(value, {stream: true}); const B = reste.split(/\r?\n\r?\n/); reste = B.pop(); B.forEach(evenement); if (done) { if (reste.trim()) evenement(reste); break; } } }
    catch (e) { lecteur.cancel().catch(() => {}); const x = e.code && typeof e.code === 'string' ? e : erreur(signal?.aborted ? 'annule' : 'reseau', e.message); throw Object.assign(x, {usage: o}); }
    if (fin === 'refusal') throw erreur('refus', '', {usage: o}); if (/^(max_tokens|model_context_window_exceeded)$/.test(fin)) throw erreur('coupe', '', {usage: o}); if (!complet) throw erreur('reseau', 'réponse interrompue', {usage: o}); return o;
  }
};
const ajouter = f => { for (const k of ['id', 'nom', 'dest', 'modeles', 'envoyer']) if (!f[k]) throw Error('fournisseur incomplet : ' + k); L.set(f.id, {cleUrl: '', aide: '', images: false, remise: false, gratuit: () => false, prix: () => null, relais: () => [], ...f}); };
ajouter(gemini); ajouter(claude);
return {ajouter, erreur, lire: id => L.get(id), liste: () => [...L.values()], deCle: cle => [...L.values()].find(f => f.signe?.test(cle))};
})();

/* MED STUDY TOOLS · ia.js : passerelle d'IA, commune à tous les outils. Un outil appelle IA.demander({systeme, texte, images}) sans savoir quel service répond.
   Les services sont décrits dans fournisseurs.js. La passerelle garde le choix de l'utilisateur, ses clés facultatives (chiffrées par coffre.js, jamais dans
   une sauvegarde), compte les demandes, applique les limites et traduit les erreurs.
   L'application est complète sans IA : rien n'est envoyé tant que l'utilisateur n'a pas réglé un fournisseur puis touché un bouton d'envoi. */
window.IA = (() => {
let RANGE = 'mst-ia', hote = null; // hote : IA prêtée par la page qui contient l'application
const PREMIER = 'gemini', erreur = Fournisseurs.erreur, neuf = () => ({cle: '', modele: ''});
/* Rangement : le réglage de Gemini reste à la racine, où les versions précédentes le lisent ; les autres fournisseurs sont dans « f ».
   Un bloc : {cle, modele, noms, infos, coffre, limite, relais}. coffre : '' (pas de clé rangée), 'simple' ou 'phrase'. La clé n'est lisible qu'en mémoire. */
let choix = PREMIER, blocs = {};
const nomCoffre = (id, k = RANGE) => id === PREMIER ? k : `${k}/${id}`, bloc = (id = choix) => blocs[id] ||= neuf(), lireRange = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
/* Un autre onglet a pu changer un autre réglage : seul ce qui change ici est réécrit. */
function garder(id, k = RANGE, b = blocs[id]) { const o = lireRange(k); if (id) { const {cle, ...x} = b; if (id === PREMIER) { const {moteur, f} = o; for (const n of Object.keys(o)) delete o[n]; Object.assign(o, x, {moteur: moteur ?? choix}, f ? {f} : {}); } else (o.f ||= {})[id] = x; } else o.moteur = choix; delete o.cle; o.moteur ??= choix; try { localStorage.setItem(k, JSON.stringify(o)); } catch {} }
const ranger = async (k, cle, phrase) => { await Coffre.ranger(k, cle, phrase); if (await Coffre.lire(k, phrase) !== cle) throw Error('coffre'); };
/* Chaque compte de l'appareil a ses fournisseurs et ses clés. Une clé laissée en clair par la version 13 est chiffrée, relue, puis retirée du stockage en clair. */
async function compte(id) {
  const k = RANGE = 'mst-ia' + (id ? '-' + id : ''), {moteur, f, ...g} = lireRange(k), B = blocs = {[PREMIER]: {...neuf(), ...g}}; for (const [n, x] of Object.entries(f || {})) B[n] = {...neuf(), ...x, cle: ''}; choix = moteur || PREMIER;
  await Promise.all(Object.entries(B).map(async ([n, b]) => {
    try {
      if (b.cle) { await ranger(nomCoffre(n, k), b.cle, ''); b.coffre = 'simple'; b.ancienne = true; garder(n, k, b); }
      else if (b.coffre === 'simple') { b.cle = await Coffre.lire(nomCoffre(n, k)) || ''; if (!b.cle) { b.coffre = ''; garder(n, k, b); } }
    } catch (e) { console.warn('Coffre indisponible', e); b.sansCoffre = true; }
  }));
  if (B === blocs) dispatchEvent(new Event('ia-hote'));
}
const oublier = () => { const k = RANGE, N = new Set([PREMIER, ...Object.keys(blocs), ...Object.keys(lireRange(k).f || {}), ...Fournisseurs.liste().map(f => f.id)]); for (const x of [k, usageCle(k)]) try { localStorage.removeItem(x); } catch {} blocs = {}; choix = PREMIER; return Promise.all([...N].map(n => Coffre.oter(nomCoffre(n, k)))).catch(() => {}); };
/* regler({moteur}) change de fournisseur ; les autres champs règlent celui qui est choisi. */
function regler({moteur, ...r}) { if (moteur) { choix = moteur; garder(); } if (Object.keys(r).length) { Object.assign(bloc(), r); garder(choix); } }
/* Enregistre la clé du fournisseur choisi. Sans chiffrement possible, elle sert jusqu'à la fermeture et n'est pas écrite. */
async function enregistrerCle(r, phrase = '') {
  const id = choix, g = bloc(), k = RANGE; Object.assign(g, r); try { await ranger(nomCoffre(id, k), g.cle, phrase); g.coffre = phrase ? 'phrase' : 'simple'; delete g.sansCoffre; } catch (e) { console.warn('Coffre indisponible', e); g.coffre = ''; g.sansCoffre = true; } garder(id, k, g); return !g.sansCoffre;
}
async function effacerCle() { const id = choix, k = RANGE; Object.assign(bloc(), {cle: '', modele: '', noms: [], infos: {}, coffre: '', ancienne: false}); garder(id); await Coffre.oter(nomCoffre(id, k)).catch(() => {}); }
async function deverrouiller(phrase) { const g = bloc(); try { const c = await Coffre.lire(nomCoffre(choix), phrase); if (c) g.cle = c; return !!c; } catch { return false; } }

/* ---------- Usage du jour, par fournisseur ---------- */
const usageCle = (k = RANGE) => k.replace('mst-ia', 'mst-ia-usage'), jour = f => new Intl.DateTimeFormat('en-CA', {timeZone: f?.fuseau, year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());
function usage(id = choix) { const f = Fournisseurs.lire(id), u = lireRange(usageCle())[id], j = jour(f); return u?.j === j ? u : {j, n: 0, e: 0, s: 0, c: 0, vides: {}}; } // n demandes, e et s jetons lus et écrits, c dépense estimée, vides : modèles au quota atteint
function noter(id, f, k = RANGE) { const o = lireRange(usageCle(k)), u = o[id]?.j === jour(Fournisseurs.lire(id)) ? o[id] : {j: jour(Fournisseurs.lire(id)), n: 0, e: 0, s: 0, c: 0, vides: {}}; f(u); o[id] = u; try { localStorage.setItem(usageCle(k), JSON.stringify(o)); } catch {} }
const compter = (id, m, r, k) => r && noter(id, u => { const p = Fournisseurs.lire(id)?.prix(r.modele || m) || Fournisseurs.lire(id)?.prix(m); u.e += r.entree || 0; u.s += r.sortie || 0; if (p) u.c += ((r.entree || 0) * p[0] + (r.sortie || 0) * p[1]) / 1e6; if (r.modele) u.m = r.modele; }, k);
/* Heure locale de la prochaine remise à zéro du quota du jour. */
function remise(id = choix) { const f = Fournisseurs.lire(id); if (!f?.remise) return ''; const j = jour(f), d = new Date(); d.setMinutes(0, 0, 0); for (let n = 0; n < 26; n++) { d.setHours(d.getHours() + 1); if (new Intl.DateTimeFormat('en-CA', {timeZone: f.fuseau, year: 'numeric', month: '2-digit', day: '2-digit'}).format(d) !== j) break; } return d.toLocaleTimeString('fr-FR', {hour: 'numeric', minute: '2-digit'}).replace(':00', ' h').replace(':', ' h '); }

const MESSAGES = {
  'hors-ligne': 'Pas de connexion. L\'IA attend, tout le reste fonctionne.', cle: 'La clé est refusée. Vérifiez qu\'elle est complète et active.', quota: 'Limite gratuite atteinte pour le moment. Réessayez plus tard ou choisissez un autre modèle.',
  occupe: 'Le service d\'IA est surchargé en ce moment. Votre connexion n\'est pas en cause. Réessayez dans quelques minutes.', modele: 'Ce modèle n\'est plus disponible. Choisissez-en un autre dans les réglages.', refus: 'L\'IA a refusé de répondre à cette demande.',
  coupe: 'La réponse était trop longue et a été coupée. Choisissez un sous-chapitre plus court.', format: 'La réponse reçue n\'a pas la forme attendue. Relancez la demande.', annule: 'Demande arrêtée.', reseau: 'Le service n\'a pas répondu. Vérifiez la connexion, puis réessayez.', image: 'Ce moteur ne lit pas les images.', partie: 'Cette partie du cours n\'existe plus. Créez un nouveau dossier.', accord: 'L\'accès à l\'IA n\'a pas été accordé.',
  lent: 'Le service n\'a pas répondu à temps. Réessayez plus tard, ou choisissez un modèle plus léger dans Paramètres, Moteur d\'IA.', fuite: 'Google a bloqué cette clé, car elle a été vue en public. Supprimez-la sur la page de Google, créez-en une autre et collez-la ici, sans la photographier.',
  mavoix: 'La copie de votre voix n\'a pas été acceptée : elle n\'existe pas avec cette clé, ou ce modèle ne la lit pas. Choisissez le modèle « Le plus naturel », ou refaites-la dans Paramètres, « Ma voix ».',
  copie: 'Google n\'a pas pu copier cette voix.', copieFermee: 'Google n\'ouvre pas la copie de voix à cette clé. Il faut peut-être une clé avec paiement activé. Les autres voix naturelles restent utilisables.',
  solde: 'Votre compte chez ce fournisseur n\'a plus de crédit, ou sa limite de dépense est atteinte. Rechargez-le, ou choisissez un autre fournisseur.', limite: 'Vous avez atteint la limite de demandes par jour que vous avez fixée. Elle se change dans Paramètres, Moteur d\'IA.', pays: 'Ce fournisseur n\'est pas ouvert dans votre pays.', long: 'Ce texte est trop long pour ce modèle. Choisissez un sous-chapitre plus court.', demande: 'Le fournisseur n\'a pas accepté la demande.'
};
function message(e) {
  if (e?.code === 'quota' && e.fournisseur) { // le détail n'est connu que si l'erreur vient d'un envoi
    const f = Fournisseurs.lire(e.fournisseur), autre = f?.relais(e.modele, blocs[e.fournisseur]?.noms || []).length, conseil = e.voix ? ' Vous pouvez essayer l\'autre modèle de voix, ou la voix de l\'appareil.' : autre && !blocs[e.fournisseur]?.relais ? ' Vous pouvez aussi choisir un autre modèle gratuit.' : '';
    if (e.nul) return `Le modèle ${e.modele} n'a pas de quota gratuit pour votre compte.${conseil || ' Choisissez-en un autre.'}`; if (e.jour) return `Quota gratuit du jour atteint pour ${e.modele}. Il repart à zéro vers ${remise(e.fournisseur)}.${conseil}`;
    if (!f?.remise) return `Trop de demandes à la suite pour ${f?.nom}. Réessayez dans ${e.attente > 90 ? Math.ceil(e.attente / 60) + ' minutes' : 'une minute'}.`; if (e.attente) return `Trop de demandes en peu de temps. Réessayez dans ${e.attente > 90 ? Math.ceil(e.attente / 60) + ' minutes' : e.attente + ' secondes'}.${conseil}`;
  }
  if (e?.code === 'copie') return `${MESSAGES.copie}${e.detail ? ` Sa réponse : « ${e.detail} ».` : ''} Refaites les deux enregistrements au même endroit, en lisant la phrase d'accord mot pour mot.`;
  if (e?.code === 'copieFermee') return `${MESSAGES.copieFermee}${e.detail ? ` Sa réponse : « ${e.detail} ».` : ''}`;
  return e?.code === 'demande' && e.detail ? `${MESSAGES.demande} Sa réponse : « ${e.detail} »` : MESSAGES[e?.code] || MESSAGES.reseau;
}

/* ---------- Moteurs vus par les outils ---------- */
const MOTEURS = {
  aucun: {nom: 'Désactivée', pret: () => false},
  copier: {nom: 'Copier-coller, sans clé', dest: 'l\'assistant de votre choix', manuel: true, pret: () => true},
  hote: {get nom() { return hote?.nom; }, get dest() { return hote?.dest; }, get images() { return hote?.images; }, pret: () => !!hote, envoyer: async (d, s) => ({texte: await hote.envoyer(d, s)})}
};
const deFournisseur = f => ({nom: f.nom, dest: f.dest, avecCle: true, get images() { const b = bloc(f.id); return f.images && b.infos?.[b.modele]?.images !== false; }, pret: () => !!(bloc(f.id).cle && bloc(f.id).modele), envoyer: (d, s) => envoyer(f, d, s)});
const moteur = () => { const f = Fournisseurs.lire(choix); return f ? deFournisseur(f) : MOTEURS[choix] || MOTEURS.aucun; };
const enLigne = () => navigator.onLine !== false, attendre = (ms, signal) => new Promise((ok, ko) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); ko(erreur('annule')); }, {once: true}); });
/* Début de la demande en cours, pour que l'écran montre le temps d'attente. */
let debuts = []; const suivre = async f => { const d = {t: Date.now()}; debuts.push(d); try { return await f(); } finally { debuts = debuts.filter(x => x !== d); } };
/* Un modèle gratuit plus rapide que celui-ci, s'il y en a un. */
const plusLeger = () => { const f = Fournisseurs.lire(choix), b = f && bloc(f.id), l = f?.legers?.(b.noms || []) || []; return l.includes(b?.modele) ? '' : l[0] || ''; };
/* Relecture (relecture.js) : 'rapide', 'soignee' ou 'maximale', au choix de l'utilisateur pour chaque fournisseur. */
const soin = () => (choix === 'hote' || Fournisseurs.lire(choix)) ? bloc().soin || Fournisseurs.lire(choix)?.soin || 'soignee' : 'rapide';
const plusFort = () => { const f = Fournisseurs.lire(choix), b = f && bloc(f.id); return b && f.forts?.((b.noms || []).filter(n => !usage(f.id).vides[n]))[0] || ''; };
/* Service surchargé : trois nouveaux essais, de plus en plus espacés, puis un autre modèle gratuit du même service, même sans le réglage du quota.
   Un modèle payant n'est jamais remplacé ni choisi ainsi. « patience » dit à l'écran ce qui se passe. */
const PAUSES = [2000, 6000, 14000]; let patience = '';
const secours = (f, b, m, essayes) => f.gratuit?.(m) ? f.relais(m, b.noms || []).filter(n => !essayes.has(n) && !usage(f.id).vides[n])[0] : '';
/* Un envoi : limite fixée par l'utilisateur, de nouveaux essais si le service est surchargé, puis, si l'utilisateur l'a permis, un autre modèle gratuit
   du même fournisseur quand le quota est atteint. Jamais un autre fournisseur : le texte n'irait plus chez le destinataire annoncé. */
async function envoyer(f, d, signal) {
  const b = bloc(f.id), k = RANGE, essayes = new Set(), relais = b.relais && !d.modele; let m = d.modele || b.modele, surcharge = 0, coupures = 0, changes = 0; // d.modele : modèle demandé pour cet envoi seulement
  if (relais && usage(f.id).vides[m]) m = f.relais(m, b.noms || []).find(n => !usage(f.id).vides[n]) || m;
  try { for (;;) {
    if (b.limite && usage(f.id).n >= b.limite) throw erreur('limite'); essayes.add(m); noter(f.id, u => { u.n++; }, k);
    try { const r = await suivre(() => f.envoyer(d, {cle: b.cle, modele: m, infos: b.infos?.[m]}, signal)); compter(f.id, m, r, k); return r; }
    catch (e) {
      Object.assign(e, {fournisseur: f.id, modele: m}); compter(f.id, m, e.usage, k); if (signal?.aborted) throw e;
      if (e.code === 'reseau' && enLigne() && !coupures++) { patience = 'La réponse n\'est pas arrivée. Nouvel essai…'; await attendre(3000, signal); continue; }
      if (e.code === 'occupe') {
        if (!changes && surcharge < PAUSES.length) { patience = `Service surchargé. Nouvel essai dans ${PAUSES[surcharge] / 1000} secondes.`; await attendre(PAUSES[surcharge++], signal); patience = ''; continue; }
        const n = !d.modele && changes < 2 && secours(f, b, m, essayes); if (!n) throw e; patience = `${m} est surchargé. Essai avec ${n}, gratuit lui aussi.`; changes++; m = n; continue;
      }
      if (e.code !== 'quota') throw e; if (e.jour || e.nul) noter(f.id, u => { u.vides[m] = 1; }, k);
      const s = relais && f.relais(m, b.noms || []).find(n => !essayes.has(n) && !usage(f.id).vides[n]); if (!s) throw e; m = s;
    }
  } } finally { patience = ''; }
}
/* Voix : le fournisseur choisi s'il sait parler, sinon le premier qui sait. Un second essai si le service est surchargé ; un modèle au quota atteint n'est jamais remplacé en silence. */
const parleur = () => [Fournisseurs.lire(choix), ...Fournisseurs.liste()].find(f => f?.parler);
async function parler(d, signal) {
  const f = parleur(), b = f && bloc(f.id), k = RANGE; if (!b?.cle) throw erreur('cle'); if (!enLigne()) throw erreur('hors-ligne');
  for (let n = 0;; n++) {
    if (b.limite && usage(f.id).n >= b.limite) throw erreur('limite'); noter(f.id, u => { u.n++; }, k);
    try { const r = await suivre(() => f.parler(d, {cle: b.cle}, signal)); compter(f.id, d.modele, r, k); return r; }
    catch (e) { Object.assign(e, {fournisseur: f.id, modele: d.modele, voix: true}); compter(f.id, d.modele, e.usage, k); if (signal?.aborted || e.code !== 'occupe' || n) throw e; await attendre(2000, signal); }
  }
}
/* Copie de la voix de l'utilisateur (mavoix.js), chez le même fournisseur que la voix naturelle. Aucun second essai : un enregistrement ne part qu'une fois par appui. */
const surVoix = nom => async (...a) => { const signal = a.pop(), f = parleur(), b = f && bloc(f.id); if (!f?.[nom] || !b?.cle) throw erreur('cle'); if (!enLigne()) throw erreur('hors-ligne'); try { return await suivre(() => f[nom](...a, {cle: b.cle}, signal)); } catch (e) { throw Object.assign(e, {fournisseur: f.id, modele: f.voix.modeles[0][0], voix: true}); } };
/* Essai demandé par l'utilisateur : service joignable, clé acceptée, puis une courte demande sans aucun texte de cours. */
async function tester(signal) {
  const f = Fournisseurs.lire(choix), b = bloc(), R = [], etape = async (nom, g) => { const t = performance.now(); try { const x = await g(); R.push({nom, ok: true, ms: Math.round(performance.now() - t), detail: x || ''}); return true; } catch (e) { if (!e.code) console.error(e); if (e.code === 'annule') throw e; R.push({nom, ok: false, detail: message(Object.assign(e, {fournisseur: f.id, modele: e.modele || b.modele}))}); return false; } };
  if (!enLigne()) return [{nom: 'Connexion', ok: false, detail: MESSAGES['hors-ligne']}];
  if (!b.cle) { if (await etape(`${f.nom} répond`, async () => { await suivre(async () => f.joindre?.(signal)); })) R.push({nom: 'Clé', ok: null, detail: b.coffre === 'phrase' ? 'Entrez votre phrase secrète pour l\'ouvrir.' : 'Aucune clé pour le moment. Les fonctions sans IA marchent quand même.'}); return R; }
  let l; if (!await etape('Clé acceptée', async () => { l = await suivre(() => f.modeles(b.cle, signal)); if (!l.noms.length) throw erreur('modele'); return `${l.noms.length} modèle${l.noms.length > 1 ? 's' : ''} ouvert${l.noms.length > 1 ? 's' : ''} à cette clé`; })) return R;
  Object.assign(b, {noms: l.noms, infos: l.infos || {}}); garder(f.id);
  if (!l.noms.includes(b.modele)) { R.push({nom: `Modèle ${b.modele}`, ok: false, detail: MESSAGES.modele}); return R; }
  await etape('Réponse du modèle', async () => { const r = await envoyer(f, {systeme: 'Tu réponds en JSON.', texte: 'Réponds exactement : {"ok":true}'}, signal); return r.modele; }); const x = R.at(-1), leger = plusLeger(); if (x.ok && x.ms > 15000) x.conseil = `Tout marche, mais ce modèle répond lentement en ce moment.${leger ? ` Pour aller plus vite, choisissez ${leger} dans « Modèle », puis refaites le test.` : ' Réessayez plus tard, ou choisissez un autre modèle.'}`; return R;
}

/* Lit l'objet JSON d'une réponse, même entouré de texte ou d'un bloc de code. */
function objet(t) {
  const a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a < 0 || b < a) throw erreur('format');
  const s = t.slice(a, b + 1); try { return JSON.parse(s); } catch { try { return JSON.parse(s.replace(/[\u201c\u201d](?=\s*[:,}\]])|(?<=[{,[:]\s*)[\u201c\u201d]/g, '"').replace(/,\s*([}\]])/g, '$1')); } catch { try { return JSON.parse(recoudre(s)); } catch { throw erreur('format'); } } }
}
/* Un modèle léger oublie parfois les guillemets d'une valeur, ou la virgule après elle (vu le 2 janvier 2027 avec gemini-flash-lite-latest). Essayé seulement quand la réponse est illisible. */
const recoudre = s => s.replace(/("\w{1,20}"\s*:\s*)(?!true\b|false\b|null\b)([^\s"[{\d-][^"{}[\]]*?)"?\s*(,?)\s*(?="\w{1,20}"\s*:|[}\]])/g, (_, c, v, g, i, t) => `${c}${JSON.stringify(v.trim().replace(/,$/, ''))}${/^\s*"/.test(t.slice(i + _.length)) ? ',' : ''}`).replace(/(")(\s*\n\s*)(?="\w{1,20}"\s*:)/g, '$1,$2').replace(/,\s*([}\]])/g, '$1');
async function demander(d, signal, brut) { // brut : rend le texte tel quel
  const m = moteur(); if (!m.pret() || m.manuel) throw erreur('cle'); if (!enLigne()) throw erreur('hors-ligne'); if (d.images?.length && !m.images) throw erreur('image');
  for (let n = 0;; n++) { // réponse illisible : redemandée une seule fois
    const {texte} = await m.envoyer(d, signal); if (brut) return texte;
    try { return objet(texte); } catch (e) { if (n || signal?.aborted) throw Object.assign(e, {redemande: true}); console.warn('Réponse illisible, nouvel essai'); }
  }
}
const etat = id => { const f = Fournisseurs.lire(id), b = bloc(id); return {id, nom: f.nom, pret: !!(b.cle && b.modele), verrou: b.coffre === 'phrase' && !b.cle, modele: b.modele}; };
return {compte, oublier, enregistrerCle, effacerCle, deverrouiller, demander, parler, copierVoix: surVoix('copierVoix'), mesVoix: surVoix('mesVoix'), oterVoix: surVoix('oterVoix'), tester, modeles: (cle, signal) => suivre(() => Fournisseurs.lire(choix).modeles(cle, signal)), plusLeger, get patience() { return patience; }, pauser: attendre, get attente() { return debuts.length ? Date.now() - debuts[0].t : 0; }, objet, regler, message, erreur, enLigne, moteur, usage, remise,
  /* vrai tant que l'utilisateur n'a rien réglé : les outils proposent alors le copier-coller */
  get libre() { return choix === 'aucun' || !!Fournisseurs.lire(choix) && !bloc().cle && !bloc().coffre; }, get verrouille() { return !!Fournisseurs.lire(choix) && bloc().coffre === 'phrase' && !bloc().cle; },
  /* Ce que la voix naturelle propose, et si une clé est prête pour elle. */
  get voix() { const f = parleur(), b = f && bloc(f.id); return f && {nom: f.nom, dest: f.dest, ...f.voix, pret: !!b.cle, verrou: b.coffre === 'phrase' && !b.cle}; },
  get soin() { return soin(); }, get plusFort() { const n = plusFort(); return n === bloc().modele ? '' : n; },
  get fournisseur() { return Fournisseurs.lire(choix) || null; }, etats: () => Fournisseurs.liste().map(f => etat(f.id)),
  moteurs: () => [...(hote ? [{id: 'hote', nom: hote.nom}] : []), ...Fournisseurs.liste().map(f => ({id: f.id, nom: `${f.nom}, avec votre clé`})), {id: 'copier', nom: MOTEURS.copier.nom}, {id: 'aucun', nom: MOTEURS.aucun.nom}],
  get reglage() { return {...(Fournisseurs.lire(choix) ? bloc() : neuf()), moteur: choix}; }, accueillir(h) { hote = h; dispatchEvent(new Event('ia-hote')); }};
})();
