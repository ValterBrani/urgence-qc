#!/usr/bin/env node
// Construit data/installations.json : No_permis_installation → nom, adresse, lat, lon,
// et data/secteurs-postaux.json : 3 premiers caractères du code postal → position approximative.
//
// Source des coordonnées : « Fichiers cartographiques M02 des installations et
// établissements », ministère de la Santé et des Services sociaux, via Données Québec,
// licence CC-BY 4.0. Ressource CSV « Liste des installations ».
// https://www.donneesquebec.ca/recherche/dataset/fichiers-cartographiques-m02-des-installations-et-etablissements
//
// Usage :
//   node scripts/construire-installations.mjs <installations.csv> <urgences.json>
//
// <urgences.json> : tableau `result.records` de l'API (ressource a9272cc9…),
// enregistré depuis le navigateur. Le script n'accède pas au réseau.
//
// Correspondance, dans l'ordre :
//   1. No_permis_installation = INSTAL_COD ;
//   2. table manuelle scripts/correspondances.json (permis → INSTAL_COD), vérifiée à la main ;
//   3. nom d'installation identique (sans accents ni ponctuation) parmi les installations
//      qui ont une mission CHSGS, s'il n'y en a qu'une.
// Les installations sans correspondance sont signalées et restent absentes du fichier :
// la page les affiche quand même, sans distance.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ici = dirname(fileURLToPath(import.meta.url));
const [fichierCsv, fichierUrgences] = process.argv.slice(2);
if (!fichierCsv || !fichierUrgences) {
  console.error('Usage : node scripts/construire-installations.mjs <installations.csv> <urgences.json>');
  process.exit(2);
}

/** Lecture CSV minimale (guillemets doubles, virgules, retours de ligne dans les champs). */
function lireCsv(texte) {
  const lignes = [];
  let ligne = [], champ = '', guillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guillemets) {
      if (c === '"' && texte[i + 1] === '"') { champ += '"'; i++; }
      else if (c === '"') guillemets = false;
      else champ += c;
    } else if (c === '"') guillemets = true;
    else if (c === ',') { ligne.push(champ); champ = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texte[i + 1] === '\n') i++;
      ligne.push(champ); lignes.push(ligne); ligne = []; champ = '';
    } else champ += c;
  }
  if (champ || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  const [entete, ...donnees] = lignes.filter((l) => l.length > 1);
  return donnees.map((l) => Object.fromEntries(entete.map((k, j) => [k.trim(), (l[j] ?? '').trim()])));
}

const normaliser = (s) => String(s ?? '')
  .normalize('NFD').replace(/\p{M}/gu, '')
  .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

const m02 = lireCsv(readFileSync(fichierCsv, 'utf8').replace(/^﻿/, ''));
const urgences = JSON.parse(readFileSync(fichierUrgences, 'utf8'));
const manuel = JSON.parse(readFileSync(join(ici, 'correspondances.json'), 'utf8'));

const parCode = new Map(m02.map((r) => [r.INSTAL_COD, r]));
const parNom = new Map();
for (const r of m02.filter((r) => r.CHSGS === 'Oui')) {
  const k = normaliser(r.INSTAL_NOM);
  parNom.set(k, [...(parNom.get(k) ?? []), r]);
}

const sortie = {};
const manquantes = [];
const stats = { permis: 0, manuel: 0, nom: 0 };

for (const u of urgences) {
  const permis = String(u.No_permis_installation ?? '').trim();
  if (!/^\d+$/.test(permis)) continue;
  let r = parCode.get(permis), mode = 'permis';
  if (!r && manuel.correspondances[permis]) { r = parCode.get(manuel.correspondances[permis].code_m02); mode = 'manuel'; }
  if (!r) {
    const candidats = parNom.get(normaliser(u.Nom_installation)) ?? [];
    if (candidats.length === 1) { r = candidats[0]; mode = 'nom'; }
  }
  const lat = Number(r?.LATITUDE), lon = Number(r?.LONGITUDE);
  // Vérification : coordonnées dans les limites approximatives du Québec.
  const valide = r && lat > 44.9 && lat < 62.6 && lon > -79.8 && lon < -57.1;
  if (!valide) { manquantes.push(`${permis} ${u.Nom_installation}`); continue; }
  stats[mode]++;
  sortie[permis] = {
    nom: r.INSTAL_NOM,
    adresse: r.ADRESSE,
    ville: r.MUN_NOM,
    code_postal: r.CODE_POSTA.replace(/^(\w{3})(\w{3})$/, '$1 $2'),
    // 5 décimales ≈ 1 m : largement assez précis.
    lat: Math.round(lat * 1e5) / 1e5,
    lon: Math.round(lon * 1e5) / 1e5,
    code_m02: r.INSTAL_COD,
  };
}

// Secteurs postaux (RTA, 3 premiers caractères), pour le repli quand Nominatim ne connaît pas
// un code postal complet (sa couverture des codes postaux canadiens est partielle).
//   1. Position médiane des installations M02 du secteur (CLSC, CHSLD, hôpitaux…) : fiable.
//   2. Sinon, centre interpolé de Ressources naturelles Canada (scripts/secteurs-rncan.json),
//      s'il tombe au Québec. Ces centres sont parfois faux (ex. G3Z placé loin de Charlevoix),
//      d'où la priorité donnée à M02.
const mediane = (v) => { const t = [...v].sort((a, b) => a - b); const m = t.length >> 1; return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2; };
const auQuebec = (lat, lon) => lat > 44.9 && lat < 62.6 && lon > -79.8 && lon < -57.1;
// Pour RNCan seulement : exclut l'Ontario au sud de la rivière des Outaouais (ex. J7M y est placé).
const plausibleRncan = (lat, lon) => auQuebec(lat, lon) && !(lon < -74.4 && lat < 45.35);
const parSecteur = new Map();
for (const r of m02) {
  const cp = r.CODE_POSTA.toUpperCase().replace(/\s/g, '');
  const lat = Number(r.LATITUDE), lon = Number(r.LONGITUDE);
  if (!/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(cp) || !auQuebec(lat, lon)) continue;
  const k = cp.slice(0, 3);
  parSecteur.set(k, [...(parSecteur.get(k) ?? []), [lat, lon]]);
}
const secteurs = {};
for (const [k, pts] of parSecteur) {
  secteurs[k] = {
    lat: Math.round(mediane(pts.map((p) => p[0])) * 1e4) / 1e4,
    lon: Math.round(mediane(pts.map((p) => p[1])) * 1e4) / 1e4,
  };
}
const rncan = JSON.parse(readFileSync(join(ici, 'secteurs-rncan.json'), 'utf8')).secteurs;
let ajoutsRncan = 0;
for (const [k, p] of Object.entries(rncan)) {
  if (!secteurs[k] && plausibleRncan(p.lat, p.lon)) { secteurs[k] = { lat: p.lat, lon: p.lon }; ajoutsRncan++; }
}
const secteursTries = Object.fromEntries(Object.keys(secteurs).sort().map((k) => [k, secteurs[k]]));
writeFileSync(join(ici, '..', 'data', 'secteurs-postaux.json'), JSON.stringify({
  source: 'Médiane des installations du fichier M02 (MSSS, via Données Québec, CC-BY 4.0) ; à défaut, centres des secteurs postaux du service de géolocalisation de Ressources naturelles Canada',
  secteurs: secteursTries,
}) + '\n');
console.log(`Secteurs postaux écrits : ${Object.keys(secteursTries).length} (${parSecteur.size} par M02, ${ajoutsRncan} par RNCan)`);

const ordonne = Object.fromEntries(Object.keys(sortie).sort().map((k) => [k, sortie[k]]));
const fichier = {
  source: 'Fichiers cartographiques M02 des installations et établissements, ministère de la Santé et des Services sociaux, via Données Québec (CC-BY 4.0)',
  date_m02: m02.map((r) => r.DATE_MAJ).filter(Boolean).sort().at(-1) ?? null,
  installations: ordonne,
};
writeFileSync(join(ici, '..', 'data', 'installations.json'), JSON.stringify(fichier, null, 1) + '\n');

console.log(`Installations écrites : ${Object.keys(ordonne).length} sur ${urgences.length}`);
console.log(`  par permis : ${stats.permis}, table manuelle : ${stats.manuel}, par nom : ${stats.nom}`);
if (manquantes.length) {
  console.log(`Sans coordonnées (${manquantes.length}) :`);
  for (const m of manquantes) console.log('  ' + m);
}
