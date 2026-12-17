// =============================================================================
// Service worker du tableau de bord (GitHub Pages, sous-dossier /cellule-tableau/) :
//  - rend le site installable sur le téléphone (« Ajouter à l'écran d'accueil ») ;
//  - garde une copie de la coquille (HTML/CSS/JS) pour s'ouvrir même avec un réseau faible ;
//  - affiche la notification envoyée par la chaîne quotidienne (scripts/notifier.mjs).
// Les données (api.github.com, autre adresse) ne passent JAMAIS par ce cache.
// Tous les chemins sont RELATIFS : le site vit dans un sous-dossier de billycredo.github.io.
// =============================================================================

const CACHE = "cellule-v5";
const COQUILLE = ["./", "index.html", "style.css", "config.js", "github.js", "app.js", "crm.js", "comen.js", "historique.js", "parametres.js", "manifest.webmanifest", "icone-192.png"];
const PORTEE = new URL("./", self.location).href; // https://billycredo.github.io/cellule-tableau/

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(COQUILLE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((noms) => Promise.all(noms.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

// Réseau d'abord (toujours la dernière version), copie locale si le réseau échoue.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || !url.href.startsWith(PORTEE)) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        const copie = r.clone();
        if (r.ok) caches.open(CACHE).then((c) => c.put(e.request, copie));
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("index.html")))
  );
});

// Notification « travail du jour prêt ». L'envoi se fait sans contenu chiffré :
// le texte est donc fixé ici.
// - tag propre à chaque jour : la notification d'aujourd'hui n'écrase jamais en silence celle
//   d'hier restée non lue (et deux envois le même jour n'en font qu'une) ;
// - renotify + vibrate : le téléphone sonne/vibre même si une notification du même jour existe ;
// - requireInteraction: false : comportement normal d'Android (pas de bannière bloquée).
self.addEventListener("push", (e) => {
  let donnees = {};
  try { donnees = e.data ? e.data.json() : {}; } catch { /* push sans contenu */ }
  const jour = new Date(Date.now() + 3600e3).toISOString().slice(0, 10); // date du Bénin (UTC+1)
  e.waitUntil(
    self.registration.showNotification(donnees.titre || "La Cellule Structure", {
      body: donnees.texte || "Le travail du jour est prêt : post et prospects à valider.",
      icon: "icone-192.png",
      badge: "icone-192.png",
      tag: `travail-du-jour-${jour}`,
      renotify: true,
      requireInteraction: false,
      vibrate: [200, 100, 200],
      timestamp: Date.now(),
      data: { url: PORTEE },
    })
  );
});

// Clic sur la notification : ouvre (ou ramène au premier plan) le tableau de bord.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((fenetres) => {
      const ouverte = fenetres.find((f) => f.url.startsWith(PORTEE));
      return ouverte ? ouverte.focus() : self.clients.openWindow(e.notification.data?.url || PORTEE);
    })
  );
});
