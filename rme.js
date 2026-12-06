// Plan de la RME (routine minimale de révision, 25 min à 20 h) envoyé sur Telegram chaque soir.
// Le bot choisit QUOI réviser à partir du cahier de texte et de l'emploi du temps du jour,
// et propose COMMENT, avec les techniques de la vidéo Learnivore
// (https://www.youtube.com/watch?v=cbVr9CnnR7c, 25:04 à 26:00) :
// - comprendre → feuille blanche (expliquer le cours sans le regarder) ;
// - savoir → flashcards espacées ;
// - savoir-faire → exercice type sans lire la correction, en expliquant chaque étape.
//
// Ordre de priorité (choix du projet, pas une règle de la vidéo) :
// 1. un examen (fichier examens.json, 14 jours à l'avance) ou un contrôle du cahier de texte
//    (7 jours à l'avance) : le plus proche ;
// 2. sinon un devoir pas encore coché « fait », pour les 3 prochains jours ;
// 3. sinon un cours vu aujourd'hui (réviser le jour même) ;
// 4. sinon le chapitre où tu te sens le moins sûr.
// Comme devoirs.js, ce fichier ne lit ni fichiers ni .env : il sert sur le PC et chez Cloudflare.
const edParDefaut = require("./ecoledirecte");
const dv = require("./devoirs");
const { formatJour, ajouterJours } = require("./detection");

const JOURS_CONTROLES = 7;
const JOURS_DEVOIRS = 3;
const JOURS_EXAMENS = 14;

/**
 * Examens notés à la main (absents du cahier de texte), lus dans examens.json :
 * [{ "date": "2026-12-16", "matiere": "Maths", "horaire": "8h-12h", "programme": "..." }].
 * Renvoie des « devoirs » marqués examen, triables avec les autres.
 */
function examensEnDevoirs(examens) {
  return (Array.isArray(examens) ? examens : [])
    .filter((e) => e && /^\d{4}-\d{2}-\d{2}$/.test(String(e.date)) && e.matiere)
    .map((e, i) => ({ id: `examen-${i}`, date: e.date, matiere: e.matiere, interrogation: true, examen: true,
      horaire: e.horaire || "", programme: e.programme || "", effectue: false }));
}

function couper(texte, max) {
  const t = String(texte || "").replace(/\s*\n\s*/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
}

// Nombre de jours entre deux dates "AAAA-MM-JJ".
function ecartJours(de, a) {
  return Math.round((new Date(`${a}T12:00:00`) - new Date(`${de}T12:00:00`)) / 86400000);
}

function quand(aujourdHui, date) {
  const n = ecartJours(aujourdHui, date);
  if (n === 1) return `demain (${dv.jourLisible(date)})`;
  return `${dv.jourLisible(date)}, dans ${n} jours`;
}

/** Matières des cours d'aujourd'hui pas annulés, sans doublon, dans l'ordre de la journée. */
function matieresDuJour(cours, aujourdHui) {
  const duJour = (cours || [])
    .filter((c) => String(c.start_date || "").startsWith(aujourdHui) && !c.isAnnule)
    .sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
  return [...new Set(duJour.map((c) => c.matiere || c.text).filter(Boolean))];
}

/**
 * Choisit le sujet de la RME. Renvoie { type, devoir?, autres, matieres? }.
 * type : "controle" | "devoir" | "cours" | "libre".
 */
function choisirSujet(devoirs, cours, maintenant, examens = []) {
  const aujourdHui = formatJour(maintenant);
  const limiteControles = formatJour(ajouterJours(maintenant, JOURS_CONTROLES));
  const limiteExamens = formatJour(ajouterJours(maintenant, JOURS_EXAMENS));
  const limiteDevoirs = formatJour(ajouterJours(maintenant, JOURS_DEVOIRS));
  const aVenir = devoirs.filter((d) => d.date > aujourdHui);
  const examensAVenir = examensEnDevoirs(examens).filter((e) => e.date > aujourdHui && e.date <= limiteExamens);

  const controles = [...examensAVenir, ...aVenir.filter((d) => d.interrogation && d.date <= limiteControles)]
    .sort((a, b) => a.date.localeCompare(b.date) || (b.examen ? 1 : 0) - (a.examen ? 1 : 0));
  const aFaire = aVenir.filter((d) => !d.interrogation && !d.effectue && d.date <= limiteDevoirs);

  if (controles.length > 0) {
    const [devoir, ...autres] = controles; // triés par date, examen avant contrôle le même jour
    return { type: "controle", devoir, autres, devoirsAFaire: aFaire };
  }
  if (aFaire.length > 0) {
    const [devoir, ...autres] = aFaire;
    return { type: "devoir", devoir, autres, devoirsAFaire: [] };
  }
  const matieres = matieresDuJour(cours, aujourdHui);
  if (matieres.length > 0) return { type: "cours", matieres, autres: [], devoirsAFaire: [] };
  return { type: "libre", autres: [], devoirsAFaire: [] };
}

/** Texte du message Telegram. contenus : Map idDevoir → texte du devoir. */
function textePlan(sujet, contenus, maintenant, heureSeance = 20) {
  const aujourdHui = formatJour(maintenant);
  const lignes = [`🎯 Ta RME de ${heureSeance} h (25 min minimum)`];
  const texteDe = (d) => (contenus.get(d.id) ? ` : ${couper(contenus.get(d.id), 300)}` : d.programme ? ` : ${couper(d.programme, 300)}` : "");
  const nomEpreuve = (d) => (d.examen ? `examen de ${d.matiere}` : `contrôle de ${d.matiere}`);
  const horaire = (d) => (d.horaire ? ` (${d.horaire})` : "");

  if (sujet.type === "controle") {
    const d = sujet.devoir;
    lignes.push("", `Sujet : 📝 ${nomEpreuve(d)}, ${quand(aujourdHui, d.date)}${horaire(d)}${texteDe(d)}`, "",
      "Plan proposé :",
      "1. 10 min · Feuille blanche : écris tout ce que tu sais du chapitre, cours fermé, comme si tu l'expliquais. Puis ouvre le cours et comble seulement les trous.",
      "2. 15 min · Un exercice type sans lire la correction, en disant pourquoi tu fais chaque étape. Si c'est du par-cœur (définitions, formules, vocabulaire), fais plutôt tes flashcards.");
  } else if (sujet.type === "devoir") {
    const d = sujet.devoir;
    lignes.push("", `Sujet : 📚 ${d.matiere}, pour ${quand(aujourdHui, d.date)}${texteDe(d)}`, "",
      "Plan proposé :",
      "1. 5 min · Feuille blanche sur la notion du devoir : qu'est-ce que tu en sais sans ouvrir le cours ?",
      "2. 20 min · Fais le devoir sans regarder de correction ni de solution, en expliquant chaque étape.");
  } else if (sujet.type === "cours") {
    lignes.push("", "Aucun examen ni contrôle proche et aucun devoir à faire dans les 3 jours. 👍",
      `Sujet : un cours vu aujourd'hui, au choix : ${sujet.matieres.join(", ")}.`, "",
      "Plan proposé :",
      "1. 15 min · Feuille blanche sur le cours du jour, cours fermé, puis vérifie et comble les trous.",
      "2. 10 min · Écris 3 à 5 flashcards (une carte = une idée = une question claire) sur ce qui est à savoir par cœur.");
  } else {
    lignes.push("", "Rien dans le cahier de texte et pas de cours aujourd'hui.",
      "Sujet : le chapitre où tu te sens le moins sûr (orange dans ton tableau de révision).", "",
      "Plan proposé : 10 min de feuille blanche, puis 15 min d'exercice sans correction ou de flashcards.");
  }

  const ensuite = [
    ...sujet.autres.map((d) => `📝 ${d.matiere} (${d.examen ? "examen" : "contrôle"}), ${quand(aujourdHui, d.date)}${horaire(d)}`),
    ...sujet.devoirsAFaire.map((d) => `📚 ${d.matiere}, pour ${quand(aujourdHui, d.date)}`),
  ];
  if (ensuite.length > 0) lignes.push("", "À garder en tête :", ...ensuite.slice(0, 6).map((l) => `• ${l}`));
  lignes.push("", "Un plancher, pas un plafond : tu peux faire plus, jamais moins.");
  return lignes.join("\n");
}

/** Vrai entre heure et heureSeance + 1 (ex. 19 h à 20 h 59), si le plan n'est pas déjà parti aujourd'hui. */
function planAEnvoyer(maintenant, etat, heure, heureSeance = 20) {
  const h = maintenant.getHours();
  return h >= heure && h <= heureSeance && etat.dernierPlanRME !== formatJour(maintenant);
}

/**
 * Envoie le plan de la RME si c'est l'heure. cours = emploi du temps déjà récupéré (à partir d'aujourd'hui).
 * Une requête pour le cahier de texte, plus une par jour dont il faut le texte (au plus 2).
 */
async function verifierPlanRME(session, etat, options) {
  const { maintenant, envoyer, enregistrer, cours = [], examens = [], heure = 19, heureSeance = 20, ed = edParDefaut } = options;
  if (!planAEnvoyer(maintenant, etat, heure, heureSeance)) return { envoye: false };

  const devoirs = dv.listerDevoirs(await ed.cahierDeTexte(session));
  const sujet = choisirSujet(devoirs, cours, maintenant, examens);
  const contenus = new Map();
  if (sujet.devoir && !sujet.devoir.examen) {
    for (const [id, texte] of dv.contenusDuJour(await ed.devoirsDuJour(session, sujet.devoir.date), ed.depuisBase64)) {
      contenus.set(id, texte);
    }
  }
  await envoyer(textePlan(sujet, contenus, maintenant, heureSeance));
  etat.dernierPlanRME = formatJour(maintenant);
  await enregistrer(etat);
  return { envoye: true, type: sujet.type };
}

module.exports = { examensEnDevoirs, choisirSujet, textePlan, planAEnvoyer, verifierPlanRME, matieresDuJour };
