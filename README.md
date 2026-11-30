# GTA Earth — Real-world open-world sandbox

A browser-playable prototype built for static hosting on GitHub Pages. It uses MapLibre GL JS and OpenFreeMap's OpenStreetMap-derived vector tiles to render real geography, plus OpenStreetMap search/POI data for nearby locations. Firebase Authentication (anonymous) and Cloud Firestore persistence are optional and can be enabled by adding your own web-app config.

This first playable build focuses on exploration, legal vehicle ownership and driving, shops, barbers, dealerships, check-ins, and delivery-style exploration activities. It does **not** implement weapons, assault, vehicle theft, or realistic police evasion. Those systems are intentionally outside this prototype. NPC crowds, traffic AI, live weather, and a real census-based population model are also not implemented yet.

## Play locally

Because this project uses JavaScript modules, open it through a local static web server rather than `file://`.

For example, with Python installed:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000` in a modern desktop browser.

## Publish to GitHub Pages

1. Create a GitHub repository and upload the contents of this folder to its root.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Choose your default branch and `/ (root)`, then save.
5. Open the Pages URL after GitHub finishes publishing.

No Node build step is required. The site loads MapLibre and Firebase browser modules from their CDNs.

## Enable Firebase cloud saves

1. Create a Firebase project and register a **Web app** in the Firebase console.
2. Enable **Authentication → Sign-in method → Anonymous**.
3. Create a **Cloud Firestore** database.
4. Copy the Firebase web configuration into `config.js` (replace every `REPLACE_...` value). The browser config is expected to be public; do not put service-account credentials or private server keys here.
5. Publish the project again. The game will sign in anonymously and save each player's profile in `players/{uid}`.
6. Apply the rules in `firestore.rules` in the Firestore Rules editor.
7. Add your GitHub Pages origin (and localhost origin for development) to Firebase Authentication's authorized domains if required by your project settings.

The game falls back to `localStorage` if Firebase is not configured or is temporarily unavailable. Local saves stay in that browser and do not sync across devices.

**Important:** These starter rules protect player-to-player profile privacy, but they do not prevent a modified client from changing its own cash or stats. Before a public competitive launch, move rewards, purchases and other economy changes into trusted Cloud Functions and validate all writes server-side.

## What works in this build

- Start the game at one of the quick-start cities, search for a city/suburb/street/address, or use browser location permission.
- Load a real-world vector map and 3D building extrusions where OpenStreetMap coverage and tile attributes support them.
- Walk, sprint, and drive owned vehicles with WASD or arrow keys; use Shift to sprint and E to get in/out of your current vehicle.
- Scan a local area for mapped shops, food places, barbers, vehicle businesses, fuel stations, banks, and health/civic places.
- Open place cards, set a waypoint, check in, browse fictional in-game goods, change hairstyle, or browse/buy fictional vehicles.
- Earn small in-game exploration rewards and complete waypoint activities.
- Manage a bag, garage, cash balance, appearance selection and basic stats.
- Toggle night lighting, a rain overlay, and the map style.
- Save locally; optionally save to Firestore after Firebase is configured.

## Data providers and practical limits

- **Map rendering:** MapLibre GL JS + OpenFreeMap vector tiles. OpenStreetMap coverage varies by location; building heights and 3D detail are incomplete in some places.
- **Search:** the public Nominatim endpoint is used only after a user submits a search. It is throttled client-side and is not used for autocomplete. The Nominatim service is capacity-limited and its policy can change; for a public/high-traffic deployment, replace it with a geocoder you operate or a provider whose plan explicitly supports your traffic.
- **Nearby businesses:** nearby POIs come from public Overpass/OpenStreetMap data. Requests occur only when the user scans or starts a session, and the client caches results briefly. Public Overpass servers are shared community infrastructure and can be overloaded; do not turn this into continuous polling or a large public service without a dedicated data provider.
- **Business interactions:** the map location is real where mapped. Items, prices, vehicle stock, and barber styles are fictional gameplay content, not live inventory from the business.
- **Population:** the activity meter uses the amount of mapped POI data returned by the scan as a rough activity proxy. It is not a population count, does not infer the number of residents, and is not a WorldPop/census integration.
- **Google Earth:** this prototype does not scrape or embed Google Earth imagery. It uses openly documented map tooling and OpenStreetMap-derived data.

## Controls

| Control | Action |
|---|---|
| W / A / S / D or arrows | Move |
| Shift | Sprint on foot |
| E | Enter/exit an owned vehicle or interact when close to a place |
| Map buttons | Change map style, lighting, weather overlay, or locate the browser device |
| Garage | View and drive owned vehicles |
| Bag | View inventory and stats |

## Suggested next engineering phases

1. Add a proper 3D character controller and animation rig instead of the map-anchored avatar.
2. Add road-network-aware pathfinding and vehicle physics (with licensed routing/road data and provider caching).
3. Add a regional population data pipeline and a capped pedestrian simulation that does not confuse map activity with census population.
4. Add NPC/traffic behaviour on the road graph and client-side chunk/LOD management.
5. Add secure Cloud Functions for purchases, mission rewards, and profile validation.
6. Add an opt-in weather provider and stronger location-specific lighting/terrain.
7. Profile performance at several real locations, including low-density and rural areas, before raising active-world limits.

## Attribution and licensing

- MapLibre GL JS: https://maplibre.org/maplibre-gl-js/docs/
- OpenFreeMap: https://openfreemap.org/
- OpenStreetMap copyright and licence: https://www.openstreetmap.org/copyright
- Nominatim usage policy: https://operations.osmfoundation.org/policies/nominatim/
- Overpass API documentation and instance guidance: https://wiki.openstreetmap.org/wiki/Overpass_API
- Firebase web setup: https://firebase.google.com/docs/web/setup

Display OpenStreetMap attribution when using OSM-derived data. Check the relevant tile/geocoder/Overpass provider terms before public deployment; free community endpoints are not guaranteed production backends.
