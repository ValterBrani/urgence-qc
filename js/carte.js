// Carte Leaflet, chargée seulement à la demande (bouton « Afficher la carte »).
import { formater, liensItineraire, nomLisible } from './donnees.js';

// Leaflet 1.9.4, version épinglée avec empreinte SRI (sha256 des fichiers publiés sur npm).
const LEAFLET = {
  css: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  cssSri: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=',
  js: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  jsSri: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=',
};

function chargerRessource(balise, attrs) {
  return new Promise((resoudre, rejeter) => {
    const n = document.createElement(balise);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    n.addEventListener('load', resoudre, { once: true });
    n.addEventListener('error', () => rejeter(new Error(`Échec du chargement : ${attrs.href ?? attrs.src}`)), { once: true });
    document.head.append(n);
  });
}

async function chargerLeaflet() {
  if (window.L) return window.L;
  await Promise.all([
    chargerRessource('link', { rel: 'stylesheet', href: LEAFLET.css, integrity: LEAFLET.cssSri, crossorigin: 'anonymous' }),
    chargerRessource('script', { src: LEAFLET.js, integrity: LEAFLET.jsSri, crossorigin: 'anonymous' }),
  ]);
  return window.L;
}

function texte(balise, contenu, classe) {
  const n = document.createElement(balise);
  n.textContent = contenu;
  if (classe) n.className = classe;
  return n;
}

function fiche(u) {
  const div = document.createElement('div');
  div.className = 'popup';
  div.append(texte('h3', nomLisible(u.lieu?.nom ?? u.installation)));
  const p = document.createElement('p');
  p.append(texte('span', u.etat.libelle, `badge ${u.etat.code}`), ` ${formater.taux(u.taux)}`);
  div.append(p);
  if (u.fonctionnelles != null) div.append(texte('p', `${formater.nombre(u.occupees)} civières occupées sur ${u.fonctionnelles}`));
  if (u.plus24 != null) div.append(texte('p', `Plus de 24 h : ${formater.nombre(u.plus24)} · plus de 48 h : ${formater.nombre(u.plus48)}`));
  const dist = formater.distance(u.distance);
  if (dist) div.append(texte('p', `À ${dist} à vol d'oiseau`));
  if (u.lieu?.adresse) div.append(texte('p', `${u.lieu.adresse}, ${u.lieu.ville}`));
  const liens = liensItineraire(u.coords);
  const pl = document.createElement('p');
  for (const [libelle, href] of [['Google Maps', liens.google], ['Apple Plans', liens.apple]]) {
    const a = texte('a', libelle);
    a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
    pl.append(a, ' ');
  }
  div.append(texte('span', 'Itinéraire : '), pl);
  return div;
}

function icone(L, u) {
  // Le marqueur affiche le taux en texte (et l'état dans son nom accessible), pas seulement une couleur.
  const valeur = u.taux == null ? '' : `\u00a0${formater.taux(u.taux).replace(' ', '\u00a0')}`;
  const n = texte('div', `${u.etat.symbole}${valeur}`, `marqueur ${u.etat.code}`);
  return L.divIcon({ html: n, className: 'icone-urgence', iconSize: null, iconAnchor: [20, 12] });
}

export async function creerCarte(conteneur) {
  const L = await chargerLeaflet();
  const carte = L.map(conteneur, { zoomControl: true }).setView([47.2, -71.8], 6);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">contributeurs d\'OpenStreetMap</a>',
  }).addTo(carte);
  carte.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  const couche = L.layerGroup().addTo(carte);
  let moi = null;
  let premiereVue = true;

  return {
    redimensionner() { carte.invalidateSize(); },
    mettreAJour(liste, position) {
      couche.clearLayers();
      const points = [];
      for (const u of liste) {
        if (!u.coords) continue;
        const nom = nomLisible(u.lieu?.nom ?? u.installation);
        L.marker([u.coords.lat, u.coords.lon], {
          icon: icone(L, u),
          title: `${nom} : ${u.etat.libelle}, ${formater.taux(u.taux)}`,
          alt: `${nom} : ${u.etat.libelle}`,
          keyboard: true,
        }).bindPopup(() => fiche(u)).addTo(couche);
        points.push([u.coords.lat, u.coords.lon]);
      }
      if (moi) { moi.remove(); moi = null; }
      if (position) {
        moi = L.marker([position.lat, position.lon], {
          icon: L.divIcon({ html: '', className: 'point-moi', iconSize: [16, 16] }),
          title: 'Votre position', alt: 'Votre position', zIndexOffset: 1000,
        }).addTo(carte);
        points.push([position.lat, position.lon]);
      }
      if (points.length && (position || premiereVue)) {
        carte.fitBounds(points, { padding: [30, 30], maxZoom: 12 });
        premiereVue = false;
      }
    },
  };
}
