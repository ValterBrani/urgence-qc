# Urgences du Québec

Page web statique qui montre l'achalandage des salles d'urgence du Québec et aide à trouver une urgence moins pleine près de soi. **Site non officiel.**

> En cas d'urgence, composez le **911**. Pour un conseil santé, appelez **Info-Santé 811**.
> Le taux d'occupation des civières ne dit pas le temps d'attente.

## Fonctionnement

- Les données sont lues directement dans le navigateur par l'API de Données Québec (CKAN `datastore_search`), ressource « Fichier horaire des données de la situation à l'urgence » (`a9272cc9-8234-40d1-9806-9f6b4c75c20d`). L'API ne garde que le dernier relevé.
- Taux d'occupation = civières occupées ÷ civières fonctionnelles. Il peut dépasser 100 %.
- États, affichés en texte, en symbole et en couleur : **● Faible** (moins de 75 %), **◆ Élevé** (75 % à 99 %), **▲ Saturé** (100 % ou plus), **? Inconnu** (pas d'information).
- Les coordonnées viennent de `data/installations.json` (voir plus bas). La distance est à vol d'oiseau.
- Rafraîchissement automatique toutes les 10 minutes quand la page est visible. Un avertissement s'affiche quand le relevé a plus de 2 heures.
- La carte (Leaflet 1.9.4, avec empreinte SRI) n'est chargée qu'au clic sur « Afficher la carte ».
- La recherche d'une ville connue (où il y a une urgence) se fait sans réseau. Les autres villes et les codes postaux sont envoyés à Nominatim (OpenStreetMap), au plus une requête par seconde, seulement au clic sur « Chercher ».
- Nominatim ne connaît qu'une partie des codes postaux canadiens. S'il ne trouve pas le code, la page utilise une position approximative du secteur postal (3 premiers caractères, `data/secteurs-postaux.json`, 417 secteurs du Québec). Elle vient de la médiane des installations du fichier M02, ou à défaut du [service de géolocalisation de Ressources naturelles Canada](https://geogratis.gc.ca/site/fra/geoloc) (`scripts/secteurs-rncan.json`, à régénérer avec `node scripts/telecharger-secteurs-rncan.mjs`).

## Structure

| Chemin | Rôle |
| --- | --- |
| `index.html`, `css/`, `js/` | La page (HTML, modules ES, CSS, sans étape de compilation) |
| `js/donnees.js` | Module de données (fonctions pures, testées) |
| `js/carte.js` | Carte Leaflet, chargée à la demande |
| `data/installations.json` | `No_permis_installation` → nom, adresse, ville, lat, lon |
| `data/secteurs-postaux.json` | Secteur postal (ex. `G5L`) → position approximative |
| `scripts/construire-installations.mjs` | Script qui fabrique les deux fichiers de `data/` |
| `scripts/correspondances.json` | Correspondances vérifiées à la main |
| `tests/` | Tests `node --test` et un relevé réel pour les tests |

Seuls `index.html`, `css/`, `js/`, `data/` et `LICENSE` sont publiés sur Pages.

## Tester en local

```sh
python3 -m http.server 8000
```

Puis ouvrir <http://localhost:8000/>. La géolocalisation fonctionne sur `localhost`.

Tests du module de données (Node 20 ou plus, aucune dépendance) :

```sh
node --test
```

## Activer GitHub Pages

1. Dans le dépôt : **Settings → Pages → Build and deployment → Source : « GitHub Actions »**.
2. Chaque push sur `main` lance `.github/workflows/pages.yml` : tests, puis publication. Les PR lancent seulement les tests.

## Mettre à jour les coordonnées

Les coordonnées viennent du jeu officiel « [Fichiers cartographiques M02 des installations et établissements](https://www.donneesquebec.ca/recherche/dataset/fichiers-cartographiques-m02-des-installations-et-etablissements) » (mis à jour deux fois par an).

1. Télécharger la ressource CSV « Liste des installations ».
2. Enregistrer le relevé des urgences depuis le navigateur : ouvrir l'adresse de l'API (`https://www.donneesquebec.ca/recherche/api/3/action/datastore_search?resource_id=a9272cc9-8234-40d1-9806-9f6b4c75c20d&limit=500`) et enregistrer `result.records` dans un fichier JSON.
3. Lancer :

   ```sh
   node scripts/construire-installations.mjs installationscsv.csv urgences.json
   ```

Le script associe d'abord le numéro de permis (`INSTAL_COD`). Certains permis ont été renumérotés dans M02 : il cherche alors dans `scripts/correspondances.json`, puis un nom identique parmi les installations qui ont une mission CHSGS. Il affiche les installations restées sans coordonnées. Elles restent dans la liste, sans distance. Ajoutez une correspondance vérifiée à la main pour chacune.

Au 2026-12-08 : 120 installations sur 120 ont des coordonnées (92 par permis, 25 par nom, 3 à la main).

## Sources et licences

- Données : ministère de la Santé et des Services sociaux, via [Données Québec](https://www.donneesquebec.ca/recherche/dataset/fichier-horaire-des-donnees-de-la-situation-a-l-urgence), licence [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.fr).
- Fond de carte © [contributeurs d'OpenStreetMap](https://www.openstreetmap.org/copyright). Géocodage : [Nominatim](https://nominatim.org/).
- Centres des secteurs postaux sans installation : Ressources naturelles Canada, service de géolocalisation.
- Code : licence MIT, © Nedim Šačić.
