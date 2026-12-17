// =============================================================================
// Onglet « Prospects » — mini-CRM.
// Tous les prospects jamais trouvés par Scout, du plus récent au plus ancien.
// Pour chacun : statut (« Où j'en suis »), notes, e-mail facultatif, relance par e-mail
// (Brevo, si configuré dans Paramètres), suppression manuelle.
// Tout s'enregistre automatiquement dans le dépôt GitHub (data/crm.json) : la modification
// s'affiche tout de suite, puis part par lot au workflow « Tableau de bord — action »
// (voir enregistrer() dans app.js). Les données viennent de data/tableau.json → crm.
// Utilise les outils de app.js ($, el, lien, boutonCopier, dateLisible, etat, enregistrer).
// =============================================================================

const STATUTS_CRM = ["À contacter", "Message envoyé", "Relancé", "A répondu", "Client", "Sans réponse"];
const TOUT = "Tout";
let filtreCrm = TOUT;

/** Classe CSS d'un statut (couleur de la pastille). */
const classeStatut = (s) => ({
  "À contacter": "a-contacter", "Message envoyé": "envoye", "Relancé": "relance",
  "A répondu": "repondu", "Client": "client", "Sans réponse": "sans-reponse",
}[s] || "");

const ficheCrm = (cle) => etat.crm?.prospects?.find((p) => p.cle === cle) || null;

/** Enregistre une modification (statut, notes, email) : affichée tout de suite, envoyée par lot. */
function majFicheCrm(cle, champs) {
  enregistrer({ type: "crm_maj", cle, champs });
  majCompteursCrm();
  return true;
}

function majCompteursCrm() {
  const liste = etat.crm?.prospects || [];
  const aContacter = liste.filter((p) => p.statut === "À contacter").length;
  const pastille = $("badge-onglet-prospects");
  pastille.textContent = aContacter;
  pastille.hidden = !aContacter;
  pastille.title = `${aContacter} prospect(s) à contacter`;
  $("compte-crm").textContent = `${liste.length} prospect(s)`;
  // Pastilles de filtre : chaque statut affiche son nombre exact (leur somme = le total).
  // « Tout » n'affiche son nombre que lorsqu'on n'est pas déjà dedans.
  const zone = $("crm-filtres");
  zone.replaceChildren(...[TOUT, ...STATUTS_CRM].map((s) => {
    const n = s === TOUT ? liste.length : liste.filter((p) => p.statut === s).length;
    const texte = s === TOUT && filtreCrm === TOUT ? TOUT : `${s} (${n})`;
    const b = el("button", { class: `filtre${filtreCrm === s ? " actif" : ""}`, "aria-pressed": String(filtreCrm === s) }, texte);
    b.addEventListener("click", () => { filtreCrm = s; afficherCrm(); });
    return b;
  }));
}

function afficherCrm() {
  if (!etat.crm) {
    $("crm-liste").replaceChildren(el("p", { class: "carte vide" }, "Liste des prospects pas encore disponible : elle sera créée par la prochaine chaîne du matin."));
    return;
  }
  majCompteursCrm();
  const info = $("crm-info-brevo");
  info.hidden = etat.crm.brevo_actif;
  info.replaceChildren("Relance par e-mail désactivée pour l'instant : voir l'onglet ",
    el("button", { class: "lien-bouton", "data-aller": "parametres" }, "Paramètres"), " (adresse d'expéditeur + secret GitHub BREVO_API_KEY).");

  const recherche = $("crm-recherche").value.trim().toLowerCase();
  const liste = etat.crm.prospects.filter((p) =>
    (filtreCrm === TOUT || p.statut === filtreCrm) &&
    (!recherche || [p.nom, p.secteur, p.localisation, p.notes, p.signal_qualification].join(" ").toLowerCase().includes(recherche)));

  const zone = $("crm-liste");
  zone.replaceChildren();
  if (!liste.length) {
    zone.append(el("p", { class: "carte vide" }, etat.crm.prospects.length ? "Aucun prospect ne correspond à ce filtre." : "Aucun prospect pour l'instant : Scout en ajoute chaque matin."));
    return;
  }
  for (const p of liste) zone.append(carteProspect(p));
}

$("crm-recherche").addEventListener("input", () => afficherCrm());

/** La carte d'un prospect, avec tout ce qu'on peut faire dessus. */
function carteProspect(p) {
  const estMaps = p.canal === "google_maps";
  const carte = el("article", { class: `carte fiche statut-${classeStatut(p.statut)}` });

  // --- Statut ---
  const choix = el("select", { "aria-label": `Où j'en suis avec ${p.nom}` }, STATUTS_CRM.map((s) => {
    const o = el("option", { value: s }, s);
    if (s === p.statut) o.selected = true;
    return o;
  }));
  choix.addEventListener("change", () => {
    majFicheCrm(p.cle, { statut: choix.value });
    carte.className = `carte fiche statut-${classeStatut(choix.value)}`;
    historiqueActions.replaceChildren(...lignesActions(p));
    afficherProspects(); // l'onglet Aujourd'hui reflète le même statut
    if (filtreCrm !== TOUT) afficherCrm(); // le prospect sort du filtre affiché
  });

  // --- Notes (enregistrement automatique) ---
  const etatNotes = el("span", { class: "meta enregistre" });
  const notes = el("textarea", { rows: "3", placeholder: "Ex : « Intéressé, me recontacter en janvier » — ce qu'il a répondu, ce que tu as appris…" });
  notes.value = p.notes || "";
  let minuterie;
  const sauverNotes = () => {
    clearTimeout(minuterie);
    if (notes.value === (p.notes || "")) return;
    majFicheCrm(p.cle, { notes: notes.value });
    etatNotes.textContent = "Enregistrement en cours (voir en bas de l'écran)";
  };
  notes.addEventListener("input", () => { etatNotes.textContent = ""; clearTimeout(minuterie); minuterie = setTimeout(sauverNotes, 1200); });
  notes.addEventListener("blur", sauverNotes);

  // --- E-mail du prospect (pour la relance) ---
  const etatEmail = el("span", { class: "meta enregistre" });
  const email = el("input", { type: "email", placeholder: "adresse@exemple.com (à trouver sur son site ou son profil)" });
  email.value = p.email || "";
  email.addEventListener("change", () => {
    const valeur = email.value.trim();
    if (valeur && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(valeur)) {
      etatEmail.textContent = "Adresse invalide : non enregistrée";
      email.value = p.email || "";
      return;
    }
    majFicheCrm(p.cle, { email: valeur });
    etatEmail.textContent = "Enregistrement en cours";
    majBoutonRelance();
  });

  // --- Relance par e-mail (Brevo) ---
  const zoneRelance = el("div", { class: "relance", hidden: true });
  const boutonRelance = el("button", { class: "bouton petit" }, "Envoyer une relance par e-mail");
  const raisonRelance = el("span", { class: "meta" });
  function majBoutonRelance() {
    const brevo = etat.crm.brevo_actif;
    const adresse = (p.email || "").trim();
    boutonRelance.disabled = !brevo || !adresse;
    raisonRelance.textContent = !brevo ? "désactivé : voir l'onglet Paramètres" : !adresse ? "indique d'abord son e-mail" : "";
  }
  majBoutonRelance();
  boutonRelance.addEventListener("click", () => {
    zoneRelance.hidden = !zoneRelance.hidden;
    if (!zoneRelance.hidden) zoneRelance.replaceChildren(...formulaireRelance(p, () => { zoneRelance.hidden = true; }, () => {
      choix.value = p.statut;
      carte.className = `carte fiche statut-${classeStatut(p.statut)}`;
      historiqueActions.replaceChildren(...lignesActions(p));
      afficherProspects();
    }));
  });

  // --- Suppression (uniquement manuelle) ---
  const boutonSupprimer = el("button", { class: "bouton petit danger" }, "Supprimer");
  boutonSupprimer.addEventListener("click", () => {
    if (!confirm(`Supprimer définitivement « ${p.nom} » de ta liste de prospects ?\n\nScout ne le reproposera pas.`)) return;
    // Retiré de l'affichage tout de suite ; la suppression part au dépôt avec le prochain lot.
    // Si GitHub la refusait, la page se recharge et le prospect réapparaît (jamais de perte silencieuse).
    enregistrer({ type: "crm_supprimer", cle: p.cle, nom: p.nom || "" });
    afficherCrm();
    afficherProspects();
  });

  const historiqueActions = el("ul", { class: "actions-passees" }, lignesActions(p));

  ajouter(carte,
    el("div", { class: "prospect-entete" },
      el("div", {},
        el("span", { class: "prospect-nom" }, p.nom || "(sans nom)"), " ",
        el("span", { class: `canal ${estMaps ? "maps" : "linkedin"}` }, estMaps ? "Google Maps" : "LinkedIn")),
      el("span", { class: "meta" }, p.date_decouverte ? `trouvé le ${new Date(`${p.date_decouverte}T12:00:00Z`).toLocaleDateString("fr-FR")}` : "")),
    [p.secteur, p.localisation].some(Boolean) ? el("p", { class: "prospect-secteur" }, [p.secteur, p.localisation].filter(Boolean).join(" · ")) : null,
    p.signal_qualification ? el("p", { class: "prospect-signal" }, el("strong", {}, "Pourquoi lui : "), p.signal_qualification, p.audience ? el("span", { class: "meta" }, ` · ${p.audience}`) : null) : null,
    blocCriteres(p),

    el("div", { class: "ligne-statut" }, el("label", {}, "Où j'en suis :"), choix),

    el("div", { class: "prospect-actions" },
      estMaps ? lien(p.cle, "Ouvrir la fiche Google Maps") : lien(p.cle, "Ouvrir le profil LinkedIn"),
      estMaps && p.site_web ? lien(p.site_web, "Site web") : null),

    el("p", { class: "etiquette" }, "Message préparé par Plume"),
    el("div", { class: "prospect-message" }, p.message || "(pas de message enregistré pour ce prospect)"),
    el("div", { class: "prospect-actions" }, boutonCopier(p.message),
      el("span", { class: "meta" }, estMaps ? "à envoyer toi-même (formulaire du site, e-mail, WhatsApp…)" : "à envoyer toi-même sur LinkedIn")),

    el("label", { class: "etiquette" }, "Ce qu'il a répondu / mes notes ", etatNotes),
    notes,

    el("label", { class: "etiquette" }, "Son e-mail (facultatif, pour la relance) ", etatEmail),
    email,

    el("div", { class: "prospect-actions bas" }, boutonRelance, raisonRelance, el("span", { class: "espace" }), boutonSupprimer),
    zoneRelance,
    historiqueActions,
  );
  return carte;
}

/** Ce qui s'est passé avec ce prospect (changements de statut, e-mails envoyés). */
function lignesActions(p) {
  return (p.actions || []).slice(-5).reverse().map((a) => {
    const quand = new Date(a.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
    return el("li", { class: "meta" }, a.type === "email" ? `${quand} — e-mail de relance envoyé : « ${a.valeur} »` : `${quand} — statut : ${a.valeur}`);
  });
}

/** Formulaire de relance pré-rempli, modifiable avant envoi. */
function formulaireRelance(p, fermer, apresEnvoi) {
  const prenom = (p.nom || "").split(" ")[0];
  const sujet = el("input", { type: "text", maxlength: "200", "aria-label": "Objet de l'e-mail" });
  sujet.value = "Suite à mon message";
  const texte = el("textarea", { rows: "9", "aria-label": "Texte de l'e-mail" });
  // Premier contact : le message de Plume tel quel. Relance : rappel du message, sans sa formule d'appel.
  const sansSalutation = (p.message || "").replace(/^\s*(bonjour|bonsoir|hello|salut)\b[^.,!\n]*[.,!]?\s*/i, "").trim();
  texte.value = p.statut === "À contacter" && p.message
    ? p.message
    : `Bonjour${prenom ? ` ${prenom}` : ""},\n\nJe me permets de revenir vers vous au sujet de mon précédent message${sansSalutation ? ` :\n\n« ${sansSalutation} »` : "."}\n\nBonne journée,`;
  const retour = el("p", { class: "retour", hidden: true });
  const envoyer = el("button", { class: "bouton principal petit" }, "Envoyer l'e-mail");
  const annuler = el("button", { class: "bouton petit" }, "Annuler");
  annuler.addEventListener("click", fermer);
  envoyer.addEventListener("click", async () => {
    if (!confirm(`Envoyer cet e-mail à ${p.email} ?`)) return;
    envoyer.disabled = true;
    retour.className = "retour attente"; retour.textContent = "Envoi en cours… (GitHub Actions : 30 s à 2 min)"; retour.hidden = false;
    let r;
    try {
      const { resultat } = await executerDemande([{ type: "crm_relancer", cle: p.cle, email: p.email, nom: p.nom || "", sujet: sujet.value, texte: texte.value }],
        { surEtape: (e) => { retour.textContent = `Envoi en cours… (workflow GitHub ${e})`; } });
      r = resultat.actions?.[0] || resultat;
    } catch (e) {
      r = { ok: false, erreur: `Rien n'a été envoyé : ${e.message}` };
    }
    envoyer.disabled = false;
    if (r.ok) {
      // Même règle que le serveur : premier contact → « Message envoyé » ; sinon « Relancé ».
      const nouveau = p.statut === "À contacter" ? "Message envoyé" : ["Message envoyé", "Relancé", "Sans réponse"].includes(p.statut) ? "Relancé" : p.statut;
      Object.assign(p, { statut: nouveau, actions: [...(p.actions || []), { date: new Date().toISOString(), type: "email", valeur: sujet.value.trim() }] });
      retour.className = "retour ok"; retour.textContent = `✓ E-mail envoyé à ${p.email}. Statut : ${p.statut}.`;
      majCompteursCrm();
      apresEnvoi();
    } else {
      retour.className = "retour erreur"; retour.textContent = r.erreur || "Erreur inconnue.";
    }
  });
  return [
    el("label", { class: "etiquette" }, "Objet"), sujet,
    el("label", { class: "etiquette" }, `Texte (envoyé à ${p.email})`), texte,
    el("div", { class: "actions" }, annuler, envoyer),
    retour,
  ];
}
