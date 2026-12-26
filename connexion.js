/* MED STUDY TOOLS · connexion.js : projet Firebase de la connexion et de la synchronisation.
   Tant que apiKey est vide, la connexion en ligne n'est pas proposée et rien ne contacte Firebase.
   Ces valeurs ne sont pas secrètes : ce sont les règles Firestore (firestore.rules) qui protègent les données. */
window.MST_FIREBASE = {
  apiKey: 'AIzaSyAdFh-7mp_U01XVGL_7bFjPiNFq01jhUys',
  authDomain: 'studymaster27-aca9b.firebaseapp.com',
  projectId: 'studymaster27-aca9b',
  appId: '1:880878447736:web:fdd2c4a3ba00da2b97118d',
  google: false,       // true après avoir activé Google dans Authentication
  drive: '880878447736-ufe8p9d5vrfr3b97ivkk3dhgsuhmngqi.apps.googleusercontent.com', // identifiant client Google (public) pour ranger les fichiers dans le Drive de chacun ; vide = non proposé
  driveEssai: true,    // proposé seulement sur un appareil où l'on a ouvert pdf-master.html?drive=essai ; false = proposé à tous
  moDrive: 2048,       // part de chaque utilisateur dans son propre Drive
  fichiers: 'firestore', // fournisseur de stockage des fichiers, voir nuage.js
  moParPersonne: 250,  // part de chaque utilisateur ; le forfait gratuit donne 1 Gio pour tout le projet
  moParFichier: 50
};
