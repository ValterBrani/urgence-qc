// Interface de la page. Aucune donnée externe n'est insérée comme HTML : textContent seulement.
import {
  chargerReleve, enrichir, filtrer, trier, etablissements, heureReleve, ageMinutes,
  formater, liensItineraire, nomLisible, positionVille, positionSecteur, codePostal,
} from './donnees.js';

const RAFRAICHISSEMENT_MS = 10 * 60 * 1000;
const RETARD_SIGNALE_MIN = 120; // au-delà, on signale que le relevé semble en retard

const $ = (id) => document.getElementById(id);
const el = {
  localiser: $('btn-localiser'), formLieu: $('form-lieu'), champLieu: $('champ-lieu'), villes: $('villes'),
  etatPosition: $('etat-position'), etablissement: $('filtre-etablissement'), rayon: $('filtre-rayon'),
  tri: $('filtre-tri'), heure: $('heure-releve'), rafraichir: $('btn-rafraichir'), btnCarte: $('btn-carte'),
  sectionCarte: $('section-carte'), compte: $('compte'), message: $('message-liste'), liste: $('liste'),
};

const etat = {
  urgences: [],          // relevé normalisé
  installations: {},     // data/installations.json
  secteurs: {},          // data/secteurs-postaux.json
  position: null,        // { lat, lon, libelle }
  dernierChargement: 0,
  carte: null,           // module carte.js, chargé à la demande
};

/** Crée un élément avec du texte (jamais de HTML). */
function creer(balise, { classe, texte, attrs } = {}, enfants = []) {
  const n = document.createElement(balise);
  if (classe) n.className = classe;
  if (texte != null) n.textContent = texte;
  for (const [k, v] of Object.entries(attrs ?? {})) n.setAttribute(k, v);
  for (const e of enfants) if (e) n.append(e);
  return n;
}

function badge(e) {
  return creer('span', { classe: `badge ${e.code}`, texte: `${e.symbole} ${e.libelle}` });
}

function listeAffichee() {
  const liste = enrichir(etat.urgences, etat.installations, etat.position);
  const rayon = etat.position && el.rayon.value ? Number(el.rayon.value) : null;
  const filtree = filtrer(liste, { etablissement: el.etablissement.value, rayonKm: rayon });
  const critere = el.tri.value === 'distance' && !etat.position ? 'nom' : el.tri.value;
  return trier(filtree, critere);
}

function carteUrgence(u) {
  const nom = nomLisible(u.lieu?.nom ?? u.installation);
  const li = creer('li', { classe: `carte-urgence ${u.etat.code}` });
  li.append(creer('h3', { texte: nom }));
  const lieu = [u.lieu?.ville, nomLisible(u.etablissement)].filter(Boolean).join(' · ');
  li.append(creer('p', { classe: 'lieu', texte: lieu }));

  const chiffres = creer('dl', { classe: 'chiffres' });
  const ajouter = (terme, valeur, classe) => {
    chiffres.append(creer('dt', { texte: terme }), creer('dd', { classe, texte: valeur }));
  };
  chiffres.append(creer('dt', { texte: 'État' }), creer('dd', {}, [badge(u.etat)]));
  ajouter("Taux d'occupation", formater.taux(u.taux), 'taux');
  ajouter('Civières', u.fonctionnelles == null
    ? 'Pas d\'information disponible'
    : `${formater.nombre(u.occupees)} civières occupées sur ${u.fonctionnelles}`);
  const dist = formater.distance(u.distance);
  if (dist) ajouter('Distance', `à ${dist} à vol d'oiseau`);
  li.append(chiffres);

  if (u.plus24 != null || u.plus48 != null) {
    li.append(creer('p', {
      classe: 'lieu',
      texte: `Patients sur civière depuis plus de 24 h : ${formater.nombre(u.plus24)} · plus de 48 h : ${formater.nombre(u.plus48)}`,
    }));
  }

  if (u.coords) {
    const details = creer('details', { classe: 'details' });
    details.append(creer('summary', { texte: 'Adresse et itinéraire' }));
    if (u.lieu.adresse) details.append(creer('p', { texte: `${u.lieu.adresse}, ${u.lieu.ville} ${u.lieu.code_postal ?? ''}`.trim() }));
    const liens = liensItineraire(u.coords);
    details.append(creer('p', { classe: 'liens' }, [
      creer('a', { texte: 'Itinéraire Google Maps', attrs: { href: liens.google, target: '_blank', rel: 'noopener noreferrer' } }),
      creer('a', { texte: 'Itinéraire Apple Plans', attrs: { href: liens.apple, target: '_blank', rel: 'noopener noreferrer' } }),
    ]));
    li.append(details);
  }
  return li;
}

function afficher() {
  const liste = listeAffichee();
  el.liste.replaceChildren(...liste.map(carteUrgence));
  el.compte.textContent = etat.urgences.length ? `(${liste.length})` : '';
  if (etat.urgences.length && !liste.length) {
    el.message.className = 'message';
    el.message.textContent = 'Aucune urgence ne correspond à ces filtres. Essayez un rayon plus grand ou une autre région.';
  } else if (el.message.className === 'message') {
    el.message.textContent = '';
  }
  etat.carte?.mettreAJour(liste, etat.position);
}

function afficherHeure() {
  const h = heureReleve(etat.urgences);
  el.heure.replaceChildren();
  if (!h) { el.heure.textContent = 'Heure du relevé inconnue'; return; }
  const [hh, mm] = h.heure.split(':');
  el.heure.append(`Données de ${hh} h ${mm}`);
  const age = ageMinutes(h.iso);
  if (age != null && age > RETARD_SIGNALE_MIN) {
    const heures = Math.floor(age / 60);
    el.heure.append(' ', creer('span', {
      classe: 'vieux',
      texte: age > 24 * 60 ? `(relevé du ${h.date}, en retard)` : `(il y a environ ${heures} h : relevé en retard)`,
    }));
  }
}

function remplirFiltres() {
  const choix = el.etablissement.value;
  el.etablissement.replaceChildren(creer('option', { texte: 'Toutes les régions', attrs: { value: '' } }),
    ...etablissements(etat.urgences).map((e) => creer('option', { texte: nomLisible(e), attrs: { value: e } })));
  el.etablissement.value = choix;
}

async function charger() {
  el.rafraichir.disabled = true;
  el.rafraichir.textContent = '↻ Chargement…';
  try {
    etat.urgences = await chargerReleve();
    etat.dernierChargement = Date.now();
    el.message.className = 'message';
    el.message.textContent = '';
    remplirFiltres();
    afficherHeure();
    afficher();
  } catch (erreur) {
    console.error(erreur);
    el.message.className = 'message erreur';
    el.message.textContent = 'Impossible de charger les données de Données Québec pour le moment. Réessayez avec le bouton Rafraîchir.';
    if (!etat.urgences.length) el.heure.textContent = 'Données indisponibles';
  } finally {
    el.rafraichir.disabled = false;
    el.rafraichir.textContent = '↻ Rafraîchir';
  }
}

function definirPosition(position, message) {
  etat.position = position;
  el.rayon.disabled = false;
  el.tri.value = 'distance';
  el.etatPosition.textContent = message;
  afficher();
  el.liste.focus({ preventScroll: true });
}

el.localiser.addEventListener('click', () => {
  if (!('geolocation' in navigator)) {
    el.etatPosition.textContent = 'La géolocalisation n\'est pas offerte par ce navigateur. Entrez une ville ou un code postal.';
    return;
  }
  el.etatPosition.textContent = 'Recherche de votre position…';
  navigator.geolocation.getCurrentPosition(
    (p) => definirPosition(
      { lat: p.coords.latitude, lon: p.coords.longitude, libelle: 'votre position' },
      'Position trouvée. Elle reste dans votre navigateur.',
    ),
    () => { el.etatPosition.textContent = 'Position non disponible ou refusée. Entrez une ville ou un code postal.'; el.champLieu.focus(); },
    { enableHighAccuracy: false, timeout: 15000, maximumAge: 5 * 60 * 1000 },
  );
});

// Recherche de lieu : d'abord dans nos villes (sans réseau), sinon Nominatim (1 requête par seconde au plus).
let derniereRequeteNominatim = 0;
async function chercherNominatim(texte) {
  const attente = derniereRequeteNominatim + 1100 - Date.now();
  if (attente > 0) await new Promise((r) => setTimeout(r, attente));
  derniereRequeteNominatim = Date.now();
  const params = new URLSearchParams({ format: 'jsonv2', limit: '1', countrycodes: 'ca', 'accept-language': 'fr' });
  const cp = codePostal(texte);
  if (cp) { params.set('postalcode', cp); params.set('country', 'Canada'); }
  else params.set('q', `${texte}, Québec`);
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${params}`);
  if (!r.ok) throw new Error(`Nominatim ${r.status}`);
  const [res] = await r.json();
  if (!res) return null;
  const lat = Number(res.lat), lon = Number(res.lon);
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, libelle: texte } : null;
}

el.formLieu.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const texte = el.champLieu.value.trim();
  if (!texte) return;
  const local = positionVille(texte, etat.installations);
  if (local) { definirPosition(local, `Distances calculées depuis ${local.libelle}.`); return; }
  const cp = codePostal(texte);
  el.etatPosition.textContent = 'Recherche du lieu…';
  let trouve = null;
  try {
    trouve = await chercherNominatim(texte);
  } catch (erreur) {
    console.error(erreur);
  }
  if (trouve) { definirPosition(trouve, `Distances calculées depuis « ${cp ?? texte} ».`); return; }
  // Nominatim ne connaît pas tous les codes postaux : repli sur le secteur (3 premiers caractères).
  const secteur = cp ? positionSecteur(cp, etat.secteurs) : null;
  if (secteur) {
    definirPosition(secteur, `Code postal ${cp} : position approximative (secteur ${secteur.secteur}).`);
    return;
  }
  el.etatPosition.textContent = cp
    ? `Code postal ${cp} introuvable. Essayez le nom de votre ville.`
    : `Lieu « ${texte} » introuvable. Vérifiez l'orthographe, ou essayez un code postal.`;
});

for (const s of [el.etablissement, el.rayon, el.tri]) s.addEventListener('change', afficher);
el.rafraichir.addEventListener('click', charger);

el.btnCarte.addEventListener('click', async () => {
  const ouvrir = el.sectionCarte.hidden;
  el.sectionCarte.hidden = !ouvrir;
  el.btnCarte.setAttribute('aria-expanded', String(ouvrir));
  el.btnCarte.textContent = ouvrir ? '🗺 Masquer la carte' : '🗺 Afficher la carte';
  if (!ouvrir) return;
  try {
    if (!etat.carte) {
      el.btnCarte.disabled = true;
      const module = await import('./carte.js');
      etat.carte = await module.creerCarte($('carte'));
    }
    etat.carte.redimensionner();
    afficher();
  } catch (erreur) {
    console.error(erreur);
    $('carte').textContent = 'La carte n\'a pas pu être chargée. La liste reste disponible.';
  } finally {
    el.btnCarte.disabled = false;
  }
});

// Rafraîchissement automatique toutes les 10 minutes, seulement quand la page est visible.
setInterval(() => { if (document.visibilityState === 'visible') charger(); }, RAFRAICHISSEMENT_MS);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - etat.dernierChargement > RAFRAICHISSEMENT_MS) charger();
});

async function demarrer() {
  try {
    const r = await fetch('data/installations.json');
    etat.installations = (await r.json()).installations ?? {};
    const villes = [...new Set(Object.values(etat.installations).map((l) => l.ville))].sort((a, b) => a.localeCompare(b, 'fr-CA'));
    el.villes.replaceChildren(...villes.map((v) => creer('option', { attrs: { value: v } })));
  } catch (erreur) {
    console.error('Coordonnées indisponibles', erreur);
  }
  try {
    etat.secteurs = (await (await fetch('data/secteurs-postaux.json')).json()).secteurs ?? {};
  } catch (erreur) {
    console.error('Secteurs postaux indisponibles', erreur);
  }
  await charger();
}
demarrer();
