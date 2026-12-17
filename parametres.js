// =============================================================================
// Onglet « Paramètres ».
//  - Brevo (relances par e-mail, e-mail du matin) : adresse d'expéditeur, nom, adresse de l'e-mail
//    du matin → data/parametres.json. La CLÉ Brevo est un secret GitHub (BREVO_API_KEY) : elle
//    n'est jamais saisie ici (un site GitHub Pages ne peut pas garder de secret).
//  - Cloudinary (envoi de vidéo depuis le tableau de bord) : nom du « cloud » et preset non signé.
//  - Ce navigateur : jeton GitHub (masqué), déconnexion.
// Utilise les outils de app.js ($, el, etat, enregistrer).
// =============================================================================

function chargerParametres() {
  if (!estConnecte()) return;
  const b = etat.parametres?.brevo || {};
  $("brevo-expediteur").value = b.expediteur || "";
  $("brevo-nom").value = b.nom || "";
  $("brevo-alerte").value = b.alerte || "";
  $("brevo-cle-actuelle").textContent = etat.config?.brevo_cle
    ? "✓ Le secret GitHub BREVO_API_KEY est configuré."
    : "✗ Le secret GitHub BREVO_API_KEY n'est pas encore configuré (voir ci-dessous).";
  const badge = $("badge-brevo");
  badge.className = `badge ${etat.config?.brevo_actif ? "ok" : "alerte"}`;
  badge.textContent = etat.config?.brevo_actif ? "Relances activées" : "Relances désactivées";

  const c = etat.parametres?.cloudinary || {};
  $("cloudinary-cloud").value = c.cloud || "";
  $("cloudinary-preset").value = c.preset || "";

  const j = jetonGitHub();
  $("jeton-actuel").textContent = j ? `${j.slice(0, 15)}••••••••${j.slice(-4)}` : "aucun";
  $("etat-secrets").replaceChildren(...[
    ["BUFFER_API_KEY", etat.config?.buffer_configure, "« Valider » (envoi à Buffer)"],
    ["PAGES_TOKEN", etat.config?.pages_token, "publication du tableau de bord et de l'image du post"],
    ["BREVO_API_KEY", etat.config?.brevo_cle, "e-mails (facultatif)"],
  ].map(([nom, ok, role]) => el("li", {}, `${ok ? "✓" : "✗"} ${nom} — ${role}`)));
}

function retourParametres(id, type, texte) {
  const p = $(id);
  p.className = `retour ${type}`;
  p.textContent = texte;
  p.hidden = false;
}

const EMAIL_VALIDE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

$("form-brevo").addEventListener("submit", (e) => {
  e.preventDefault();
  const brevo = { expediteur: $("brevo-expediteur").value.trim(), nom: $("brevo-nom").value.trim(), alerte: $("brevo-alerte").value.trim() };
  if (brevo.expediteur && !EMAIL_VALIDE.test(brevo.expediteur)) return retourParametres("brevo-retour", "erreur", "Adresse d'expéditeur invalide.");
  if (brevo.alerte && !EMAIL_VALIDE.test(brevo.alerte)) return retourParametres("brevo-retour", "erreur", "Adresse de l'e-mail du matin invalide.");
  enregistrer({ type: "parametres", brevo });
  chargerParametres();
  afficherCrm();
  retourParametres("brevo-retour", "ok", "Enregistrement en cours (indicateur en bas de l'écran).");
});

$("form-cloudinary").addEventListener("submit", (e) => {
  e.preventDefault();
  const cloudinary = { cloud: $("cloudinary-cloud").value.trim(), preset: $("cloudinary-preset").value.trim() };
  enregistrer({ type: "parametres", cloudinary });
  afficherPost();
  retourParametres("cloudinary-retour", "ok", cloudinary.cloud && cloudinary.preset ? "Enregistrement en cours. L'envoi de fichier apparaîtra sous le post du jour." : "Cloudinary désactivé.");
});
