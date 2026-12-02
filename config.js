/*
 * Configuration du site Ressources R&T.
 *
 * apiKey : clé API Google Cloud (Google Drive API v3), restreinte
 *          à l'API Drive et aux référents HTTP du site.
 *          Cette clé est publique par nature (elle est envoyée par le navigateur) :
 *          c'est la restriction par référent qui la protège.
 *
 * semesters : les seuls dossiers Drive affichés par le site.
 *             Chaque dossier doit être partagé en « Tous les utilisateurs
 *             disposant du lien » (lecteur).
 */
window.RT_CONFIG = {
  apiKey: "AIzaSyCQ7wWywa_Q_244riTPJFRVPx_vewUSGGk",

  semesters: [
    { id: "s1", label: "S1", title: "Semestre 1", year: "RT1", folderId: "1kK44PARuNnRGUVYf7ggNjF8dcQViovqI" },
    { id: "s2", label: "S2", title: "Semestre 2", year: "RT1", folderId: "1K-qhx8fJGxBJr0YKLmZmMMuqSV7HXwND" },
    { id: "s3", label: "S3", title: "Semestre 3", year: "RT2", folderId: "1EwdH1yWGclAa4RJUg3sklMdtdRS7QnlA" },
    { id: "s4", label: "S4", title: "Semestre 4", year: "RT2", folderId: "1Tb7Ez8A4MLe9nbuu33oNDvYbOUiNpLdq" }
  ]
};
