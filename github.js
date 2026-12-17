// =============================================================================
// Accès à GitHub depuis le navigateur (le tableau de bord n'a pas de serveur à lui).
//
// LIRE : les données sont dans le dépôt PRIVÉ (data/tableau.json : un seul fichier, tout le
//   tableau de bord). Le navigateur les lit avec l'API GitHub et le jeton de Crédo.
// ÉCRIRE : un site GitHub Pages ne peut exécuter aucun code serveur. Chaque clic à enregistrer
//   déclenche le workflow « Tableau de bord — action » (workflow_dispatch) avec la demande ;
//   on suit le run, puis on lit la réponse dans data/tableau.json (resultats[id]).
//
// LE JETON : jeton GitHub « à portée fine » (fine-grained), limité au seul dépôt cellule-structure,
// avec deux droits : Contents = lecture seule, Actions = lecture et écriture. Gardé dans ce
// navigateur seulement (localStorage), jamais dans le code ni dans un dépôt. Il ne permet ni de
// lire les secrets (Gemini, Buffer…) ni de modifier le code. Voir CLAUDE.md.
// =============================================================================

const CLE_JETON = "cellule-jeton-github";
const CLE_EN_ATTENTE = "cellule-demandes-en-attente";
const DUREE_MAX_ATTENTE_MS = 15 * 60_000;

// localStorage peut être bloqué (navigation privée) : on ne plante jamais pour autant.
const stockageLocal = {
  lire(cle) { try { return localStorage.getItem(cle); } catch { return null; } },
  ecrire(cle, valeur) { try { localStorage.setItem(cle, valeur); } catch { /* ignoré */ } },
  retirer(cle) { try { localStorage.removeItem(cle); } catch { /* ignoré */ } },
};

const jetonGitHub = () => stockageLocal.lire(CLE_JETON) || "";
const enregistrerJeton = (j) => stockageLocal.ecrire(CLE_JETON, j);
const oublierJeton = () => stockageLocal.retirer(CLE_JETON);
const pauseMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** Appel de l'API GitHub avec le jeton. Renvoie la Response brute. */
function appelGitHub(chemin, { methode = "GET", corps, accept = "application/vnd.github+json", keepalive = false } = {}) {
  return fetch(`${CELLULE.api}${chemin}`, {
    method: methode,
    cache: "no-store", // toujours la dernière version (jamais une copie du navigateur)
    keepalive,
    headers: {
      Authorization: `Bearer ${jetonGitHub()}`,
      Accept: accept,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(corps ? { "Content-Type": "application/json" } : {}),
    },
    body: corps ? JSON.stringify(corps) : undefined,
  });
}

/** Message clair pour une réponse d'erreur de GitHub. */
async function erreurGitHub(r, contexte = "") {
  const corps = await r.json().catch(() => ({}));
  const message = corps.message || "";
  let texte;
  if (r.status === 401) texte = "jeton GitHub refusé (expiré ou supprimé ?). Crée un nouveau jeton puis reconnecte-toi.";
  else if (r.status === 403 && /rate limit/i.test(message)) texte = "trop de requêtes vers GitHub pour l'instant : réessaie dans quelques minutes.";
  else if (r.status === 403) texte = `ton jeton n'a pas le droit nécessaire${contexte === "action" ? " : il lui faut « Actions : Read and write » sur le dépôt cellule-structure" : ""}.`;
  else if (r.status === 404) texte = contexte === "action"
    ? "workflow « tableau-action.yml » introuvable (code pas encore poussé sur GitHub ?) ou jeton sans le droit « Actions »."
    : "introuvable : le jeton n'a pas accès au dépôt cellule-structure (vérifie « Repository access »).";
  else if (r.status === 422) texte = `demande refusée par GitHub (${message || "données invalides"}).`;
  else texte = `erreur GitHub HTTP ${r.status}${message ? ` (${message})` : ""}.`;
  return Object.assign(new Error(texte), { statut: r.status });
}

const cheminContenu = (p) => `/repos/${CELLULE.depot}/contents/${p.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(CELLULE.branche)}`;

/** Lit un fichier JSON du dépôt privé (null s'il n'existe pas). */
async function lireFichierJson(chemin) {
  const r = await appelGitHub(cheminContenu(chemin), { accept: "application/vnd.github.raw+json" });
  if (r.status === 404) return null;
  if (!r.ok) throw await erreurGitHub(r);
  return r.json();
}

/** Lit un fichier binaire du dépôt privé (image) → Blob, ou null. */
async function lireFichierBinaire(chemin) {
  const r = await appelGitHub(cheminContenu(chemin), { accept: "application/vnd.github.raw+json" });
  if (!r.ok) return null;
  return r.blob();
}

/** Vérifie le jeton : accès au dépôt privé. Renvoie null si tout va bien, sinon le message. */
async function verifierJeton() {
  const r = await appelGitHub(`/repos/${CELLULE.depot}`);
  if (r.ok) return null;
  return (await erreurGitHub(r)).message;
}

// --- Demandes en attente (survivent à un rechargement de la page) ---------------
// Une demande envoyée mais dont la réponse n'est pas encore dans data/tableau.json est réappliquée
// à l'affichage, pour que le statut choisi ne « revienne » pas en arrière pendant le run.

function demandesEnAttente() {
  let liste = [];
  try { liste = JSON.parse(stockageLocal.lire(CLE_EN_ATTENTE) || "[]"); } catch { /* illisible */ }
  return liste.filter((d) => Date.now() - d.envoye_le < DUREE_MAX_ATTENTE_MS);
}
function memoriserDemande(d) { stockageLocal.ecrire(CLE_EN_ATTENTE, JSON.stringify([...demandesEnAttente().filter((x) => x.id !== d.id), d])); }
function oublierDemande(id) { stockageLocal.ecrire(CLE_EN_ATTENTE, JSON.stringify(demandesEnAttente().filter((x) => x.id !== id))); }

/** Garde seulement les demandes dont le tableau ne contient pas encore la réponse. */
function nettoyerDemandes(tableau) {
  const restantes = demandesEnAttente().filter((d) => !tableau?.resultats?.[d.id]);
  stockageLocal.ecrire(CLE_EN_ATTENTE, JSON.stringify(restantes));
  return restantes;
}

// --- Envoyer une demande au workflow --------------------------------------------

const nouvelId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Déclenche le workflow avec ces actions. Renvoie l'identifiant de la demande. */
async function declencherDemande(actions, { keepalive = false } = {}) {
  const id = nouvelId();
  const demande = JSON.stringify({ id, actions });
  if (demande.length > 60_000) throw new Error("Demande trop longue pour GitHub (texte trop grand).");
  const r = await appelGitHub(`/repos/${CELLULE.depot}/actions/workflows/${CELLULE.workflow}/dispatches`, {
    methode: "POST",
    corps: { ref: CELLULE.branche, inputs: { id, demande } },
    keepalive,
  });
  if (r.status !== 204 && !r.ok) throw await erreurGitHub(r, "action");
  memoriserDemande({ id, actions, envoye_le: Date.now() });
  return id;
}

const ETAPES_RUN = { queued: "en file d'attente chez GitHub", waiting: "en file d'attente chez GitHub", pending: "en file d'attente chez GitHub", in_progress: "en cours", completed: "terminé" };

/**
 * Suit le run de la demande `id` puis renvoie { resultat, tableau } :
 *   resultat = { ok, actions: [{ type, ok, erreur?, post?, commentaire? }] } (data/actions-resultats.json)
 *   tableau  = le nouveau data/tableau.json (null si illisible)
 * `surEtape(texte)` est appelée à chaque changement (« en file d'attente », « en cours »…).
 */
async function attendreResultat(id, { surEtape = () => {}, delaiMax = 8 * 60_000 } = {}) {
  const debut = Date.now();
  let run = null;
  let fini = 0; // moment où le run a été vu terminé
  surEtape("démarrage du workflow GitHub");
  while (Date.now() - debut < delaiMax) {
    await pauseMs(run?.status === "completed" ? 2500 : 4000);
    if (run?.status !== "completed") {
      const r = await appelGitHub(`/repos/${CELLULE.depot}/actions/workflows/${CELLULE.workflow}/runs?event=workflow_dispatch&per_page=20`).catch(() => null);
      if (r?.ok) {
        const runs = (await r.json()).workflow_runs || [];
        run = runs.find((x) => x.display_title === `Tableau ${id}`) || run;
        if (run) surEtape(ETAPES_RUN[run.status] || run.status);
      }
      if (run?.status === "completed") fini = Date.now();
      else continue;
    }
    const tableau = await lireFichierJson("data/tableau.json").catch(() => null);
    const resultat = tableau?.resultats?.[id];
    if (resultat) {
      oublierDemande(id);
      return { resultat, tableau };
    }
    if (run.conclusion !== "success") {
      oublierDemande(id);
      return { resultat: { ok: false, erreur: `Le workflow GitHub a échoué (${run.conclusion}). Détail : onglet Actions du dépôt, run « Tableau ${id} ».` }, tableau };
    }
    if (Date.now() - fini > 45_000) {
      return { resultat: { ok: false, erreur: "Le run est terminé mais sa réponse n'apparaît pas encore : recharge la page dans une minute." }, tableau };
    }
  }
  return { resultat: { ok: false, delai: true, erreur: "Toujours pas de réponse après 8 minutes : GitHub Actions est peut-être chargé. Regarde l'onglet Actions du dépôt (le clic n'est pas perdu tant que le run n'a pas échoué)." }, tableau: null };
}

/** Envoie une demande et attend sa réponse (raccourci). */
async function executerDemande(actions, options = {}) {
  const id = await declencherDemande(actions);
  return attendreResultat(id, options);
}
