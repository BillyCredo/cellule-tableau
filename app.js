// =============================================================================
// La Cellule Structure — tableau de bord (JavaScript pur, sans framework).
// Hébergé sur GitHub Pages (site statique). Les données sont lues dans le dépôt GitHub PRIVÉ
// avec le jeton de Crédo, et chaque clic à enregistrer déclenche un workflow GitHub Actions
// (voir github.js). Le texte produit par les agents est toujours inséré avec textContent
// (jamais innerHTML) pour qu'aucun contenu trouvé sur le web ne puisse injecter de code.
// =============================================================================

const $ = (id) => document.getElementById(id);

// Données partagées par tous les onglets (data/tableau.json, chargé après la connexion).
let etat = { jour: null, bilan: null, journal: null, config: {}, crm: null, notifications: null, historique: [], comen_manuels: [], parametres: {} };

// --- Petits utilitaires ------------------------------------------------------

/** Crée un élément : el("p", { class: "x" }, "texte", autreElement) */
function el(balise, attributs = {}, ...enfants) {
  const n = document.createElement(balise);
  for (const [k, v] of Object.entries(attributs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const e of enfants.flat()) if (e !== null && e !== undefined && e !== false) n.append(e);
  return n;
}

/** Ajoute des enfants à un élément en ignorant les vides (append() écrirait « null »). */
function ajouter(parent, ...enfants) {
  for (const e of enfants.flat()) if (e !== null && e !== undefined && e !== false) parent.append(e);
  return parent;
}

/** Lien sûr : seulement http(s), ouvert dans un nouvel onglet. */
function lien(url, texte) {
  if (!/^https?:\/\//i.test(url || "")) return document.createTextNode(texte || "");
  return el("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, texte || url);
}

/** Date du jour au Bénin (UTC+1). */
const dateBenin = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10);
const estDimanche = () => new Date(Date.now() + 3600e3).getUTCDay() === 0;

function dateLisible(iso) {
  if (!iso) return "—";
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

// --- Connexion (jeton GitHub) ----------------------------------------------------

$("form-connexion").addEventListener("submit", async (e) => {
  e.preventDefault();
  const jeton = $("jeton").value.trim();
  const erreur = $("erreur-connexion");
  erreur.hidden = true;
  if (!/^(github_pat_|ghp_)\w{20,}$/.test(jeton)) {
    erreur.textContent = "Ce n'est pas un jeton GitHub (il commence par « github_pat_ »).";
    erreur.hidden = false;
    return;
  }
  enregistrerJeton(jeton);
  $("jeton").value = "";
  const bouton = e.submitter || $("form-connexion").querySelector("button");
  bouton.disabled = true;
  const probleme = await verifierJeton().catch(() => "GitHub injoignable : vérifie la connexion internet.");
  bouton.disabled = false;
  if (probleme) {
    oublierJeton();
    erreur.textContent = `Connexion refusée : ${probleme}`;
    erreur.hidden = false;
    return;
  }
  await charger();
});

$("bouton-deconnexion").addEventListener("click", () => {
  if (!confirm("Se déconnecter ? Le jeton sera effacé de cet appareil : il faudra le coller à nouveau.")) return;
  oublierJeton();
  location.reload();
});

/** Lit data/tableau.json (ou, à défaut, data/jour.json) et affiche tout. */
async function charger() {
  const erreur = $("erreur-connexion");
  erreur.hidden = true;
  let t;
  try {
    t = await lireFichierJson("data/tableau.json");
    if (!t) {
      // Première fois : tableau.json pas encore créé par la chaîne. On montre au moins le jour.
      const jour = await lireFichierJson("data/jour.json");
      t = { jour, bilan: await lireFichierJson("data/bilan.json"), absent: true };
    }
  } catch (e) {
    if (e.statut === 401) oublierJeton();
    $("ecran-tableau").hidden = true;
    $("ecran-connexion").hidden = false;
    erreur.textContent = `Données inaccessibles : ${e.message}`;
    erreur.hidden = false;
    return;
  }
  appliquerTableau(t);
  $("ecran-connexion").hidden = true;
  $("ecran-tableau").hidden = false;
  afficherTout();
  majBoutonNotifications().catch(() => {});
  // Onglet demandé dans l'adresse (#historique…) : on l'affiche maintenant qu'on est connecté.
  ouvrirOnglet(location.hash.slice(1), { memoriser: false });
}

/** Remplace les données affichées par un nouveau tableau.json, demandes en cours réappliquées. */
function appliquerTableau(t) {
  etat = {
    jour: t.jour || null,
    bilan: t.bilan || null,
    journal: t.journal || { posts: [], contactes: {} },
    config: t.config || {},
    crm: t.crm ? { ...t.crm, brevo_actif: Boolean(t.config?.brevo_actif) } : null,
    notifications: t.notifications || null,
    historique: t.historique || [],
    comen_manuels: t.comen_manuels || [],
    a_verifier: t.a_verifier || (t.jour?.a_verifier || []).map((p) => ({ ...p, cle: p.url_profil || p.url_linkedin || "", decision: null })),
    parametres: t.parametres || {},
    genere_le: t.genere_le || null,
    absent: Boolean(t.absent),
  };
  // Les clics pas encore enregistrés par GitHub restent visibles (pas de retour en arrière).
  for (const d of nettoyerDemandes(t)) for (const a of d.actions) appliquerLocalement(a);
  for (const a of lotEnCours) appliquerLocalement(a);
}

const estConnecte = () => Boolean(jetonGitHub()) && !$("ecran-tableau").hidden;

/** Bouton « Copier » : copie le texte et confirme pendant 1,5 s. */
function boutonCopier(texte, libelle = "Copier le message") {
  const b = el("button", { class: "bouton petit", disabled: !texte }, libelle);
  b.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(texte);
      b.textContent = "✓ Copié";
    } catch {
      b.textContent = "Copie impossible";
    }
    setTimeout(() => (b.textContent = libelle), 1500);
  });
  return b;
}

// --- Enregistrement des clics ------------------------------------------------------
// Les petites modifications (statut, notes, e-mail, suppression, « Posté »…) sont appliquées
// TOUT DE SUITE à l'écran, puis regroupées et envoyées ensemble à GitHub après 2,5 s sans
// nouveau clic (un seul run GitHub Actions pour plusieurs clics). L'indicateur en bas de l'écran
// dit où en est l'enregistrement.

let lotEnCours = [];      // actions pas encore envoyées
let minuterieLot = null;
let envoisEnCours = 0;

/** Applique une action à l'affichage, sans attendre GitHub. */
function appliquerLocalement(a) {
  const f = etat.crm?.prospects?.find((p) => p.cle === a.cle);
  if (a.type === "crm_maj" && f) {
    if (a.champs.statut !== undefined && a.champs.statut !== f.statut) {
      f.actions = [...(f.actions || []), { date: new Date().toISOString(), type: "statut", valeur: a.champs.statut }];
    }
    Object.assign(f, a.champs);
  } else if (a.type === "crm_supprimer" && etat.crm) {
    etat.crm.prospects = etat.crm.prospects.filter((p) => p.cle !== a.cle);
    const v = etat.a_verifier?.find((x) => x.cle === a.cle);
    if (v) v.decision = "ecarte";
  } else if (a.type === "a_verifier_retenir") {
    const v = etat.a_verifier?.find((x) => x.cle === a.cle);
    if (v) {
      v.decision = "retenu";
      // Il apparaît tout de suite dans l'onglet Prospects (la vraie fiche arrive avec GitHub).
      if (etat.crm && !etat.crm.prospects.some((p) => p.cle === a.cle)) {
        const abonnes = a.abonnes || null;
        etat.crm.prospects.unshift({
          ...v, statut: "À contacter", notes: "", email: "", actions: [], message: "",
          date_decouverte: etat.jour?.date || "",
          criteres: { ...v.criteres, abonnes },
          audience: abonnes ? `~${Number(abonnes).toLocaleString("fr-FR")} abonnés (vu par toi)` : "abonnés vérifiés par toi",
        });
      }
    }
  } else if (a.type === "comen_retirer") {
    etat.comen_manuels = etat.comen_manuels.filter((c) => c.id !== a.id);
  } else if (a.type === "abonnement_retirer" && etat.notifications?.appareils) {
    etat.notifications.appareils = etat.notifications.appareils.filter((x) => !a.endpoint.endsWith(x.fin));
  } else if (a.type === "abonnement_ajouter" && etat.notifications) {
    const fin = a.abonnement.endpoint.slice(-16);
    etat.notifications.appareils = [
      ...(etat.notifications.appareils || []).filter((x) => x.appareil_id !== a.appareil_id && x.fin !== fin),
      { fin, nom: a.nom, appareil_id: a.appareil_id, depuis: new Date().toISOString() },
    ];
  } else if (a.type === "parametres") {
    if (a.brevo) etat.parametres.brevo = { ...a.brevo };
    if (a.cloudinary !== undefined) etat.parametres.cloudinary = a.cloudinary?.cloud && a.cloudinary?.preset ? a.cloudinary : null;
    etat.config.brevo_actif = Boolean(etat.config.brevo_cle && etat.parametres.brevo?.expediteur);
    if (etat.crm) etat.crm.brevo_actif = etat.config.brevo_actif;
  }
}

/** Enregistre une petite modification (affichée tout de suite, envoyée par lot). */
function enregistrer(action) {
  appliquerLocalement(action);
  lotEnCours.push(action);
  clearTimeout(minuterieLot);
  minuterieLot = setTimeout(envoyerLot, 2500);
  majIndicateur();
}

async function envoyerLot({ keepalive = false } = {}) {
  clearTimeout(minuterieLot);
  if (!lotEnCours.length) return;
  const actions = lotEnCours;
  lotEnCours = [];
  envoisEnCours++;
  majIndicateur();
  try {
    const id = await declencherDemande(actions, { keepalive });
    if (keepalive) return; // page en train de se fermer : le run fera le travail seul
    const { resultat } = await attendreResultat(id, { surEtape: (e) => majIndicateur(e) });
    const ratees = (resultat.actions || []).filter((r) => !r.ok);
    if (!resultat.ok && (ratees.length || resultat.erreur)) {
      majIndicateur(null, `Non enregistré : ${ratees.map((r) => r.erreur).join(" ; ") || resultat.erreur}`);
      if (!resultat.delai) setTimeout(() => charger(), 1500); // on réaffiche l'état réel
    } else {
      majIndicateur(null, "", true);
    }
  } catch (e) {
    // Envoi impossible (réseau, jeton) : rien n'est perdu à l'écran, mais rien n'est enregistré.
    majIndicateur(null, `Non enregistré : ${e.message}`);
  } finally {
    envoisEnCours--;
    majIndicateur();
  }
}

// Page fermée ou mise en arrière-plan avec des clics pas encore envoyés : on les envoie tout de suite.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && lotEnCours.length) envoyerLot({ keepalive: true });
});

let dernierMessageIndicateur = "";
/** Petit bandeau en bas : « Enregistrement… » / « ✓ Enregistré » / erreur. */
function majIndicateur(etape = null, message = undefined, succes = false) {
  const zone = $("indicateur");
  if (message !== undefined) dernierMessageIndicateur = message;
  if (lotEnCours.length || envoisEnCours) {
    zone.className = "indicateur attente";
    zone.textContent = `⏳ Enregistrement sur GitHub${etape ? ` (${etape})` : ""}… ${lotEnCours.length ? `${lotEnCours.length} modification(s) en préparation` : ""}`.trim();
    zone.hidden = false;
  } else if (dernierMessageIndicateur) {
    zone.className = "indicateur erreur";
    zone.textContent = `⚠ ${dernierMessageIndicateur}`;
    zone.hidden = false;
  } else if (succes) {
    zone.className = "indicateur ok";
    zone.textContent = "✓ Enregistré";
    zone.hidden = false;
    setTimeout(() => { if (!lotEnCours.length && !envoisEnCours && !dernierMessageIndicateur) zone.hidden = true; }, 2500);
  } else if (!succes && zone.className !== "indicateur ok") {
    zone.hidden = true;
  }
}
$("indicateur").addEventListener("click", () => { dernierMessageIndicateur = ""; $("indicateur").hidden = true; });

// --- Onglets -------------------------------------------------------------------
// Les onglets ne font qu'afficher/masquer des sections : aucune page n'est rechargée.
// L'onglet ouvert est noté dans l'adresse (#prospects…) pour que « retour » fonctionne.

const ONGLETS = ["aujourdhui", "prospects", "historique", "parametres"];

function ouvrirOnglet(nom, { memoriser = true } = {}) {
  if (!ONGLETS.includes(nom)) nom = "aujourdhui";
  for (const o of ONGLETS) $(`onglet-${o}`).hidden = o !== nom;
  for (const b of document.querySelectorAll(".onglet")) b.setAttribute("aria-selected", String(b.dataset.onglet === nom));
  if (memoriser && location.hash !== `#${nom}`) history.pushState(null, "", `#${nom}`);
  if (nom === "historique") chargerHistorique();
  if (nom === "parametres") chargerParametres();
  window.scrollTo({ top: 0 });
}

document.querySelectorAll(".onglet").forEach((b) => b.addEventListener("click", () => ouvrirOnglet(b.dataset.onglet)));
document.addEventListener("click", (e) => {
  const lienOnglet = e.target.closest("[data-aller]");
  if (lienOnglet) ouvrirOnglet(lienOnglet.dataset.aller);
});
window.addEventListener("popstate", () => ouvrirOnglet(location.hash.slice(1), { memoriser: false }));

// --- Affichage ---------------------------------------------------------------

function afficherTout() {
  const jour = etat.jour || {};
  $("titre-date").textContent = jour.date ? dateLisible(jour.date) : "Aucune exécution pour l'instant";
  $("genere-le").textContent = jour.genere_le ? new Date(jour.genere_le).toLocaleString("fr-FR") : "—";
  // jour.modele : { agent: modèle } (ou ancien format : simple texte)
  const modeles = jour.modele && typeof jour.modele === "object"
    ? Object.entries(jour.modele).map(([agent, m]) => `${agent} : ${m}`).join(" · ")
    : jour.modele;
  $("modele").textContent = jour.simulation ? "SIMULATION" : modeles || "—";
  afficherEtat();
  afficherPost();
  afficherProspects();
  afficherAVerifier();
  afficherComen();
  afficherComenManuels();
  afficherVeille();
  afficherBilan();
  afficherCrm();
  historiqueCharge = false;
  // Le dimanche, le bilan est annoncé sur « Aujourd'hui » et se lit dans « Historique ».
  $("annonce-bilan").hidden = !(estDimanche() && etat.bilan?.resume);
}

/** Bandeau d'état : erreurs (rouge), avertissements (orange), retard, configuration. */
function afficherEtat() {
  const zone = $("etat");
  zone.replaceChildren();
  const jour = etat.jour || {};
  const lignes = [];

  for (const e of jour.etat || []) {
    if (e.statut === "ok" || e.statut === "ignore") continue;
    const titre = e.code === "quota" ? "Quota dépassé" : e.agent;
    lignes.push(el("div", { class: `etat-ligne ${e.statut}` },
      el("strong", {}, titre), " — ", e.message,
      e.details ? el("small", {}, e.details) : null));
  }
  if (jour.date && jour.date !== dateBenin()) {
    lignes.push(el("div", { class: "etat-ligne avertissement" },
      el("strong", {}, "Données anciennes"), ` — dernière exécution le ${dateLisible(jour.date)}. Vérifie l'onglet Actions de GitHub.`));
  }
  if (jour.simulation) {
    lignes.push(el("div", { class: "etat-ligne avertissement" }, el("strong", {}, "Simulation"), " — ces données sont factices."));
  }
  if (etat.absent) {
    lignes.push(el("div", { class: "etat-ligne avertissement" }, el("strong", {}, "Tableau incomplet"),
      " — data/tableau.json n'existe pas encore (il est créé par la chaîne du matin). GitHub → Actions → « Cellule Structure — chaîne quotidienne » → Run workflow, ou attends demain matin."));
  } else if (!etat.config?.buffer_configure) {
    lignes.push(el("div", { class: "etat-ligne avertissement" }, el("strong", {}, "Buffer"), " — le secret GitHub BUFFER_API_KEY n'est pas configuré : « Valider » ne fonctionnera pas."));
  }
  if (!lignes.length && jour.date) {
    const ok = (jour.etat || []).filter((e) => e.statut === "ok").map((e) => e.agent);
    lignes.push(el("div", { class: "etat-ligne ok" }, el("strong", {}, "Tout est en ordre"), ` — ${ok.join(" → ")}`));
  }
  zone.append(...lignes);
}

// --- Post du jour --------------------------------------------------------------

const cleBrouillon = () => `cellule-brouillon-${etat.jour?.date}`;

function postValideDuJour() {
  return (etat.journal?.posts || []).find((p) => p.date_jour === etat.jour?.date);
}

function afficherPost() {
  const jour = etat.jour || {};
  const zone = $("texte-post");
  const brouillon = stockageLocal.lire(cleBrouillon());
  zone.value = brouillon ?? jour.post?.texte ?? "";
  const ligne = jour.ligne_editoriale;
  zone.placeholder = jour.post
    ? ""
    : ligne && !ligne.publier
      ? `Pas de post le ${ligne.jour_semaine} : la grille éditoriale publie le lundi (Diagnostic), le mardi (Preuve / Histoire), le jeudi (Angle contre-intuitif) et le samedi (Cadre / Système).`
      : "Pas de post aujourd'hui (voir l'état ci-dessus).";
  majCompteur();

  // Type du jour (grille éditoriale) + angle d'Écho
  const typeJour = ligne?.type ? `${ligne.jour_semaine.charAt(0).toUpperCase()}${ligne.jour_semaine.slice(1)} · ${ligne.libelle}` : "";
  $("sujet").textContent = [typeJour, jour.sujet ? `Angle : ${jour.sujet.angle}` : ""].filter(Boolean).join(" — ");

  const badge = $("badge-post");
  const valide = postValideDuJour();
  if (valide) {
    badge.className = "badge ok";
    badge.textContent = `Programmé — ${new Date(valide.programme_pour).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}`;
  } else if (jour.post && !jour.post.relu_par_lame) {
    badge.className = "badge alerte";
    badge.textContent = "Non relu par Lame";
  } else if (jour.post) {
    badge.className = "badge";
    badge.textContent = brouillon ? "Modifié par toi" : `Relu par Lame${jour.lame?.note_post != null ? ` · ${jour.lame.note_post}/10` : ""}`;
  } else {
    badge.textContent = "";
  }

  $("bouton-valider").disabled = !zone.value.trim();
  $("bouton-modifier").disabled = !jour.post;

  // Remarques de Lame
  const lame = $("lame");
  lame.replaceChildren();
  const alertes = jour.lame?.alertes_exactitude || [];
  if (alertes.length) {
    lame.append(el("details", {}, el("summary", {}, `Alertes de Lame (${alertes.length})`), el("ul", {}, alertes.map((a) => el("li", {}, a)))));
  }

  afficherImagePost();

  // Envoi de média vers Cloudinary si configuré (onglet Paramètres)
  $("zone-cloudinary").hidden = !etat.parametres?.cloudinary;
}

// --- Image d'accroche (agent Trait) ---------------------------------------------
// Rangée dans le dépôt PRIVÉ (data/images/trait/) : affichée ici grâce au jeton. Au clic
// « Valider », le workflow la copie dans le dépôt public pour que Buffer puisse la télécharger.

let urlApercuImage = null;

async function afficherImagePost() {
  const img = etat.jour?.image;
  const figure = $("image-post");
  const alerte = $("alerte-image");
  figure.hidden = !img?.chemin;
  if (!img?.chemin) return;
  const joindre = $("joindre-image");
  if (img.format !== "png") {
    // Conversion PNG ratée pendant le run : LinkedIn n'accepte pas le SVG.
    joindre.checked = false;
    joindre.disabled = true;
    alerte.textContent = "Image restée en SVG (conversion PNG ratée, voir l'état) : elle ne sera pas jointe au post.";
    alerte.hidden = false;
  } else {
    joindre.disabled = false;
    alerte.hidden = true;
  }
  figure.classList.toggle("desactivee", !joindre.checked);
  const blob = await lireFichierBinaire(img.chemin).catch(() => null);
  if (!blob) {
    alerte.textContent = `Image introuvable dans le dépôt (${img.chemin}).`;
    alerte.hidden = false;
    return;
  }
  if (urlApercuImage) URL.revokeObjectURL(urlApercuImage);
  urlApercuImage = URL.createObjectURL(blob);
  $("apercu-image").src = urlApercuImage;
  $("lien-image").href = urlApercuImage;
  $("telecharger-image").href = urlApercuImage;
  $("telecharger-image").download = `cellule-${etat.jour.date}.${img.format}`;
}

$("joindre-image").addEventListener("change", () => $("image-post").classList.toggle("desactivee", !$("joindre-image").checked));

function majCompteur() {
  const n = $("texte-post").value.length;
  $("compteur").textContent = n;
  $("compteur").parentElement.classList.toggle("trop", n > 3000);
}

$("texte-post").addEventListener("input", () => {
  stockageLocal.ecrire(cleBrouillon(), $("texte-post").value);
  majCompteur();
  $("bouton-valider").disabled = !$("texte-post").value.trim();
});

$("bouton-modifier").addEventListener("click", () => {
  const zone = $("texte-post");
  const enEdition = zone.readOnly;
  zone.readOnly = !enEdition;
  zone.classList.toggle("edition", enEdition);
  $("bouton-modifier").textContent = enEdition ? "Terminer" : "Modifier";
  if (enEdition) zone.focus();
  else afficherPost();
});

$("bouton-valider").addEventListener("click", () => valider(false));

/**
 * « Valider » : déclenche le workflow GitHub qui envoie le post à Buffer (programmé à 12h30,
 * heure du Bénin). Rien n'est publié sans ce clic. Compter 30 s à 2 min (démarrage du run).
 */
async function valider(forcer) {
  const texte = $("texte-post").value.trim();
  // Média : celui saisi à la main (vidéo ou autre image) passe avant l'image de Trait.
  // LinkedIn n'accepte qu'un type de média par post.
  const urlManuelle = $("url-media").value.trim();
  const imageTrait = $("joindre-image").checked && etat.jour?.image?.format === "png";
  const typeMedia = urlManuelle ? document.querySelector('input[name="type-media"]:checked').value : "image";
  const quoi = urlManuelle ? `${typeMedia === "video" ? "la vidéo" : "l'image"} : ${urlManuelle}` : imageTrait ? "l'image d'accroche du jour" : "";

  if (!forcer && !confirm(`Envoyer ce post à Buffer pour publication à 12h30 (heure du Bénin) ?${quoi ? `\n\nAvec ${quoi}.` : "\n\nSans image."}`)) return;

  const bouton = $("bouton-valider");
  bouton.disabled = true;
  montrerRetour("attente", "Envoi à Buffer… (GitHub Actions démarre : 30 s à 2 min)");

  let reponse;
  try {
    reponse = await executerDemande([{
      type: "valider",
      texte,
      date_jour: etat.jour?.date || dateBenin(),
      joindre_image: !urlManuelle && imageTrait,
      media_url: urlManuelle || undefined,
      media_type: urlManuelle ? typeMedia : undefined,
      forcer,
    }], { surEtape: (e) => montrerRetour("attente", `Envoi à Buffer… (workflow GitHub ${e})`) });
  } catch (e) {
    bouton.disabled = false;
    return montrerRetour("erreur", `Rien n'a été envoyé : ${e.message}`);
  }
  bouton.disabled = false;
  const r = reponse.resultat.actions?.[0] || reponse.resultat;

  if (r.ok && r.post) {
    const quand = new Date(r.post.programme_pour).toLocaleString("fr-FR", { dateStyle: "full", timeStyle: "short" });
    montrerRetour("ok", `✓ Post programmé dans Buffer pour le ${quand}.`);
    stockageLocal.retirer(cleBrouillon());
    etat.journal = etat.journal || { posts: [], contactes: {} };
    if (!etat.journal.posts.some((p) => p.buffer_post_id === r.post.buffer_post_id)) etat.journal.posts.push(r.post);
    afficherPost();
    return;
  }
  if (r.deja_valide) {
    if (confirm("Un post a déjà été envoyé à Buffer aujourd'hui. En envoyer un second quand même ?")) return valider(true);
    montrerRetour("ok", "Le post du jour était déjà programmé. Rien n'a été renvoyé.");
    return;
  }
  montrerRetour(reponse.resultat.delai ? "attente" : "erreur", r.erreur || "Erreur inconnue.");
}

function montrerRetour(type, message) {
  const p = $("retour-validation");
  p.className = `retour ${type}`;
  p.textContent = message;
  p.hidden = false;
}

// Envoi direct vers Cloudinary (preset « unsigned ») → URL publique pour Buffer.
$("fichier-media").addEventListener("change", async (e) => {
  const fichier = e.target.files[0];
  const conf = etat.parametres?.cloudinary;
  if (!fichier || !conf) return;
  const info = $("etat-upload");
  info.textContent = `Envoi de « ${fichier.name} » vers Cloudinary…`;
  const donnees = new FormData();
  donnees.append("file", fichier);
  donnees.append("upload_preset", conf.preset);
  try {
    const r = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(conf.cloud)}/auto/upload`, { method: "POST", body: donnees });
    const corps = await r.json();
    if (!r.ok) throw new Error(corps.error?.message || `HTTP ${r.status}`);
    $("url-media").value = corps.secure_url;
    document.querySelector(`input[name="type-media"][value="${corps.resource_type === "image" ? "image" : "video"}"]`).checked = true;
    info.textContent = "✓ Fichier en ligne. L'URL est prête.";
  } catch (err) {
    info.textContent = `✗ Échec de l'envoi Cloudinary : ${err.message}`;
  }
});

// --- Prospects -----------------------------------------------------------------

/** Identifiant d'un prospect (anciens fichiers : url_linkedin seul). */
const cleProspect = (p) => p.url_profil || p.url_linkedin || "";

/**
 * Les 4 critères stricts observés par Scout (prospects trouvés depuis le 2026-12-05) :
 * abonnés, date du dernier post, appel à l'action manuel cité, offre. Rien pour les anciens prospects.
 */
function blocCriteres(p) {
  const c = p.criteres;
  if (!c) return null;
  const dernier = c.dernier_post
    ? `${new Date(`${c.dernier_post}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })} (il y a ${Math.max(0, Math.floor((Date.now() - new Date(`${c.dernier_post}T12:00:00Z`)) / 86400e3))} j)`
    : "—";
  return el("ul", { class: "criteres" },
    el("li", {}, el("strong", {}, "Actif : "), `dernier post le ${dernier}`),
    el("li", {}, el("strong", {}, "Communauté : "), c.abonnes ? `~${Number(c.abonnes).toLocaleString("fr-FR")} abonnés` : "—"),
    el("li", {}, el("strong", {}, "Conversion manuelle : "), c.conversion ? `« ${c.conversion} »` : "—"),
    el("li", {}, el("strong", {}, "Offre : "), c.offre || "—"));
}

function afficherProspects() {
  const zone = $("prospects");
  zone.replaceChildren();
  // Un prospect supprimé dans l'onglet Prospects disparaît aussi d'ici.
  const prospects = (etat.jour?.prospects || []).filter((p) => !etat.crm || ficheCrm(cleProspect(p)));
  const contactes = etat.journal?.contactes || {};
  // Statut du mini-CRM s'il est chargé, sinon l'ancienne coche « Contacté ».
  const statutDe = (cle) => ficheCrm(cle)?.statut || (contactes[cle] ? "Message envoyé" : "À contacter");
  const nbContactes = prospects.filter((p) => statutDe(cleProspect(p)) !== "À contacter").length;
  $("badge-prospects").textContent = prospects.length ? `${nbContactes} / ${prospects.length} contactés` : "";

  if (!prospects.length) {
    zone.append(el("p", { class: "vide" }, "Aucun prospect aujourd'hui (voir l'état ci-dessus)."));
    return;
  }

  for (const p of prospects) {
    const cle = cleProspect(p);
    const statut = statutDe(cle);
    const estContacte = statut !== "À contacter";
    const estMaps = p.canal === "google_maps";
    const caseContacte = el("input", { type: "checkbox", checked: estContacte });
    caseContacte.addEventListener("change", () => marquerContacte(cle, caseContacte.checked));

    zone.append(el("article", { class: `prospect${estContacte ? " contacte" : ""}` },
      el("div", { class: "prospect-entete" },
        el("span", { class: "prospect-nom" }, p.nom),
        el("span", { class: `canal ${estMaps ? "maps" : "linkedin"}` }, estMaps ? "Google Maps" : "LinkedIn"),
        el("span", { class: "prospect-secteur" }, [p.secteur, p.localisation].filter(Boolean).join(" · "))),
      el("p", { class: "prospect-signal" }, el("strong", {}, "Signal : "), p.signal_qualification || "—",
        p.audience ? el("span", { class: "meta" }, ` · ${p.audience}`) : null,
        p.score != null ? el("span", { class: "meta" }, ` · note ${p.score}/10`) : null),
      blocCriteres(p),
      p.url_format_valide === false ? el("p", { class: "douteux" }, "⚠ URL LinkedIn au format douteux : vérifie le profil avant d'écrire.") : null,
      el("div", { class: "prospect-message" }, p.message || "(message absent)"),
      el("div", { class: "prospect-actions" },
        boutonCopier(p.message),
        estMaps ? lien(cle, "Ouvrir la fiche Google Maps") : lien(cle, "Ouvrir le profil LinkedIn"),
        estMaps && p.site_web ? lien(p.site_web, "Site web") : null,
        estMaps && !p.site_web ? el("span", { class: "meta" }, "pas de site web") : null,
        !estMaps && p.source && p.source !== cle ? lien(p.source, "Source") : null,
        estContacte && statut !== "Message envoyé" ? el("span", { class: `statut ${classeStatut(statut)}` }, statut) : null,
        el("label", {}, caseContacte, "Contacté"))));
  }
}

/**
 * Candidats « à vérifier » : tout est rempli sauf le nombre d'abonnés, que Scout n'a pas pu lire
 * (même sur le profil). Crédo ouvre le profil puis décide : « Retenir » (→ CRM) ou « Écarter ».
 */
function afficherAVerifier() {
  const liste = etat.a_verifier || [];
  const zone = $("a-verifier");
  zone.replaceChildren();
  $("zone-a-verifier").hidden = !liste.length;
  const restants = liste.filter((p) => !p.decision).length;
  $("badge-a-verifier").textContent = liste.length ? `${restants} à décider` : "";

  for (const p of liste) {
    const post = p.post_source || {};
    const actions = el("div", { class: "prospect-actions" },
      lien(p.cle, "Ouvrir le profil LinkedIn"),
      post.url ? lien(post.url, "Voir le post") : null);
    if (p.decision) {
      actions.append(el("span", { class: `statut ${p.decision === "retenu" ? "ok" : "ecarte"}` },
        p.decision === "retenu" ? "✓ Retenu (onglet Prospects)" : "Écarté"));
    } else {
      const retenir = el("button", { class: "bouton petit principal" }, "Retenir");
      retenir.addEventListener("click", () => {
        const saisie = prompt(`Nombre d'abonnés vu sur le profil de ${p.nom} (facultatif) :`, "");
        if (saisie === null) return; // annulé
        const nombre = parseInt(saisie.replace(/[^\d]/g, ""), 10);
        if (nombre && nombre < 800 && !confirm(`${nombre} abonnés : c'est sous le seuil de 800. Le retenir quand même ?`)) return;
        enregistrer({ type: "a_verifier_retenir", cle: p.cle, abonnes: nombre || null });
        afficherAVerifier();
        afficherCrm();
      });
      const ecarter = el("button", { class: "bouton petit" }, "Écarter");
      ecarter.addEventListener("click", () => {
        enregistrer({ type: "crm_supprimer", cle: p.cle, nom: p.nom });
        afficherAVerifier();
      });
      actions.append(retenir, ecarter);
    }
    zone.append(el("article", { class: `prospect a-verifier-fiche${p.decision ? " contacte" : ""}` },
      el("div", { class: "prospect-entete" },
        el("span", { class: "prospect-nom" }, p.nom),
        el("span", { class: "canal linkedin" }, "LinkedIn"),
        el("span", { class: "prospect-secteur" }, p.secteur || "")),
      blocCriteres({ criteres: { ...p.criteres, abonnes: null } }),
      el("p", { class: "meta" }, `Abonnés : non visibles — ${p.recherche_abonnes || "recherche complémentaire sans résultat"}.`),
      post.texte ? el("details", {}, el("summary", {}, "Extrait du post"), el("p", { class: "extrait" }, post.texte.slice(0, 600))) : null,
      actions));
  }
}

/** Coche « Contacté » : met le statut du prospect à « Message envoyé » (ou le remet à « À contacter »). */
function marquerContacte(cle, valeur) {
  majFicheCrm(cle, { statut: valeur ? "Message envoyé" : "À contacter" });
  afficherProspects();
  afficherCrm();
}

// --- Veille --------------------------------------------------------------------

function afficherVeille() {
  const zone = $("veille");
  zone.replaceChildren();
  const infos = etat.jour?.veille || [];
  if (!infos.length) {
    zone.append(el("p", { class: "vide" }, "Pas de veille aujourd'hui."));
    return;
  }
  for (const i of infos) {
    zone.append(el("div", { class: "info" },
      el("h3", {}, i.titre),
      el("p", { class: "meta" }, [i.zone, i.theme, i.date_publication].filter(Boolean).join(" · "), " · ", lien(i.source_url, i.source_nom || "source")),
      el("p", {}, i.fait),
      el("div", { class: "action" }, el("strong", {}, "Ce que tu peux en faire : "), i.ce_que_credo_peut_en_faire)));
  }
}

// --- Notifications push (application installée sur le téléphone) -------------
// Clé publique VAPID (publique par nature). La clé privée correspondante est le secret
// GitHub VAPID_PRIVATE_KEY, utilisé par scripts/notifier.mjs. Si tu régénères les clés,
// remplace aussi cette valeur.
const CLE_PUBLIQUE_VAPID = "BKh-jJZLNt6kLS3ag_VGclCYy3sCoRaa1vrBzwlEp-PwQcketyoQOfjJUC7rwC_FSCE_J1YxWjz9id7zmFP8MKY";

const pushPossible = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const estInstallee = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const estIos = () => /iPhone|iPad|iPod/i.test(navigator.userAgent);

function base64UrlVersOctets(b64) {
  const brut = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(brut, (c) => c.charCodeAt(0));
}

/**
 * Identifiant stable de CET appareil (ce navigateur), gardé dans localStorage. Le serveur s'en
 * sert pour REMPLACER l'ancien abonnement de l'appareil au lieu d'en empiler plusieurs.
 */
function idAppareil() {
  let id = stockageLocal.lire("cellule-appareil-id");
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    stockageLocal.ecrire("cellule-appareil-id", id);
  }
  return id;
}

/** Nom lisible de l'appareil (« Android · Chrome · application installée »). */
function nomAppareil() {
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad|iPod/i.test(ua) ? "iPhone/iPad" : /Windows/i.test(ua) ? "Windows" : /Mac OS/i.test(ua) ? "Mac" : /Linux/i.test(ua) ? "Linux" : "Appareil";
  const nav = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "navigateur";
  return `${os} · ${nav}${estInstallee() ? " · application installée" : ""}`;
}

/** Action « enregistrer l'abonnement de cet appareil » (remplace ses anciens abonnements). */
const actionAbonnement = (a) => ({ type: "abonnement_ajouter", abonnement: a.toJSON(), appareil: navigator.userAgent, appareil_id: idAppareil(), nom: nomAppareil() });

/**
 * Abonnement NEUF : supprime d'abord l'abonnement existant de ce navigateur (dans le dépôt et
 * dans le navigateur), puis en crée un nouveau. Corrige un abonnement périmé que le service push
 * accepte encore (HTTP 201) mais qui n'arrive plus sur l'appareil.
 */
async function abonnementNeuf(reg) {
  const actions = [];
  const ancien = await reg.pushManager.getSubscription();
  if (ancien) {
    actions.push({ type: "abonnement_retirer", endpoint: ancien.endpoint });
    await ancien.unsubscribe().catch(() => {});
  }
  const a = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlVersOctets(CLE_PUBLIQUE_VAPID) });
  actions.push(actionAbonnement(a));
  infoNotifications("Enregistrement de cet appareil sur GitHub… (30 s à 1 min)");
  actions.forEach(appliquerLocalement);
  const { resultat } = await executerDemande(actions, { surEtape: (e) => infoNotifications(`Enregistrement de cet appareil sur GitHub… (${e})`) });
  if (!resultat.ok) throw new Error(`cet appareil n'a pas été enregistré (${(resultat.actions || []).map((r) => r.erreur).filter(Boolean).join(" ; ") || resultat.erreur})`);
  return a;
}

function infoNotifications(texte) {
  const p = $("info-notifications");
  p.textContent = texte || "";
  p.hidden = !texte;
}

/**
 * Ligne « Notifications » du bandeau d'état : cet appareil est-il enregistré dans le dépôt,
 * et que s'est-il passé lors du dernier envoi par la chaîne quotidienne ?
 */
function afficherDiagnosticNotifications(abonnementLocal) {
  const ancienne = document.getElementById("etat-notifications");
  if (ancienne) ancienne.remove();
  const n = etat.notifications;
  if (!n) return;
  const appareils = n.appareils || [];
  const estCetAppareil = (a) => (a.appareil_id && a.appareil_id === idAppareil()) || (abonnementLocal && abonnementLocal.endpoint.endsWith(a.fin));
  const cetAppareil = abonnementLocal && appareils.some((a) => abonnementLocal.endpoint.endsWith(a.fin));
  const r = n.dernier_envoi;
  const morceaux = [`${appareils.length} abonnement(s) enregistré(s)`];
  if (abonnementLocal) morceaux.push(cetAppareil ? "cet appareil : enregistré ✓" : "cet appareil : NON enregistré (touche « Réinitialiser les notifications »)");
  let classe = "ok";
  if (r) {
    const quand = new Date(r.date).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
    morceaux.push(`dernier envoi (${quand}) : ${r.envoyes}/${r.appareils} accepté(s) par le service push`);
    if (r.erreurs?.length) { morceaux.push(r.erreurs.join(" | ")); classe = r.envoyes ? "avertissement" : "erreur"; }
  } else {
    morceaux.push("aucun envoi enregistré pour l'instant");
  }
  if (abonnementLocal && !cetAppareil) classe = "erreur";

  // Liste des abonnements : appareil, date de création, résultat du dernier envoi.
  const date = (iso) => (iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "date inconnue");
  const liste = el("ul", { class: "liste-abonnements" }, ...appareils.map((a) => {
    const envoi = r?.details?.find((d) => d.fin === a.fin);
    return el("li", {},
      `${a.nom || "appareil sans nom (ancien abonnement)"} — créé le ${date(a.depuis)}`,
      envoi ? ` — dernier envoi : ${envoi.resultat}` : "",
      estCetAppareil(a) ? el("strong", {}, "  ← cet appareil") : "");
  }));
  $("etat").append(el("div", { class: `etat-ligne ${classe}`, id: "etat-notifications" },
    el("strong", {}, "Notifications"), " — ", morceaux.join(" · "), appareils.length ? liste : ""));
}

/** Affiche le bouton selon l'état (appelé après la connexion). */
async function majBoutonNotifications() {
  const bouton = $("bouton-notifications");
  if (!pushPossible()) {
    bouton.hidden = true;
    // Sur iPhone, les notifications n'existent que dans l'application installée.
    if (estIos() && !estInstallee()) infoNotifications("Pour recevoir les notifications sur iPhone : bouton Partager → « Sur l'écran d'accueil », puis ouvre la Cellule depuis l'icône.");
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  const abonnement = await reg.pushManager.getSubscription();
  afficherDiagnosticNotifications(abonnement);
  bouton.hidden = false;
  const actif = Boolean(abonnement && Notification.permission === "granted");
  $("bouton-reinit-notifications").hidden = !actif;
  if (actif) {
    bouton.textContent = "Notifications activées ✓";
    bouton.dataset.actif = "1";
    // Abonnement perdu côté dépôt (ou nom d'appareil changé) : on le réenregistre en arrière-plan.
    const connu = (etat.notifications?.appareils || []).some((x) => abonnement.endpoint.endsWith(x.fin));
    if (!connu && etat.notifications) enregistrer(actionAbonnement(abonnement));
  } else {
    bouton.textContent = "Activer les notifications";
    delete bouton.dataset.actif;
  }
  if (Notification.permission === "denied") infoNotifications("Notifications bloquées pour ce site : autorise-les dans les réglages du navigateur, puis recharge la page.");
}

$("bouton-notifications").addEventListener("click", async () => {
  const bouton = $("bouton-notifications");
  const reg = await navigator.serviceWorker.ready;
  bouton.disabled = true;
  try {
    if (bouton.dataset.actif) {
      // Désactivation
      if (!confirm("Ne plus recevoir les notifications sur cet appareil ?")) return;
      const a = await reg.pushManager.getSubscription();
      if (a) {
        enregistrer({ type: "abonnement_retirer", endpoint: a.endpoint });
        await a.unsubscribe();
      }
      infoNotifications("Notifications désactivées sur cet appareil.");
    } else {
      if ((await Notification.requestPermission()) !== "granted") {
        infoNotifications("Notifications refusées : autorise-les dans les réglages du navigateur pour ce site.");
        return;
      }
      await abonnementNeuf(reg); // toujours un abonnement neuf, jamais l'ancien renvoyé tel quel
      infoNotifications("✓ Notifications activées et appareil enregistré. Pour tester tout de suite : GitHub → Actions → « Test des notifications » → Run workflow.");
    }
  } catch (e) {
    infoNotifications(`Impossible de modifier les notifications : ${e.message}`);
  } finally {
    bouton.disabled = false;
    majBoutonNotifications();
  }
});

// Réinitialiser : supprime l'abonnement de cet appareil et en crée un neuf (même sans
// désactiver d'abord). À utiliser quand le service push « accepte » mais que rien n'arrive.
$("bouton-reinit-notifications").addEventListener("click", async () => {
  const bouton = $("bouton-reinit-notifications");
  bouton.disabled = true;
  try {
    if ((await Notification.requestPermission()) !== "granted") {
      infoNotifications("Notifications refusées : autorise-les dans les réglages du navigateur pour ce site.");
      return;
    }
    await abonnementNeuf(await navigator.serviceWorker.ready);
    infoNotifications("✓ Abonnement neuf créé, l'ancien est supprimé. Pour tester : GitHub → Actions → « Test des notifications » → Run workflow.");
  } catch (e) {
    infoNotifications(`Réinitialisation impossible : ${e.message}`);
  } finally {
    bouton.disabled = false;
    majBoutonNotifications();
  }
});

// --- Démarrage -----------------------------------------------------------------
// Après le chargement de tous les scripts (crm.js, historique.js, parametres.js).
document.addEventListener("DOMContentLoaded", () => {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  ouvrirOnglet(location.hash.slice(1), { memoriser: false });
  if (jetonGitHub()) charger();
});
