/* MED STUDY MEET · reglages.js : adresse du serveur d'accès. Ce n'est pas un secret.
   Tant qu'elle est vide, les réunions s'ouvrent seulement par le lien de secours. */
window.MEET_REGLAGES = {serveur: 'https://med-study-meet.samsidoofla3.workers.dev', video: ''}; // video : serveur des salles Cloudflare ; vide, tout passe par LiveKit
/* Liens d'invitation bloqués par le propriétaire : seule leur empreinte est écrite ici, jamais le code. Ce fichier est toujours lu en ligne.
   Le blocage est fait par la page ; pour fermer vraiment une réunion, il faut aussi l'annuler. */
window.LIENS_FERMES = ['76ec64f9'];
window.lienFerme = t => {
  let c = String(t || ''); try { c = decodeURIComponent(c); } catch {}
  c = (c.match(/#?i=([A-Za-z0-9]+)/)?.[1] || c).toUpperCase().replace(/[^A-Z0-9]/g, ''); let h = 0x811c9dc5; for (const x of c) h = Math.imul(h ^ x.charCodeAt(0), 0x01000193) >>> 0;
  return window.LIENS_FERMES.includes(h.toString(16).padStart(8, '0'));
};
