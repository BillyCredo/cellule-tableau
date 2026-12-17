// =============================================================================
// Où le tableau de bord trouve ses données : le dépôt GitHub PRIVÉ de La Cellule.
// Ce fichier est public (comme tout le code du tableau de bord) : il ne contient aucun secret.
// Sans le jeton GitHub de Crédo, ce dépôt privé est invisible (GitHub répond « introuvable »).
// =============================================================================

window.CELLULE = Object.freeze({
  depot: "BillyCredo/cellule-structure", // dépôt privé : données, agents, workflows
  branche: "main",
  api: "https://api.github.com",
  workflow: "tableau-action.yml", // exécute les clics (Valider, statuts, notifications…)
});
