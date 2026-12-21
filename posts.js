// =============================================================================
// Posts en attente de validation — onglet « Aujourd'hui ».
//
// Depuis le 2026-12-21, les posts LinkedIn sont préparés EN AVANCE : le samedi, la chaîne écrit
// d'un coup ceux de la semaine suivante (lundi Diagnostic, mardi Preuve / Histoire, jeudi Angle
// contre-intuitif, samedi Cadre / Système), rangés dans data/file-posts.json et repris dans tableau.json → posts_attente.
//
// Une carte par post : date de publication prévue, type, texte modifiable, image de Trait,
// « Valider ». « Valider » programme le post dans Buffer pour SA date (12h30, heure du Bénin),
// même si les quatre sont validés le même jour. Un post non validé reste affiché, même date
// dépassée (signal rouge « à valider rapidement ») : il partira alors au prochain créneau 12h30.
// Un post validé reste visible (« Programmé ») jusqu'à sa date, puis disparaît de la liste.
// Texte des agents inséré avec textContent uniquement (jamais innerHTML).
// =============================================================================

const urlsApercus = new Map(); // date → URL d'objet de l'image (libérée à chaque réaffichage)

const cleBrouillonPost = (date) => `cellule-brouillon-${date}`;
const postValide = (date) => (etat.journal?.posts || []).find((p) => p.date_jour === date);

/** Créneau prévu : 12h30 Bénin (11:30 UTC) le jour prévu, sinon le prochain 12h30 (même règle que scripts/lib/buffer.mjs). */
function creneauPrevu(date) {
  const prevu = new Date(`${date}T11:30:00Z`);
  if (prevu.getTime() - Date.now() >= 10 * 60 * 1000) return { quand: prevu, en_retard: false };
  const m = new Date();
  const cible = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate(), 11, 30));
  if (cible.getTime() - m.getTime() < 10 * 60 * 1000) cible.setUTCDate(cible.getUTCDate() + 1);
  return { quand: cible, en_retard: true };
}

const dateHeure = (d) => new Date(d).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Porto-Novo" });
const majuscule = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

function afficherPostsAttente() {
  const zone = $("posts-attente");
  for (const u of urlsApercus.values()) URL.revokeObjectURL(u);
  urlsApercus.clear();
  zone.replaceChildren();

  const aujourdhui = dateBenin();
  // Validés et déjà passés : sortis de la liste (ils sont dans l'onglet Historique).
  const posts = (etat.posts_attente || [])
    .filter((p) => !(postValide(p.date_publication) && p.date_publication < aujourdhui))
    .sort((a, b) => a.date_publication.localeCompare(b.date_publication));

  const aValider = posts.filter((p) => !postValide(p.date_publication));
  const enRetard = aValider.filter((p) => p.date_publication < aujourdhui);
  const badge = $("badge-posts");
  badge.className = `badge${enRetard.length ? " alerte" : aValider.length ? "" : " ok"}`;
  badge.textContent = enRetard.length
    ? `${enRetard.length} en retard · ${aValider.length} à valider`
    : aValider.length ? `${aValider.length} à valider` : posts.length ? "Tout est programmé" : "";

  if (!posts.length) {
    zone.append(el("p", { class: "vide" }, "Aucun post en attente. Les posts de la semaine prochaine (lundi, mardi, jeudi, samedi) seront écrits samedi matin."));
    return;
  }
  zone.append(...posts.map((p) => cartePost(p, aujourdhui)));
}

function cartePost(p, aujourdhui) {
  const date = p.date_publication;
  const valide = postValide(date);
  const enRetard = !valide && date < aujourdhui;
  const brouillon = stockageLocal.lire(cleBrouillonPost(date));
  const jourTexte = `${majuscule(dateLisible(date).replace(/ \d{4}$/, ""))}`;

  // --- Texte ---
  const zone = el("textarea", { rows: 16, readonly: true, spellcheck: "true" });
  zone.value = brouillon ?? p.post?.texte ?? "";
  const compteur = el("span", {}, String(zone.value.length));
  const ligneCompteur = el("p", { class: "compteur" }, compteur, " / 3000 caractères");

  // --- Badge ---
  const badge = el("span", { class: "badge" });
  const majBadge = () => {
    const modifie = stockageLocal.lire(cleBrouillonPost(date)) !== null;
    if (valide) {
      badge.className = "badge ok";
      badge.textContent = `Programmé — ${new Date(valide.programme_pour).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}`;
    } else if (enRetard) {
      badge.className = "badge erreur";
      badge.textContent = "Date dépassée";
    } else if (p.post && !p.post.relu_par_lame) {
      badge.className = "badge alerte";
      badge.textContent = "Non relu par Lame";
    } else {
      badge.className = "badge";
      badge.textContent = modifie ? "Modifié par toi" : `Relu par Lame${p.lame?.note_post != null ? ` · ${p.lame.note_post}/10` : ""}`;
    }
  };
  majBadge();

  // --- Image de Trait ---
  const img = p.image;
  const joindre = el("input", { type: "checkbox", checked: true });
  const apercu = el("img", { alt: `Image d'accroche du post du ${jourTexte} (agent Trait)` });
  const lienImage = el("a", { target: "_blank", rel: "noopener" }, apercu);
  const telecharger = el("a", { download: `cellule-${date}.${img?.format || "png"}` }, "Télécharger");
  const alerteImage = el("p", { class: "aide", hidden: true });
  const figure = img?.chemin
    ? el("figure", { class: "image-post" }, lienImage,
      el("figcaption", {}, el("label", {}, joindre, " Joindre au post"), telecharger), alerteImage)
    : null;
  if (figure) {
    if (img.format !== "png") {
      joindre.checked = false;
      joindre.disabled = true;
      alerteImage.textContent = "Image restée en SVG (conversion PNG ratée) : elle ne sera pas jointe au post.";
      alerteImage.hidden = false;
    }
    joindre.addEventListener("change", () => figure.classList.toggle("desactivee", !joindre.checked));
    figure.classList.toggle("desactivee", !joindre.checked);
    lireFichierBinaire(img.chemin).then((blob) => {
      if (!blob) throw new Error();
      const url = URL.createObjectURL(blob);
      urlsApercus.set(date, url);
      apercu.src = url;
      lienImage.href = url;
      telecharger.href = url;
    }).catch(() => {
      alerteImage.textContent = `Image introuvable dans le dépôt (${img.chemin}).`;
      alerteImage.hidden = false;
    });
  }

  // --- Média de remplacement (vidéo ou autre image) ---
  const nomRadio = `type-media-${date}`;
  const urlMedia = el("input", { type: "url", placeholder: "https://res.cloudinary.com/…/video.mp4" });
  const radioVideo = el("input", { type: "radio", name: nomRadio, value: "video", checked: true });
  const radioImage = el("input", { type: "radio", name: nomRadio, value: "image" });
  const etatUpload = el("p", { class: "aide" });
  const fichier = el("input", { type: "file", accept: "video/*,image/*" });
  fichier.addEventListener("change", () => envoyerCloudinary(fichier.files[0], urlMedia, radioImage, radioVideo, etatUpload));
  const media = el("details", { class: "media" },
    el("summary", {}, "Remplacer l'image par une vidéo ou une autre image"),
    el("p", { class: "aide" }, "Buffer n'accepte pas l'envoi direct de fichier : le média doit d'abord être sur une URL publique directe (par exemple Cloudinary, à configurer dans l'onglet Paramètres)."),
    etat.parametres?.cloudinary ? el("div", {}, el("label", {}, "Envoyer un fichier vers Cloudinary"), fichier, etatUpload) : null,
    el("label", {}, "URL publique du média"), urlMedia,
    el("div", { class: "choix-type" }, el("label", {}, radioVideo, " Vidéo"), el("label", {}, radioImage, " Image")));

  // --- Boutons ---
  const retour = el("p", { class: "retour", hidden: true });
  const montrer = (type, message) => { retour.className = `retour ${type}`; retour.textContent = message; retour.hidden = false; };
  const boutonModifier = el("button", { class: "bouton", disabled: !p.post || Boolean(valide) }, "Modifier");
  const boutonValider = el("button", { class: "bouton principal", disabled: !zone.value.trim() || Boolean(valide) }, valide ? "Programmé ✓" : "Valider");

  zone.addEventListener("input", () => {
    stockageLocal.ecrire(cleBrouillonPost(date), zone.value);
    compteur.textContent = String(zone.value.length);
    ligneCompteur.classList.toggle("trop", zone.value.length > 3000);
    boutonValider.disabled = !zone.value.trim();
    majBadge();
  });
  boutonModifier.addEventListener("click", () => {
    const enEdition = zone.readOnly;
    zone.readOnly = !enEdition;
    zone.classList.toggle("edition", enEdition);
    boutonModifier.textContent = enEdition ? "Terminer" : "Modifier";
    if (enEdition) zone.focus();
  });
  boutonValider.addEventListener("click", () => validerPost(p, {
    zone, urlMedia, joindre, radioImage, bouton: boutonValider, montrer,
  }, false));

  // --- Remarques de Lame ---
  const alertes = p.lame?.alertes_exactitude || [];
  const remarques = alertes.length
    ? el("details", { class: "lame" }, el("summary", {}, `Alertes de Lame (${alertes.length})`), el("ul", {}, alertes.map((a) => el("li", {}, a))))
    : null;
  const problemes = (p.etat || []).filter((e) => e.statut === "erreur" || e.statut === "avertissement");

  ligneCompteur.classList.toggle("trop", zone.value.length > 3000);
  return el("article", { class: `post-attente${enRetard ? " en-retard" : ""}${valide ? " programme" : ""}` },
    el("div", { class: "carte-entete" },
      el("h3", {}, `${jourTexte}${p.libelle ? ` · ${p.libelle}` : ""}`),
      badge),
    enRetard ? el("div", { class: "etat-ligne erreur" }, el("strong", {}, "Date de publication dépassée"),
      ` — prévu le ${dateLisible(date)}, pas encore validé : à valider rapidement. Il partira au prochain créneau 12h30.`) : null,
    el("p", { class: "sujet" }, [
      valide ? null : `Publication prévue : ${dateHeure(creneauPrevu(date).quand)}`,
      p.sujet?.angle ? `Angle : ${p.sujet.angle}` : null,
      p.simulation ? "SIMULATION (données factices)" : null,
    ].filter(Boolean).join(" — ")),
    el("div", { class: "post-corps" }, zone, figure),
    ligneCompteur,
    valide ? null : media,
    el("div", { class: "actions" }, boutonModifier, boutonValider),
    retour,
    problemes.length ? el("details", {}, el("summary", {}, `Incidents pendant la préparation (${problemes.length})`),
      el("ul", {}, problemes.map((e) => el("li", {}, `${e.agent} : ${e.message}`)))) : null,
    remarques);
}

/** « Valider » : envoie CE post à Buffer, programmé pour SA date (workflow GitHub, 30 s à 2 min). */
async function validerPost(p, ui, forcer) {
  const date = p.date_publication;
  const texte = ui.zone.value.trim();
  const urlManuelle = ui.urlMedia.value.trim();
  const imageTrait = ui.joindre.checked && p.image?.format === "png";
  const typeMedia = urlManuelle ? (ui.radioImage.checked ? "image" : "video") : "image";
  const quoi = urlManuelle ? `${typeMedia === "video" ? "la vidéo" : "l'image"} : ${urlManuelle}` : imageTrait ? "son image d'accroche" : "";
  const { quand, en_retard } = creneauPrevu(date);
  // Deux posts le même jour ? (ex. post en retard validé un jour où un autre est déjà programmé)
  const memeJour = (etat.journal?.posts || []).some((x) => x.date_jour !== date && x.programme_pour && new Date(x.programme_pour).toISOString().slice(0, 10) === quand.toISOString().slice(0, 10));

  const message = [
    `Programmer ce post dans Buffer pour le ${dateHeure(quand)} (heure du Bénin) ?`,
    en_retard ? `\nATTENTION : sa date prévue (${dateLisible(date)}) est dépassée : il part au prochain créneau.` : "",
    memeJour ? "\nUn autre post est déjà programmé ce jour-là." : "",
    quoi ? `\nAvec ${quoi}.` : "\nSans image.",
  ].join("");
  if (!forcer && !confirm(message)) return;

  ui.bouton.disabled = true;
  ui.montrer("attente", "Envoi à Buffer… (GitHub Actions démarre : 30 s à 2 min)");
  let reponse;
  try {
    reponse = await executerDemande([{
      type: "valider",
      texte,
      date_jour: date, // date de publication PRÉVUE : Buffer programme ce jour-là à 12h30
      joindre_image: !urlManuelle && imageTrait,
      media_url: urlManuelle || undefined,
      media_type: urlManuelle ? typeMedia : undefined,
      forcer,
    }], { surEtape: (e) => ui.montrer("attente", `Envoi à Buffer… (workflow GitHub ${e})`) });
  } catch (e) {
    ui.bouton.disabled = false;
    return ui.montrer("erreur", `Rien n'a été envoyé : ${e.message}`);
  }
  ui.bouton.disabled = false;
  const r = reponse.resultat.actions?.[0] || reponse.resultat;

  if (r.ok && r.post) {
    stockageLocal.retirer(cleBrouillonPost(date));
    etat.journal = etat.journal || { posts: [], contactes: {} };
    if (!etat.journal.posts.some((x) => x.buffer_post_id === r.post.buffer_post_id)) etat.journal.posts.push(r.post);
    afficherPostsAttente();
    return;
  }
  if (r.deja_valide) {
    if (confirm("Ce post a déjà été envoyé à Buffer. En envoyer un second quand même ?")) return validerPost(p, ui, true);
    ui.montrer("ok", "Ce post était déjà programmé. Rien n'a été renvoyé.");
    return;
  }
  ui.montrer(reponse.resultat.delai ? "attente" : "erreur", r.erreur || "Erreur inconnue.");
}

/** Envoi direct vers Cloudinary (preset « unsigned ») → URL publique pour Buffer. */
async function envoyerCloudinary(fichier, champUrl, radioImage, radioVideo, info) {
  const conf = etat.parametres?.cloudinary;
  if (!fichier || !conf) return;
  info.textContent = `Envoi de « ${fichier.name} » vers Cloudinary…`;
  const donnees = new FormData();
  donnees.append("file", fichier);
  donnees.append("upload_preset", conf.preset);
  try {
    const r = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(conf.cloud)}/auto/upload`, { method: "POST", body: donnees });
    const corps = await r.json();
    if (!r.ok) throw new Error(corps.error?.message || `HTTP ${r.status}`);
    champUrl.value = corps.secure_url;
    (corps.resource_type === "image" ? radioImage : radioVideo).checked = true;
    info.textContent = "✓ Fichier en ligne. L'URL est prête.";
  } catch (err) {
    info.textContent = `✗ Échec de l'envoi Cloudinary : ${err.message}`;
  }
}
