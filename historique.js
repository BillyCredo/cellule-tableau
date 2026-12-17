// =============================================================================
// Onglet « Historique » : le point hebdomadaire de Bilan + les jours précédents
// (post préparé, post réellement programmé dans Buffer).
// Utilise les outils de app.js ($, el, lien, dateLisible, boutonCopier, etat).
// =============================================================================

let historiqueCharge = false;

function afficherBilan() {
  const b = etat.bilan;
  const zone = $("bilan");
  zone.replaceChildren();
  if (!b || !(b.resume || b.erreur)) {
    zone.append(el("p", { class: "vide" }, "Pas encore de bilan : l'agent Bilan fait le point chaque dimanche matin."));
    return;
  }
  if (b.erreur) {
    zone.append(el("div", { class: "etat-ligne erreur" }, el("strong", {}, "Bilan"), " — ", b.erreur.message));
    return;
  }
  const libelles = {
    prospects_proposes: "prospects proposés", prospects_contactes: "contactés",
    posts_prepares: "posts préparés", posts_valides: "posts validés", jours_avec_erreur: "jours avec erreur",
  };
  ajouter(zone,
    el("p", { class: "meta" }, `Semaine ${b.semaine || ""} · fait le ${dateLisible(b.date)}${b.journal_disponible === false ? " · journal du tableau de bord indisponible" : ""}`),
    el("div", { class: "chiffres" }, Object.entries(b.chiffres || {}).map(([k, v]) =>
      el("div", { class: "chiffre" }, el("b", {}, v ?? "?"), el("span", {}, libelles[k] || k)))),
    el("p", {}, b.resume),
    (b.ce_qui_a_fonctionne || []).length ? el("div", {}, el("strong", {}, "Ce qui a fonctionné"), el("ul", {}, b.ce_qui_a_fonctionne.map((x) => el("li", {}, x)))) : null,
    (b.a_ameliorer || []).length ? el("div", {}, el("strong", {}, "À améliorer"), el("ul", {}, b.a_ameliorer.map((x) => el("li", {}, x)))) : null,
    b.priorite_semaine_prochaine ? el("div", { class: "info" }, el("div", { class: "action" }, el("strong", {}, "Priorité de la semaine : "), b.priorite_semaine_prochaine)) : null,
  );
}

// Les jours viennent de data/tableau.json → historique (4 derniers mois, du plus récent au plus ancien).
function chargerHistorique(forcer = false) {
  if (!estConnecte() || (historiqueCharge && !forcer)) return;
  const zone = $("historique-jours");
  zone.replaceChildren();
  historiqueCharge = true;
  const jours = etat.historique || [];
  if (!jours.length) {
    zone.append(el("p", { class: "vide" }, "Aucun jour archivé pour l'instant."));
    return;
  }
  for (const j of jours) {
    const valide = j.valide?.[0];
    const texteProgramme = valide?.texte || null;
    const badge = valide
      ? el("span", { class: "badge ok" }, `Programmé — ${new Date(valide.programme_pour).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}`)
      : j.post ? el("span", { class: "badge" }, "Non validé") : el("span", { class: "badge alerte" }, "Pas de post");
    zone.append(el("details", { class: "jour" },
      el("summary", {},
        el("span", { class: "jour-date" }, dateLisible(j.date)),
        badge,
        el("span", { class: "meta" }, ` ${j.nb_prospects} prospect(s)${j.erreurs.length ? ` · ${j.erreurs.length} erreur(s)` : ""}`)),
      j.sujet || j.type_post ? el("p", { class: "sujet" }, [j.type_post, j.sujet ? `Angle : ${j.sujet}` : ""].filter(Boolean).join(" — ")) : null,
      texteProgramme && texteProgramme !== j.post
        ? el("div", {}, el("p", { class: "meta" }, "Texte programmé dans Buffer (modifié avant validation) :"), el("div", { class: "prospect-message" }, texteProgramme))
        : null,
      j.post ? el("div", {}, texteProgramme && texteProgramme !== j.post ? el("p", { class: "meta" }, "Version préparée par Plume et Lame :") : null, el("div", { class: "prospect-message" }, j.post)) : el("p", { class: "vide" }, "Aucun post ce jour-là."),
      j.post ? el("div", { class: "prospect-actions" }, boutonCopier(texteProgramme || j.post, "Copier le post")) : null,
      j.erreurs.length ? el("ul", { class: "meta" }, j.erreurs.map((e) => el("li", {}, e))) : null));
  }
}
