/* ESPACE SOCIAL · reglages.js : vos adresses sur YouTube, TikTok et WhatsApp. Rien de secret ici.
   Une ligne laissée vide n'affiche rien. Pour changer un lien, modifiez seulement ce qui est entre apostrophes. */
window.SOCIAL_REGLAGES = {
  youtube: {
    chaine: 'https://www.youtube.com/@DraRealm',
    playlists: []      // {nom: 'Cardiologie', lien: 'https://www.youtube.com/playlist?list=PL...'}
  },
  tiktok: {
    compte: 'https://www.tiktok.com/@drarealm',
    videos: []         // {nom: 'Le choc en 1 minute', lien: 'https://www.tiktok.com/@votrenom/video/123...'}
  },
  whatsapp: {
    groupe: '',        // invitation, 'https://chat.whatsapp.com/...'
    chaine: '',        // 'https://whatsapp.com/channel/...'
    numero: ''         // numéro avec l'indicatif, visible par tous ceux qui ouvrent la page
  }
};
