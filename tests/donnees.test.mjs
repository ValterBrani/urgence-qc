import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  versNombre, tauxOccupation, etat, normaliser, lireReponse, chargerReleve, heureReleve,
  ageMinutes, maintenantAuQuebec, distanceKm, enrichir, filtrer, trier, etablissements,
  formater, liensItineraire, nomLisible, cleVille, codePostal, positionVille, positionSecteur,
} from '../js/donnees.js';

const exemple = JSON.parse(readFileSync(new URL('./exemple-api.json', import.meta.url), 'utf8'));
const installations = JSON.parse(readFileSync(new URL('../data/installations.json', import.meta.url), 'utf8')).installations;

test('versNombre convertit le texte et rejette les valeurs mal formées', () => {
  assert.equal(versNombre('7'), 7);
  assert.equal(versNombre(' 12 '), 12);
  assert.equal(versNombre(0), 0);
  assert.equal(versNombre(''), null);
  assert.equal(versNombre(null), null);
  assert.equal(versNombre(undefined), null);
  assert.equal(versNombre("pas d'information disponible"), null);
  assert.equal(versNombre('-3'), null);
  assert.equal(versNombre('7a'), null);
  assert.equal(versNombre(NaN), null);
});

test('le taux peut dépasser 100 % (Matane : 8 sur 7)', () => {
  assert.ok(Math.abs(tauxOccupation(8, 7) - 8 / 7) < 1e-9);
  assert.equal(etat(tauxOccupation(8, 7)).code, 'sature');
  assert.equal(formater.taux(8 / 7), '114 %');
});

test('taux inconnu sans civière fonctionnelle ou sans donnée', () => {
  assert.equal(tauxOccupation(3, 0), null);
  assert.equal(tauxOccupation(null, 5), null);
  assert.equal(etat(null).code, 'inconnu');
});

test('seuils des états, chacun avec un libellé texte', () => {
  assert.equal(etat(0.5).code, 'faible');
  assert.equal(etat(0.75).code, 'eleve');
  assert.equal(etat(0.99).code, 'eleve');
  assert.equal(etat(1).code, 'sature');
  for (const t of [null, 0.5, 0.8, 1.2]) {
    assert.ok(etat(t).libelle.length > 0);
    assert.ok(etat(t).symbole.length > 0);
  }
  assert.notEqual(etat(0.5).symbole, etat(0.8).symbole);
  assert.notEqual(etat(0.8).symbole, etat(1.2).symbole);
});

test('normaliser une ligne réelle', () => {
  const u = normaliser(exemple.result.records[0]);
  assert.equal(u.permis, '51218980');
  assert.equal(u.fonctionnelles, 7);
  assert.equal(u.occupees, 8);
  assert.equal(u.plus24, 1);
  assert.equal(u.plus48, 0);
  assert.equal(u.etat.code, 'sature');
});

test('normaliser garde les installations sans information, avec des valeurs nulles', () => {
  const ligne = exemple.result.records.find((r) => r.Nombre_de_civieres_fonctionnelles.startsWith('pas'));
  const u = normaliser(ligne);
  assert.ok(u);
  assert.equal(u.fonctionnelles, null);
  assert.equal(u.taux, null);
  assert.equal(u.etat.code, 'inconnu');
});

test('normaliser rejette les lignes sans permis (totaux) et les valeurs non objets', () => {
  assert.equal(normaliser({ No_permis_installation: '', Nom_installation: 'Total' }), null);
  assert.equal(normaliser(null), null);
  assert.equal(normaliser('x'), null);
});

test('lireReponse valide la forme de la réponse', () => {
  assert.equal(lireReponse(exemple).length, exemple.result.records.length);
  assert.throws(() => lireReponse({ success: false }));
  assert.throws(() => lireReponse({ success: true, result: {} }));
  assert.throws(() => lireReponse(null));
});

test('chargerReleve utilise fetch et signale les erreurs HTTP', async () => {
  const ok = async () => ({ ok: true, json: async () => exemple });
  assert.equal((await chargerReleve(ok)).length, exemple.result.records.length);
  const ko = async () => ({ ok: false, status: 503 });
  await assert.rejects(chargerReleve(ko), /503/);
});

test('heureReleve prend la mise à jour la plus récente', () => {
  const h = heureReleve([{ miseAJour: '2026-12-08T11:50:00' }, { miseAJour: '2026-12-08T09:50:00' }, { miseAJour: null }]);
  assert.equal(h.heure, '11:50');
  assert.equal(heureReleve([{ miseAJour: 'n/d' }]), null);
});

test('maintenantAuQuebec et ageMinutes', () => {
  // 19 h 48 UTC le 8 décembre = 14 h 48 à Québec (heure normale de l'Est).
  assert.equal(maintenantAuQuebec(new Date('2026-12-08T19:48:00Z')), '2026-12-08T14:48');
  // En été : UTC−4.
  assert.equal(maintenantAuQuebec(new Date('2026-07-01T12:00:00Z')), '2026-07-01T08:00');
  assert.equal(ageMinutes('2026-12-08T11:50:00', '2026-12-08T14:48'), 178);
  assert.equal(ageMinutes('n/d', '2026-12-08T14:48'), null);
});

test('distanceKm : Montréal–Québec ≈ 233 km', () => {
  const d = distanceKm({ lat: 45.5017, lon: -73.5673 }, { lat: 46.8139, lon: -71.208 });
  assert.ok(d > 225 && d < 240, String(d));
  assert.equal(distanceKm({ lat: 46, lon: -71 }, { lat: 46, lon: -71 }), 0);
});

test('chaque installation du relevé exemple a des coordonnées au Québec', () => {
  for (const u of lireReponse(exemple)) {
    const l = installations[u.permis];
    assert.ok(l, `coordonnées manquantes : ${u.permis}`);
    assert.ok(l.lat > 44.9 && l.lat < 62.6 && l.lon > -79.8 && l.lon < -57.1, u.permis);
  }
});

test('enrichir, filtrer et trier', () => {
  const base = [
    { permis: '1', installation: 'B', etablissement: 'E1', taux: 0.5 },
    { permis: '2', installation: 'A', etablissement: 'E2', taux: 1.2 },
    { permis: '3', installation: 'C', etablissement: 'E1', taux: null },
  ];
  const lieux = { 1: { lat: 46, lon: -71 }, 2: { lat: 45.5, lon: -73.6 } };
  const liste = enrichir(base, lieux, { lat: 46, lon: -71.01 });
  assert.ok(liste[0].distance < 1);
  assert.equal(liste[2].distance, null);
  assert.equal(liste[2].coords, null);

  assert.deepEqual(trier(liste, 'distance').map((u) => u.permis), ['1', '2', '3']);
  assert.deepEqual(trier(liste, 'taux').map((u) => u.permis), ['1', '2', '3']);
  assert.deepEqual(trier(liste, 'nom').map((u) => u.permis), ['2', '1', '3']);

  assert.deepEqual(filtrer(liste, { etablissement: 'E1' }).map((u) => u.permis), ['1', '3']);
  assert.deepEqual(filtrer(liste, { rayonKm: 50 }).map((u) => u.permis), ['1']);
  // Sans position, le rayon ne retire rien.
  const sansPosition = enrichir(base, lieux, null);
  assert.equal(filtrer(sansPosition, { rayonKm: 50 }).length, 3);
  assert.deepEqual(etablissements(liste), ['E1', 'E2']);
});

test('formater', () => {
  assert.equal(formater.distance(3.456), '3,5 km');
  assert.equal(formater.distance(123.4), '123 km');
  assert.equal(formater.distance(null), null);
  assert.equal(formater.nombre(null), '—');
  assert.equal(formater.taux(null), '—');
});

test('liens d\'itinéraire', () => {
  const l = liensItineraire({ lat: 46.8, lon: -71.2 });
  assert.equal(l.google, 'https://www.google.com/maps/dir/?api=1&destination=46.8%2C-71.2');
  assert.equal(l.apple, 'https://maps.apple.com/?daddr=46.8%2C-71.2');
});

test('nomLisible', () => {
  assert.equal(nomLisible('HÔPITAL DE MATANE'), 'Hôpital de Matane');
  assert.equal(nomLisible("HÔPITAL DE L'ENFANT-JÉSUS"), "Hôpital de l'Enfant-Jésus");
  assert.equal(nomLisible('CHSLD ET HÔPITAL PAUL-GILBERT'), 'CHSLD et Hôpital Paul-Gilbert');
  assert.equal(nomLisible('LE CENTRE'), 'Le Centre');
  assert.equal(nomLisible(''), '');
});

test('recherche de ville locale et code postal', () => {
  assert.equal(cleVille('Sainte-Anne-des-Monts'), cleVille('ste anne des monts'));
  assert.equal(cleVille('Trois-Rivières'), 'trois rivieres');
  const p = positionVille('matane', installations);
  assert.ok(p && Math.abs(p.lat - 48.84) < 0.1);
  assert.equal(positionVille('Atlantide', installations), null);
  assert.equal(codePostal('g1v0a6'), 'G1V 0A6');
  assert.equal(codePostal('H3Z 2Y7'), 'H3Z 2Y7');
  assert.equal(codePostal('12345'), null);
  assert.equal(codePostal('D1A 1A1'), null);
});

test('repli par secteur postal (G5L : Rimouski)', () => {
  const { secteurs } = JSON.parse(readFileSync(new URL('../data/secteurs-postaux.json', import.meta.url), 'utf8'));
  const p = positionSecteur('g5l 5t1', secteurs);
  assert.equal(p.secteur, 'G5L');
  assert.ok(Math.abs(p.lat - 48.45) < 0.1 && Math.abs(p.lon + 68.52) < 0.15, JSON.stringify(p));
  assert.ok(positionSecteur('H3A1A1', secteurs));
  // Secteur sans installation M02, complété par RNCan (Québec, secteur ouest).
  const g2g = positionSecteur('g2g0j8', secteurs);
  assert.ok(g2g && Math.abs(g2g.lat - 46.8) < 0.1 && Math.abs(g2g.lon + 71.43) < 0.1, JSON.stringify(g2g));
  assert.ok(Object.keys(secteurs).length > 400);
  assert.equal(positionSecteur('Z9Z 9Z9', secteurs), null);
  assert.equal(positionSecteur('rimouski', secteurs), null);
});
