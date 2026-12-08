// Module de données : lecture et préparation du relevé des urgences.
// Fonctions pures (sauf chargerReleve), testées avec `node --test`.

/** Ressource « Fichier horaire des données de la situation à l'urgence » (Données Québec). */
export const URL_API =
  'https://www.donneesquebec.ca/recherche/api/3/action/datastore_search' +
  '?resource_id=a9272cc9-8234-40d1-9806-9f6b4c75c20d&limit=500';

export const FUSEAU_QUEBEC = 'America/Toronto'; // même heure que Montréal et Québec

/** Seuils d'état, en taux d'occupation (occupées / fonctionnelles). */
export const SEUILS = { eleve: 0.75, sature: 1 };

/**
 * Convertit une valeur de l'API (souvent du texte : « 7 », « pas d'information disponible »)
 * en entier positif ou nul. Retourne null si la valeur est vide ou mal formée.
 */
export function versNombre(valeur) {
  if (typeof valeur === 'number') return Number.isFinite(valeur) && valeur >= 0 ? valeur : null;
  if (typeof valeur !== 'string') return null;
  const t = valeur.trim().replace(/\s/g, '');
  if (!/^\d+([.,]\d+)?$/.test(t)) return null;
  return Number(t.replace(',', '.'));
}

/** Taux d'occupation (peut dépasser 1). null si inconnu ou s'il n'y a aucune civière fonctionnelle. */
export function tauxOccupation(occupees, fonctionnelles) {
  if (occupees == null || fonctionnelles == null || fonctionnelles <= 0) return null;
  return occupees / fonctionnelles;
}

/** État d'achalandage : toujours un code et un libellé texte (jamais la couleur seule). */
export function etat(taux) {
  // Le symbole donne aussi une forme différente à chaque état (carte, légende).
  if (taux == null) return { code: 'inconnu', libelle: 'Inconnu', symbole: '?' };
  if (taux >= SEUILS.sature) return { code: 'sature', libelle: 'Saturé', symbole: '▲' };
  if (taux >= SEUILS.eleve) return { code: 'eleve', libelle: 'Élevé', symbole: '◆' };
  return { code: 'faible', libelle: 'Faible', symbole: '●' };
}

const PETITS_MOTS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'à', 'au', 'aux', 'sur', 'l', 'd']);
const SIGLES = new Set(['CLSC', 'CHSLD', 'CHU', 'CHUM', 'CHUL', 'CUSM', 'MRC', 'CIUSSS', 'CISSS', 'II']);

/** « HÔPITAL DE L'ENFANT-JÉSUS » → « Hôpital de l'Enfant-Jésus ». */
export function nomLisible(texte) {
  if (!texte) return '';
  let premier = true;
  return String(texte).trim().replace(/\s+/g, ' ').replace(/[\p{L}\p{N}]+/gu, (mot, pos, tout) => {
    const avant = tout[pos - 1];
    let resultat;
    if (SIGLES.has(mot.toUpperCase())) resultat = mot.toUpperCase();
    else {
      const bas = mot.toLocaleLowerCase('fr-CA');
      resultat = !premier && avant !== '-' && PETITS_MOTS.has(bas)
        ? bas
        : bas.charAt(0).toLocaleUpperCase('fr-CA') + bas.slice(1);
    }
    premier = false;
    return resultat;
  });
}

/** Transforme une ligne brute de l'API en objet propre. Retourne null si la ligne est inutilisable. */
export function normaliser(ligne) {
  if (!ligne || typeof ligne !== 'object') return null;
  const permis = String(ligne.No_permis_installation ?? '').trim();
  if (!/^\d+$/.test(permis)) return null; // ex. ligne de total régional
  const fonctionnelles = versNombre(ligne.Nombre_de_civieres_fonctionnelles);
  const occupees = versNombre(ligne.Nombre_de_civieres_occupees);
  const taux = tauxOccupation(occupees, fonctionnelles);
  return {
    permis,
    etablissement: String(ligne.Nom_etablissement ?? '').trim(),
    installation: String(ligne.Nom_installation ?? '').trim(),
    fonctionnelles,
    occupees,
    plus24: versNombre(ligne.Nombre_de_patients_sur_civiere_plus_de_24_heures),
    plus48: versNombre(ligne.Nombre_de_patients_sur_civiere_plus_de_48_heures),
    miseAJour: String(ligne.Mise_a_jour ?? '').trim() || null,
    taux,
    etat: etat(taux),
  };
}

/** Lit la réponse JSON de l'API CKAN et retourne la liste normalisée. Lève une erreur si la forme est inattendue. */
export function lireReponse(json) {
  if (!json || json.success !== true || !Array.isArray(json.result?.records)) {
    throw new Error('Réponse inattendue de Données Québec');
  }
  return json.result.records.map(normaliser).filter(Boolean);
}

/** Télécharge et lit le relevé. `fetchFn` est injectable pour les tests. */
export async function chargerReleve(fetchFn = fetch, url = URL_API) {
  const reponse = await fetchFn(url, { cache: 'no-store' });
  if (!reponse.ok) throw new Error(`Données Québec a répondu ${reponse.status}`);
  return lireReponse(await reponse.json());
}

/** Heure la plus récente du relevé, au format « HH:MM ». `Mise_a_jour` est déjà en heure du Québec. */
export function heureReleve(urgences) {
  const dates = urgences.map((u) => u.miseAJour).filter((d) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(d ?? ''));
  if (!dates.length) return null;
  const plusRecente = dates.sort().at(-1);
  return { iso: plusRecente, heure: plusRecente.slice(11, 16), date: plusRecente.slice(0, 10) };
}

/** Date et heure actuelles au Québec, au format « AAAA-MM-JJTHH:MM ». */
export function maintenantAuQuebec(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSEAU_QUEBEC, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Âge du relevé en minutes (heures locales du Québec comparées comme des heures UTC fictives). */
export function ageMinutes(isoReleve, maintenant = maintenantAuQuebec()) {
  const a = Date.parse(isoReleve.slice(0, 16) + 'Z');
  const b = Date.parse(maintenant.slice(0, 16) + 'Z');
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 60000);
}

/** Distance à vol d'oiseau en kilomètres (formule de haversine). */
export function distanceKm(a, b) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Ajoute les coordonnées (data/installations.json) et la distance à la position donnée. */
export function enrichir(urgences, installations, position = null) {
  return urgences.map((u) => {
    const lieu = installations?.[u.permis] ?? null;
    const coords = lieu && Number.isFinite(lieu.lat) && Number.isFinite(lieu.lon) ? { lat: lieu.lat, lon: lieu.lon } : null;
    return {
      ...u,
      lieu,
      coords,
      distance: position && coords ? distanceKm(position, coords) : null,
    };
  });
}

/** Filtre par établissement (région) et par rayon. Sans position, le rayon est ignoré. */
export function filtrer(urgences, { etablissement = '', rayonKm = null } = {}) {
  return urgences.filter((u) => {
    if (etablissement && u.etablissement !== etablissement) return false;
    if (rayonKm != null && u.distance != null && u.distance > rayonKm) return false;
    if (rayonKm != null && u.distance == null && urgences.some((x) => x.distance != null)) return false;
    return true;
  });
}

const comparerNoms = (a, b) => a.installation.localeCompare(b.installation, 'fr-CA');
const nullALaFin = (x, y) => (x == null) - (y == null);

/** Trie par « distance », « taux » (le moins plein d'abord) ou « nom ». Les valeurs inconnues vont à la fin. */
export function trier(urgences, critere = 'distance') {
  const copie = [...urgences];
  if (critere === 'taux') {
    return copie.sort((a, b) => nullALaFin(a.taux, b.taux) || (a.taux ?? 0) - (b.taux ?? 0) || comparerNoms(a, b));
  }
  if (critere === 'distance') {
    return copie.sort((a, b) => nullALaFin(a.distance, b.distance) || (a.distance ?? 0) - (b.distance ?? 0) || comparerNoms(a, b));
  }
  return copie.sort(comparerNoms);
}

/** Liste des établissements (régions) triée, pour le filtre. */
export function etablissements(urgences) {
  return [...new Set(urgences.map((u) => u.etablissement).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr-CA'));
}

/** Formats d'affichage. */
export const formater = {
  taux: (t) => (t == null ? '—' : `${Math.round(t * 100)} %`),
  distance: (d) => (d == null ? null : d < 10 ? `${d.toFixed(1).replace('.', ',')} km` : `${Math.round(d)} km`),
  nombre: (n) => (n == null ? '—' : String(n)),
};

/** Liens d'itinéraire (Google Maps et Apple Plans) vers des coordonnées. */
export function liensItineraire({ lat, lon }) {
  const dest = `${lat},${lon}`;
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`,
    apple: `https://maps.apple.com/?daddr=${encodeURIComponent(dest)}`,
  };
}

/** Normalise un nom de ville pour la comparaison (sans accents, tirets ni casse). */
export function cleVille(texte) {
  return String(texte ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/^(st|ste) /, (m) => (m === 'st ' ? 'saint ' : 'sainte '))
    .replace(/ (st|ste) /g, (m) => (m === ' st ' ? ' saint ' : ' sainte '));
}

/** Code postal canadien valide ? Retourne la forme « A1A 1A1 » ou null. */
export function codePostal(texte) {
  const t = String(texte ?? '').toUpperCase().replace(/\s+/g, '');
  return /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(t) ? `${t.slice(0, 3)} ${t.slice(3)}` : null;
}

/** Position moyenne des installations d'une ville connue (recherche locale, sans réseau). */
export function positionVille(texte, installations) {
  const cle = cleVille(texte);
  if (!cle) return null;
  const lieux = Object.values(installations ?? {}).filter((l) => cleVille(l.ville) === cle);
  if (!lieux.length) return null;
  return {
    lat: lieux.reduce((s, l) => s + l.lat, 0) / lieux.length,
    lon: lieux.reduce((s, l) => s + l.lon, 0) / lieux.length,
    libelle: lieux[0].ville,
  };
}

/** Position approximative d'un code postal par son secteur (3 premiers caractères), sans réseau. */
export function positionSecteur(cp, secteurs) {
  const k = codePostal(cp)?.slice(0, 3);
  const s = k ? secteurs?.[k] : null;
  return s && Number.isFinite(s.lat) && Number.isFinite(s.lon) ? { lat: s.lat, lon: s.lon, secteur: k } : null;
}
