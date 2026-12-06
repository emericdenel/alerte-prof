// Teste le plan de la RME avec un faux École Directe.
// Lancer : node test-rme.js
process.env.TZ = "Europe/Paris";
const assert = require("assert");
const rme = require("./rme");
const dv = require("./devoirs");

const b64 = (texte) => btoa(String.fromCharCode(...new TextEncoder().encode(texte)));

// Lundi 7 décembre 2026, 19 h.
const maintenant = new Date("2026-12-07T19:00:00");
const cahier = {
  "2026-12-08": [
    { matiere: "ANGLAIS", aFaire: true, idDevoir: 1, effectue: true, interrogation: false },
    { matiere: "NSI", aFaire: true, idDevoir: 2, effectue: false, interrogation: false },
  ],
  "2026-12-10": [{ matiere: "MATHEMATIQUES", aFaire: true, idDevoir: 3, effectue: false, interrogation: true }],
  "2026-12-11": [{ matiere: "PHYSIQUE-CHIMIE", aFaire: true, idDevoir: 4, effectue: false, interrogation: true }],
  "2026-12-20": [{ matiere: "FRANCAIS", aFaire: true, idDevoir: 5, effectue: false, interrogation: true }],
};
const textes = { 3: "<p>Contrôle chapitre 4 : dérivation</p>", 2: "<p>Exercices 3 et 4 sur les listes</p>" };
const demandes = [];
const fauxED = {
  depuisBase64: require("./ecoledirecte").depuisBase64,
  cahierDeTexte: async () => cahier,
  devoirsDuJour: async (s, date) => {
    demandes.push(date);
    return { date, matieres: (cahier[date] || []).map((e) => ({ id: e.idDevoir, aFaire: textes[e.idDevoir] ? { contenu: b64(textes[e.idDevoir]) } : undefined })) };
  },
};
const cours = [
  { matiere: "PHYSIQUE-CHIMIE", start_date: "2026-12-07 08:00", isAnnule: false },
  { matiere: "MATHEMATIQUES", start_date: "2026-12-07 10:00", isAnnule: false },
  { matiere: "ANGLAIS", start_date: "2026-12-07 14:00", isAnnule: true },
  { matiere: "MATHEMATIQUES", start_date: "2026-12-07 15:00", isAnnule: false },
  { matiere: "NSI", start_date: "2026-12-08 08:00", isAnnule: false },
];

async function main() {
  const devoirs = dv.listerDevoirs(cahier);

  // 1. Un contrôle dans la semaine passe en premier : le plus proche (maths jeudi).
  let s = rme.choisirSujet(devoirs, cours, maintenant);
  assert.strictEqual(s.type, "controle");
  assert.strictEqual(s.devoir.id, 3);
  assert.deepStrictEqual(s.autres.map((d) => d.id), [4], "le contrôle du 20/12 est hors des 7 jours");
  assert.deepStrictEqual(s.devoirsAFaire.map((d) => d.id), [2], "l'anglais coché fait n'est pas rappelé");

  // 2. Sans contrôle : le devoir non fait le plus proche.
  const sansControle = devoirs.filter((d) => !d.interrogation);
  s = rme.choisirSujet(sansControle, cours, maintenant);
  assert.strictEqual(s.type, "devoir");
  assert.strictEqual(s.devoir.id, 2);

  // 3. Ni contrôle ni devoir : un cours vu aujourd'hui (sans doublon, sans cours annulé, sans demain).
  s = rme.choisirSujet([], cours, maintenant);
  assert.strictEqual(s.type, "cours");
  assert.deepStrictEqual(s.matieres, ["PHYSIQUE-CHIMIE", "MATHEMATIQUES"]);

  // 4. Rien du tout.
  assert.strictEqual(rme.choisirSujet([], [], maintenant).type, "libre");

  // 5. Heure d'envoi : entre 19 h et 20 h 59, une fois par jour.
  assert.strictEqual(rme.planAEnvoyer(new Date("2026-12-07T18:45:00"), {}, 19, 20), false);
  assert.strictEqual(rme.planAEnvoyer(new Date("2026-12-07T19:00:00"), {}, 19, 20), true);
  assert.strictEqual(rme.planAEnvoyer(new Date("2026-12-07T20:30:00"), {}, 19, 20), true);
  assert.strictEqual(rme.planAEnvoyer(new Date("2026-12-07T21:00:00"), {}, 19, 20), false);
  assert.strictEqual(rme.planAEnvoyer(new Date("2026-12-07T19:15:00"), { dernierPlanRME: "2026-12-07" }, 19, 20), false);

  // 6. Envoi complet : un message, avec le texte du contrôle, une seule requête de détail.
  const envoyes = [];
  const etat = {};
  const opts = { maintenant, cours, ed: fauxED, envoyer: async (t) => envoyes.push(t), enregistrer: async () => {} };
  let r = await rme.verifierPlanRME({}, etat, opts);
  assert.strictEqual(r.envoye, true);
  assert.strictEqual(envoyes.length, 1);
  const m = envoyes[0];
  console.log("--- Exemple de message ---\n" + m + "\n--------------------------");
  assert.ok(m.startsWith("🎯 Ta RME de 20 h"));
  assert.ok(m.includes("contrôle de MATHEMATIQUES, jeudi 10/12, dans 3 jours : Contrôle chapitre 4 : dérivation"));
  assert.ok(m.includes("Feuille blanche"));
  assert.ok(m.includes("• 📝 PHYSIQUE-CHIMIE (contrôle), vendredi 11/12, dans 4 jours"));
  assert.ok(m.includes("• 📚 NSI, pour demain (mardi 8/12)"));
  assert.ok(!m.includes("FRANCAIS"));
  assert.deepStrictEqual(demandes, ["2026-12-10"]);
  assert.strictEqual(etat.dernierPlanRME, "2026-12-07");

  // 7. Pas deux fois le même soir.
  r = await rme.verifierPlanRME({}, etat, { ...opts, maintenant: new Date("2026-12-07T19:15:00") });
  assert.strictEqual(r.envoye, false);
  assert.strictEqual(envoyes.length, 1);

  // 8. Les autres textes se construisent sans erreur et restent courts pour Telegram.
  for (const sujet of [rme.choisirSujet(sansControle, cours, maintenant), rme.choisirSujet([], cours, maintenant), rme.choisirSujet([], [], maintenant)]) {
    const t = rme.textePlan(sujet, new Map([[2, "Exercices 3 et 4 sur les listes"]]), maintenant);
    assert.ok(t.length < 4096);
    assert.ok(t.includes("jamais moins"));
  }
  console.log(rme.textePlan(rme.choisirSujet(sansControle, cours, maintenant), new Map([[2, "Exercices 3 et 4 sur les listes"]]), maintenant));
  console.log("--------------------------");
  console.log(rme.textePlan(rme.choisirSujet([], cours, maintenant), new Map(), maintenant));

  // 9. Examens notés à la main : priorité dès 14 jours avant, le plus proche d'abord.
  const examens = [
    { date: "2026-12-16", matiere: "Maths", horaire: "8h-12h" },
    { date: "2026-12-09", matiere: "Philosophie", horaire: "après-midi", programme: "Fiche de révision philo" },
    { date: "2026-12-25", matiere: "Trop loin" },
    { date: "pas une date", matiere: "Ignoré" },
  ];
  s = rme.choisirSujet(devoirs, cours, maintenant, examens);
  assert.strictEqual(s.type, "controle");
  assert.strictEqual(s.devoir.matiere, "Philosophie");
  assert.deepStrictEqual(s.autres.map((d) => d.matiere), ["MATHEMATIQUES", "PHYSIQUE-CHIMIE", "Maths"]);
  const t = rme.textePlan(s, new Map(), maintenant);
  assert.ok(t.includes("examen de Philosophie, mercredi 9/12, dans 2 jours (après-midi) : Fiche de révision philo"));
  assert.ok(t.includes("• 📝 Maths (examen), mercredi 16/12, dans 9 jours (8h-12h)"));
  assert.ok(!t.includes("Trop loin") && !t.includes("Ignoré"));
  // Le jour de l'examen, il n'est plus proposé (la RME prépare les jours suivants).
  assert.strictEqual(rme.choisirSujet([], [], new Date("2026-12-09T19:00:00"), examens).devoir.matiere, "Maths");
  // Pas de requête de détail pour un examen.
  demandes.length = 0;
  await rme.verifierPlanRME({}, {}, { ...opts, examens });
  assert.ok(!demandes.includes("2026-12-09"));
  console.log("--------------------------\n" + t);

  console.log("\nTous les tests du plan de la RME passent.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
