// =============================================================================
// Section « Commentaires LinkedIn du jour » (agent Comen) de l'onglet Aujourd'hui.
// - Les 5 commentaires préparés le matin (data/jour.json → comen).
// - Le geste de secours : coller un post → le workflow « Tableau de bord — action » fait écrire
//   le commentaire par Gemini (30 s à 2 min), rangé dans data/comen-manuels.json.
// Rien n'est publié automatiquement : Crédo copie, ouvre le post et colle lui-même.
// Utilise les outils de app.js ($, el, lien, boutonCopier, ajouter, etat, enregistrer).
// =============================================================================

const clePoste = (url) => `cellule-comen-poste-${url}`;

/** Carte d'un commentaire (préparé le matin ou demandé à la main). */
function carteCommentaire(c, { surSuppression } = {}) {
  const fait = Boolean(stockageLocal.lire(clePoste(c.url || c.id)));
  const caseFait = el("input", { type: "checkbox", checked: fait });
  const carte = el("article", { class: `commentaire${fait ? " poste" : ""}` });
  caseFait.addEventListener("change", () => {
    if (caseFait.checked) stockageLocal.ecrire(clePoste(c.url || c.id), new Date().toISOString());
    else stockageLocal.retirer(clePoste(c.url || c.id));
    carte.classList.toggle("poste", caseFait.checked);
    majBadgeComen();
  });

  const origine = { prospect: ["prospect-du-jour", "Prospect du jour"], secteur: ["", "Compte du secteur"], manuel: ["manuel", "Ajouté par toi"] }[c.origine || "manuel"];
  const quand = c.date_post ? `post du ${new Date(`${c.date_post}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}` : "";
  const abonnes = c.abonnes ? `~${Number(c.abonnes).toLocaleString("fr-FR")} abonnés` : "";

  let boutonSupprimer = null;
  if (surSuppression) {
    boutonSupprimer = el("button", { class: "bouton petit danger" }, "Retirer");
    boutonSupprimer.addEventListener("click", surSuppression);
  }

  return ajouter(carte,
    el("div", { class: "prospect-entete" },
      el("div", {}, el("span", { class: "prospect-nom" }, c.auteur || "Auteur non lu"), " ",
        el("span", { class: `canal ${origine[0]}` }, origine[1])),
      el("span", { class: "meta" }, [quand, abonnes].filter(Boolean).join(" · "))),
    c.point_precis ? el("p", { class: "commentaire-point" }, "Rebondit sur : « ", c.point_precis, " »") : null,
    el("div", { class: "commentaire-texte" }, c.commentaire),
    el("div", { class: "prospect-actions" },
      boutonCopier(c.commentaire, "Copier le commentaire"),
      c.url ? lien(c.url, "Ouvrir le post") : el("span", { class: "meta" }, "(pas de lien)"),
      boutonSupprimer,
      el("label", {}, caseFait, "Posté")));
}

function majBadgeComen() {
  const liste = etat.jour?.comen || [];
  const faits = liste.filter((c) => stockageLocal.lire(clePoste(c.url))).length;
  $("badge-comen").textContent = liste.length ? `${faits} / ${liste.length} postés` : "";
}

function afficherComen() {
  const zone = $("comen");
  zone.replaceChildren();
  const liste = etat.jour?.comen || [];
  majBadgeComen();
  if (!liste.length) {
    zone.append(el("p", { class: "vide" }, "Pas de commentaire préparé aujourd'hui : utilise « Commenter un autre post » ci-dessous."));
    $("zone-comen-manuel").open = true;
    return;
  }
  for (const c of liste) zone.append(carteCommentaire(c));
  // Moins de 5 commentaires : le geste de secours est mis en avant.
  $("zone-comen-manuel").open = liste.length < 5;
}

// --- Geste de secours : commentaires demandés à la main --------------------------

function afficherComenManuels() {
  const zone = $("comen-manuels");
  zone.replaceChildren(...(etat.comen_manuels || []).map((c) => carteCommentaire({ ...c, origine: "manuel" }, {
    surSuppression: () => {
      enregistrer({ type: "comen_retirer", id: c.id });
      afficherComenManuels();
    },
  })));
}

function montrerRetourComen(type, message) {
  const p = $("comen-retour");
  p.className = `retour ${type}`;
  p.textContent = message;
  p.hidden = !message;
}

$("form-comen").addEventListener("submit", async (e) => {
  e.preventDefault();
  const lienPost = $("comen-lien").value.trim();
  const texte = $("comen-texte").value.trim();
  if (!lienPost && !texte) return montrerRetourComen("erreur", "Colle au moins le texte du post (et si possible son lien).");
  const bouton = e.submitter || $("form-comen").querySelector("button");
  bouton.disabled = true;
  montrerRetourComen("attente", "Comen écrit le commentaire… (GitHub Actions + Gemini : 30 s à 2 min)");
  let r;
  try {
    const { resultat } = await executerDemande([{ type: "comen_manuel", lien: lienPost, texte }],
      { surEtape: (etape) => montrerRetourComen("attente", `Comen écrit le commentaire… (workflow GitHub ${etape})`) });
    r = resultat.actions?.[0] || resultat;
  } catch (err) {
    r = { ok: false, erreur: `Rien n'a été envoyé : ${err.message}` };
  }
  bouton.disabled = false;
  if (!r.ok || !r.commentaire) return montrerRetourComen("erreur", r.erreur || "Pas de commentaire reçu.");
  montrerRetourComen("ok", "✓ Commentaire prêt ci-dessous.");
  $("comen-lien").value = "";
  $("comen-texte").value = "";
  etat.comen_manuels = [r.commentaire, ...(etat.comen_manuels || []).filter((c) => c.id !== r.commentaire.id)];
  afficherComenManuels();
});
