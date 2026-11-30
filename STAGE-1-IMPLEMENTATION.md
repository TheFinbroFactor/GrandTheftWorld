# GTA Earth — Stage 1 implementation and verification

## Scope

This update extends the supplied MapLibre/Firebase GitHub Pages project. It does not replace the map, search, POI scanning, saved-location, waypoints, missions, garage, dealership, barber, or Firebase modules.

The existing project does not contain a Three.js scene, terrain-elevation provider, collision/physics engine, or spatially modelled vehicles. Stage 1 therefore adds a 3D character custom layer that shares MapLibre's geographic world and retains the existing map as the authoritative source for latitude/longitude.

## Implemented in this update

### Character and rendering

- Added `assets/citizen-starter.glb`, an original, stylised low-poly human character model authored for this project. It is approximately 110 KB and contains 80 nodes and 62 mesh entries.
- The model contains separate head, face, hair, neck, torso, arms, hands, legs, feet, jacket/shirt, trousers, and footwear geometry/materials.
- Added `src/character-controller.js`, which loads the GLB using Three.js `GLTFLoader` and renders it through a MapLibre custom 3D layer using MapLibre's WebGL context and projection matrix.
- Character coordinates are sourced from the currently selected/active geographic location. No gameplay coordinates are fixed to Auckland; Auckland remains the original project's default start location only.
- Added lighting and a lightweight contact-shadow marker. Full dynamic shadow-map rendering is not enabled in the shared context.
- Added locally served character model loading with loading/error status callbacks.

### Camera and controls

- Third-person camera follows behind the player using MapLibre's camera-from/to calculation API.
- Mouse look is activated by clicking the map to request pointer lock. Horizontal and vertical mouse movement orbit the camera; the wheel adjusts follow distance.
- Camera follow is damped, and a camera-to-player sample checks visible building footprints so the camera can be pulled closer before it intersects a mapped building.
- Movement is camera-relative and uses smoothed acceleration/deceleration, distinct walking/sprinting/crouching speeds, heading changes, jump impulse, and gravity.
- Controls: WASD/arrows move, Shift sprint, Space jump, hold C crouch, mouse look, wheel zoom, E interact/enter/exit.
- Opening a modal clears movement inputs and releases pointer lock to avoid stuck movement or a trapped cursor.

### Animation

- Added procedural, blended poses over the model's named body-part nodes for idle, walk, run/sprint, jump, fall, landing, crouch/crouch-walk, turning lean, entering/exiting a vehicle, and driving state.
- The GLB does not contain authored animation clips. These movements are procedural joint transforms, not motion-capture or externally sourced clips.
- Existing barber choices alter the starter model's hair geometry proportions/visibility.

### Vehicle integration

- Existing garage ownership remains the source of available vehicles.
- The garage can spawn an owned car or bike model at a nearby geographic location. Press E near it to enter; press E again to exit beside the parked location.
- Walking input is disabled during the enter/exit transition and while the transition timer is active. The camera adjusts for the driving view.
- Added simple generated 3D car/bike visuals because the source project did not include real vehicle models.
- Existing ownership and save structures remain in place; parked position and heading are stored in `worldVehicle` and migrated from older active-vehicle saves.

### Existing features retained

- MapLibre and OpenFreeMap styles, map search, selected starting position, browser geolocation, nearby OpenStreetMap places, place markers, waypoints, missions, shop/barber/dealership interactions, inventory, garage ownership, local saves, optional Firebase authentication/Firestore, and existing Firestore rules remain in the project.
- The character custom layer is re-attached after map-style changes.
- The original prototype's boundaries around weapons, assault, vehicle theft and realistic police evasion remain unchanged; no such systems were added.

## Files changed or added

- `index.html` — Three.js import map, updated movement HUD/control guide, removal of the old marker placeholder.
- `styles.css` — styling for movement state, interaction prompt, pointer lock and vehicle transitions.
- `src/main.js` — character controller integration, movement, camera input, building-footprint checks, vehicle transitions and parked-vehicle save state.
- `src/character-controller.js` — new Three.js/MapLibre renderer, character loading, pose animation, camera and simple vehicle visuals.
- `assets/citizen-starter.glb` — original bundled 3D human model.
- `tests/stage1-smoke.mjs` — static source/GLB smoke test.
- `README.md` — updated controls, architecture, limitations and deployment instructions.
- `STAGE-1-IMPLEMENTATION.md` — this implementation report and verification matrix.

## Dependencies and asset licensing

- MapLibre GL JS 6.20.0 remains loaded from the unpkg CDN.
- Three.js 0.180.0 and its `GLTFLoader` addon are loaded from the unpkg CDN through the import map. Three.js is MIT-licensed; see <https://github.com/mrdoob/three.js/blob/dev/LICENSE>.
- Firebase browser modules remain in the existing Firebase module and are only enabled after the user configures `config.js`.
- `citizen-starter.glb` is an original project asset created for this build. No external character model, animation pack, or texture pack was imported.
- No server-side runtime or build step was added. GitHub Pages continues to serve static files, including the bundled GLB.

## Known limitations / incomplete acceptance items

These are important and are not represented as completed features:

1. **Terrain grounding:** the existing map style does not provide a configured global elevation/DEM source. The character currently uses a sea-level/flat ground approximation. It will not correctly follow hills, bridges, tunnels, multi-level roads, or building floors everywhere.
2. **Collision coverage:** movement collision checks use currently rendered 3D building footprints. They do not provide a full physics world and do not reliably cover terrain, trees, poles, street furniture, building interiors, invisible/uncaptured buildings, or vertical floors. Tiles that have not loaded cannot provide collision features.
3. **Camera collision:** camera obstruction sampling uses rendered building footprints only; it is not a general terrain/geometry raycast.
4. **Animation quality:** animations are procedural joint poses rather than authored GLTF animation clips. Dedicated authored turning, landing, and vehicle entry/exit clips are not supplied. Foot sliding may occur at some speeds because no root-motion clip/foot-contact solver is present.
5. **Vehicle simulation:** vehicle models are simple generated visuals. Driving uses the project's existing geographic movement/speed approach, not rigid-body physics, steering geometry, suspension, road constraints, or traffic rules.
6. **Character customisation:** barber hair choices are supported, but full body/clothing/face customisation and saveable outfit combinations remain future work.
7. **Performance/LOD:** no full character LOD system, geometry batching pass, GPU profiler run, or broad hardware benchmark was completed.
8. **Runtime verification:** automated browser interaction and a live GitHub Pages deployment were not completed in this environment. External MapLibre/Three.js CDN loading, map tile access, Firebase cloud sync, mouse pointer-lock behaviour, and actual in-game visual quality must still be tested in a normal desktop browser.

## Verification results

| Check | Result | Detail |
|---|---|---|
| JavaScript parse | PASS | `node --check` completed for `src/main.js`, `src/character-controller.js`, `src/firebase.js`, and `src/osm.js`. |
| Static smoke test | PASS | `node tests/stage1-smoke.mjs` passed source integration markers and GLB header/node checks. |
| GLB binary structure | PASS | GLB 2.0 file header and JSON chunk parse successfully; 80 nodes and 62 meshes. |
| Model body-part nodes | PASS | The model contains named character root, head, spine, arms, legs, and feet nodes used by the controller. |
| Browser launch / rendering | NOT VERIFIED | Headless Chromium did not complete its launch/page-dump cycle before the execution timeout. This is an environment limitation, not a browser test pass. |
| Live map/CDN integration | NOT VERIFIED | Requires a normal browser with external network access. |
| Keyboard/mouse movement and camera | NOT VERIFIED | Static handlers are present; interactive behaviour must be verified in-browser. |
| Building/camera collisions | NOT VERIFIED | The collision query logic is present; actual behaviour depends on loaded map vector tiles and needs in-browser testing. |
| Vehicle entry/exit | NOT VERIFIED | Transition and save-state code is present; visual/interactive behaviour needs in-browser testing. |
| Chunk/style changes | PARTIAL | The layer reattaches on style reload; dynamic movement across tile boundaries has not been runtime-tested. |
| Firebase cloud saves | NOT VERIFIED | No Firebase project credentials were supplied/configured. Existing optional Firebase integration was preserved. |
| GitHub Pages deployment | NOT VERIFIED | The project remains static-hosting compatible by architecture, but no live deployment was performed. |

## Run the static checks

From the project root with Node.js 18 or later:

```bash
node tests/stage1-smoke.mjs
```

To run the project locally, serve the root folder over HTTP, for example:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`. A modern desktop browser and external access to the configured CDNs/map services are required. Configure Firebase separately only if cloud saves are needed.
