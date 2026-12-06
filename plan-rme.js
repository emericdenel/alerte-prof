// Affiche le plan de la RME de ce soir (quoi réviser, d'après le cahier de texte).
// Utilisation : node plan-rme.js            (affiche seulement)
//               node plan-rme.js --envoyer  (l'envoie aussi sur Telegram)
// Utile pour tester, ou pour l'envoyer avec le Planificateur de tâches sans faire tourner surveiller.js.
const path = require("path");
const { chargerEnv, envoyerTelegram, formatJour, lireJSON } = require("./lib");
const { seConnecter } = require("./connexion");
const { emploiDuTemps } = require("./ecoledirecte");
const rme = require("./rme");

async function main() {
  chargerEnv();
  const envoyer = process.argv.includes("--envoyer");
  const ED = await seConnecter();
  const maintenant = new Date();
  const aujourdHui = formatJour(maintenant);
  const cours = await emploiDuTemps(ED, aujourdHui, aujourdHui).catch(() => []);
  const heureSeance = Number(process.env.RME_HEURE_SEANCE || 20);
  // heure 0 : on ignore l'heure d'envoi, on veut le plan tout de suite.
  const etat = {};
  await rme.verifierPlanRME(ED, etat, {
    maintenant: new Date(`${aujourdHui}T${String(heureSeance).padStart(2, "0")}:00:00`),
    cours, heure: 0, heureSeance, examens: lireJSON(path.join(__dirname, "examens.json"), []),
    envoyer: async (texte) => {
      console.log(texte);
      if (envoyer) {
        await envoyerTelegram(texte);
        console.log("\n(Envoyé sur Telegram.)");
      }
    },
    enregistrer: async () => {},
  });
}

main().catch((err) => {
  console.error("Erreur :", err && (err.code ? "erreur " + err.code + " : " : "") + (err.message || err));
  process.exit(1);
});
