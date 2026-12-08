#!/usr/bin/env node
// Télécharge le centre (interpolé) de chaque secteur postal du Québec (G, H, J) auprès du
// service de géolocalisation de Ressources naturelles Canada, et l'écrit dans
// scripts/secteurs-rncan.json. Sert seulement à compléter les secteurs sans installation M02.
//
// Usage : node scripts/telecharger-secteurs-rncan.mjs
// Une requête toutes les 0,7 seconde environ (≈ 600 requêtes, 7 minutes).

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ici = dirname(fileURLToPath(import.meta.url));
const LETTRES = 'ABCEGHJKLMNPRSTVWXYZ';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const secteurs = {};

for (const a of 'GHJ') for (let d = 0; d <= 9; d++) for (const c of LETTRES) {
  const k = `${a}${d}${c}`;
  for (let essai = 0; essai < 3; essai++) {
    try {
      const r = await fetch(`https://geolocator.api.geo.ca/geolocation/fr/locate?q=${k}`);
      if (!r.ok) throw new Error(String(r.status));
      const trouve = (await r.json()).find((x) => x.type?.endsWith('PostalCode') && x.title === k);
      if (trouve) {
        const [lon, lat] = trouve.geometry.coordinates;
        secteurs[k] = { lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4 };
      }
      break;
    } catch {
      await pause(3000);
    }
  }
  await pause(700);
}

writeFileSync(join(ici, 'secteurs-rncan.json'), JSON.stringify({
  source: `Service de géolocalisation de Ressources naturelles Canada (geolocator.api.geo.ca), centres interpolés des secteurs postaux, téléchargés le ${new Date().toISOString().slice(0, 10)}`,
  secteurs,
}) + '\n');
console.log(`Secteurs écrits : ${Object.keys(secteurs).length}`);
