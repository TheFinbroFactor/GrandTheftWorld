# GTA Earth — Real-world open-world sandbox

A browser-playable prototype built for static hosting on GitHub Pages. It uses MapLibre GL JS and OpenFreeMap's OpenStreetMap-derived vector tiles to render real geography, plus OpenStreetMap search/POI data for nearby locations. Firebase Authentication (anonymous) and Cloud Firestore persistence are optional and can be enabled by adding your own web-app config.

This playable prototype focuses on exploration, a 3D third-person character, owned-vehicle transitions, shops, barbers, dealerships, check-ins, and delivery-style exploration activities. It does **not** implement weapons, assault, vehicle theft, or realistic police evasion. Those systems are intentionally outside this prototype. NPC crowds, traffic AI, live weather, and a real census-based population model are also not implemented yet.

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

No Node build step is required. The site loads MapLibre GL JS 6.20.0, Three.js 0.180.0, and Firebase browser modules from their CDNs. The original character GLB is included locally in `assets/` and is served with the project.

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
- Load the bundled, original GLB starter character into a Three.js custom layer that shares MapLibre's geographic 3D scene.
- Use camera-relative WASD/arrow movement, walk/sprint speed profiles, acceleration/deceleration, turning, jump/gravity, and crouching.
- Orbit the third-person camera with the mouse after clicking the map to capture the pointer; use the mouse wheel to change camera distance.
- Sample visible 3D building footprints to block character movement and pull the third-person camera forward when a building is in its path.
- Blend procedural idle, walk, run/sprint, jump, fall, landing, crouch/crouch-walk, and enter/exit vehicle poses on the named GLB body parts.
- Change the starter character's hair style at mapped barber locations.
- Spawn an owned car or bike from the garage, approach and press E to enter, and press E again to exit beside the parked vehicle.
- Scan a local area for mapped shops, food places, barbers, vehicle businesses, fuel stations, banks, and health/civic places.
- Open place cards, set a waypoint, check in, browse fictional in-game goods, or browse/buy fictional vehicles.
- Earn small in-game exploration rewards and complete waypoint activities.
- Manage a bag, garage, cash balance, appearance selection and basic stats.
- Toggle night lighting, a rain overlay, and the map style.
- Save locally; optionally save to Firestore after Firebase is configured.

### Stage 1 technical notes

- Character asset: `assets/citizen-starter.glb`, an original low-poly/stylised human model authored for this project. It has separate named body-part meshes and materials; no downloaded third-party model or animation pack is required.
- Controller: `src/character-controller.js`. It loads the GLB with Three.js `GLTFLoader`, shares MapLibre's WebGL context, performs geographic placement, camera follow, camera obstruction sampling, procedural pose blending, and simple owned-vehicle rendering.
- Movement and geographic save state: `src/main.js`. The selected latitude/longitude remains the source of truth; movement updates the same geographic position used by map POIs, waypoints, and saves.
- Model animation is procedural. There are no external animation clips in the GLB; see `STAGE-1-IMPLEMENTATION.md` for the exact coverage and limitations.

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
| W / A / S / D or arrows | Move relative to the camera |
| Shift | Sprint on foot |
| Space | Jump |
| C (hold) | Crouch / crouch-walk |
| Mouse (after clicking the map) | Rotate camera horizontally and vertically |
| Mouse wheel | Adjust camera distance |
| E | Enter/exit a nearby owned vehicle or interact with a nearby place |
| Map buttons | Change map style, lighting, weather overlay, or locate the browser device |
| Garage | View owned vehicles and spawn one nearby |
| Bag | View inventory and stats |

## Remaining engineering work

1. Add a licensed global elevation/terrain source and height-aware grounding so the character follows slopes, bridges, and elevated surfaces rather than the current sea-level ground plane.
2. Add robust world collision beyond rendered building footprints, including terrain, road furniture, trees, interiors, and vertical floors.
3. Replace the procedural pose system with a fully authored animation set (including dedicated turning and vehicle-specific enter/exit clips) and add model/animation LOD.
4. Add road-network-aware pathfinding and vehicle physics (with licensed routing/road data and provider caching).
5. Add a regional population data pipeline and a capped pedestrian simulation that does not confuse map activity with census population.
6. Add NPC/traffic behaviour on the road graph and client-side chunk/LOD management.
7. Add secure Cloud Functions for purchases, mission rewards, and profile validation.
8. Profile the game at multiple global locations and on a range of desktop GPUs, then tune frame time and memory use.

## Stage 1 verification

Run the included static smoke checks with Node.js 18 or later:

```bash
node tests/stage1-smoke.mjs
```

These checks validate source syntax/integration markers and the included GLB structure. They are not a replacement for launching the game in a desktop browser. Browser interaction, external CDN availability, map-tile rendering, GitHub Pages deployment, and Firebase cloud sync still require manual runtime verification. See `STAGE-1-IMPLEMENTATION.md` for the acceptance matrix and known limitations.

## Attribution and licensing

- MapLibre GL JS: https://maplibre.org/maplibre-gl-js/docs/
- Three.js (MIT): https://github.com/mrdoob/three.js/blob/dev/LICENSE
- OpenFreeMap: https://openfreemap.org/
- OpenStreetMap copyright and licence: https://www.openstreetmap.org/copyright
- Nominatim usage policy: https://operations.osmfoundation.org/policies/nominatim/
- Overpass API documentation and instance guidance: https://wiki.openstreetmap.org/wiki/Overpass_API
- Firebase web setup: https://firebase.google.com/docs/web/setup

Display OpenStreetMap attribution when using OSM-derived data. Check the relevant tile/geocoder/Overpass provider terms before public deployment; free community endpoints are not guaranteed production backends.
