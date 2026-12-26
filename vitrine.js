/* Dr.A Realm Mastery · vitrine.js : la présentation publique de l'accueil.
   Un compte accepté ne la voit pas : son tableau de bord la remplace. Ce fichier n'ouvre aucun outil. */
(() => {
let p; try { p = JSON.parse(localStorage.getItem('mst-acces')); } catch {}
if (p?.uid) document.documentElement.classList.add('membre');
document.addEventListener('DOMContentLoaded', () => { for (const [n, h] of [['arche', Commun.ARCHE + Commun.marque()], ['ecg', Commun.ECG]]) { const e = document.querySelector(`[data-deco=${n}]`); if (e) e.outerHTML = h; } const n = document.querySelector('#nav [data-vitrine]'); if (n) n.insertAdjacentHTML('beforebegin', Commun.marque()); });
})();
