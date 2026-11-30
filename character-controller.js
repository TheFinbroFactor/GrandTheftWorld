import * as maplibregl from "maplibre-gl";
import { searchLocations, getNearbyPlaces, distanceMeters } from "./osm.js";
import { connectFirebase, loadCloudProfile, saveCloudProfile } from "./firebase.js";
import { CharacterController } from "./character-controller.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const DEFAULT_LOCATION = { lat: -36.8485, lon: 174.7633, name: "Auckland, New Zealand" };
const SAVE_KEY = "gta-earth-save-v1";
const CATALOG = [
  { id: "city-bike", name: "City Bike", type: "bike", price: 180, speed: 24, description: "Easy to park. Great for short trips.", icon: "🚲" },
  { id: "compact", name: "Metro Compact", type: "car", price: 950, speed: 78, description: "A small everyday runabout.", icon: "🚙" },
  { id: "electric", name: "Volt E-Sedan", type: "car", price: 2400, speed: 105, description: "Quiet, quick and fully electric.", icon: "🚗" },
  { id: "tourer", name: "Coastline Tourer", type: "car", price: 3900, speed: 120, description: "Comfortable for longer journeys.", icon: "🚘" }
];
const ITEMS = [
  { id: "water", name: "Bottled water", price: 4, icon: "💧" },
  { id: "snack", name: "Snack pack", price: 7, icon: "🥨" },
  { id: "hoodie", name: "Street hoodie", price: 38, icon: "🧥" },
  { id: "cap", name: "Everyday cap", price: 16, icon: "🧢" }
];
const FOOD_ITEMS = [
  { id: "water", name: "Bottled water", price: 4, icon: "💧" },
  { id: "coffee", name: "Coffee", price: 6, icon: "☕" },
  { id: "sandwich", name: "Toasted sandwich", price: 12, icon: "🥪" },
  { id: "meal", name: "Meal combo", price: 19, icon: "🍔" }
];
const CLOTHING_ITEMS = [
  { id: "hoodie", name: "Street hoodie", price: 38, icon: "🧥" },
  { id: "cap", name: "Everyday cap", price: 16, icon: "🧢" },
  { id: "jacket", name: "Light jacket", price: 54, icon: "🧥" }
];
const ALL_ITEMS = [...ITEMS, ...FOOD_ITEMS, ...CLOTHING_ITEMS];

let map;
let characterController;
let missionMarker;
let placeMarkers = [];
let currentLocation = { ...DEFAULT_LOCATION };
let state = {
  cash: 750,
  inventory: [{ id: "water", name: "Bottled water", quantity: 1, icon: "💧" }],
  vehicles: [],
  activeVehicle: null,
  worldVehicle: null,
  location: { ...DEFAULT_LOCATION },
  appearance: { hair: "Default" },
  stats: { distanceKm: 0, placesVisited: 0, deliveries: 0 },
  mission: null,
  started: false
};
let keys = new Set();
let lastFrame = 0;
let saveTimer = null;
let cloudEnabled = false;
let gameMinutes = 8 * 60;
let weather = "clear";
let isNight = false;
let mapStyle = "liberty";
let selectedPlace = null;
let lastActivityScan = null;
let autosaveAccumulator = 0;
let movementAccumulator = 0;
let velocityEast = 0;
let velocityNorth = 0;
let playerHeading = 0;
let verticalOffset = 0;
let verticalVelocity = 0;
let playerGrounded = true;
let vehicleTransition = false;
let cameraFollowAt = 0;
let interactionRefresh = 0;
let currentMovementState = "idle";

function toast(message, tone = "info") {
  const node = document.createElement("div");
  node.className = `toast ${tone}`;
  node.textContent = message;
  $("#toast-stack").append(node);
  requestAnimationFrame(() => node.classList.add("show"));
  setTimeout(() => {
    node.classList.remove("show");
    setTimeout(() => node.remove(), 250);
  }, 3000);
}

function money(value) {
  return `$${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value)}`;
}

function formatClock(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = Math.floor(totalMinutes % 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function updateHUD() {
  $("#cash-value").textContent = money(state.cash);
  $("#game-clock").textContent = formatClock(gameMinutes);
  $("#mode-value").textContent = state.activeVehicle ? state.activeVehicle.name.toUpperCase() : "ON FOOT";
  $("#district-name").textContent = currentLocation.name.split(",")[0] || "Earth";
  $("#district-subtitle").textContent = state.activeVehicle ? "Cruising the neighbourhood" : "Explore the real streets around you";
  $("#coordinates-readout").textContent = `${currentLocation.lat.toFixed(5)}°, ${currentLocation.lon.toFixed(5)}°`;
  $("#location-readout").textContent = currentLocation.name.toUpperCase();
  $("#speed-value").textContent = Math.round(currentSpeed * 3.6);
  $("#activity-value").textContent = lastActivityScan ? `${lastActivityScan.label}` : "NOT SCANNED";
  $("#activity-bar").style.width = lastActivityScan ? `${lastActivityScan.score}%` : "0%";
  $("#movement-state").textContent = currentMovementState.toUpperCase();
}

let currentSpeed = 0;

function persistLocal() {
  const payload = {
    cash: state.cash,
    inventory: state.inventory,
    vehicles: state.vehicles,
    activeVehicle: state.activeVehicle,
    worldVehicle: state.worldVehicle,
    location: currentLocation,
    appearance: state.appearance,
    stats: state.stats,
    mission: state.mission,
    gameMinutes,
    savedAt: Date.now()
  };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(payload)); } catch (error) { console.warn("Local save unavailable", error); }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (!cloudEnabled) return;
    $("#save-status").textContent = "SYNCING…";
    const saved = await saveCloudProfile(payload);
    $("#save-status").textContent = saved ? "CLOUD SYNCED" : "SYNC ISSUE";
  }, 900);
}

function applySave(payload) {
  if (!payload || typeof payload !== "object") return;
  if (Number.isFinite(payload.cash)) state.cash = Math.max(0, payload.cash);
  if (Array.isArray(payload.inventory)) state.inventory = payload.inventory;
  if (Array.isArray(payload.vehicles)) state.vehicles = payload.vehicles;
  if (payload.worldVehicle && state.vehicles.some((v) => v.id === payload.worldVehicle.id) && Number.isFinite(payload.worldVehicle.lat) && Number.isFinite(payload.worldVehicle.lon)) {
    state.worldVehicle = { ...payload.worldVehicle };
  }
  if (payload.activeVehicle && state.vehicles.some((v) => v.id === payload.activeVehicle.id)) {
    state.activeVehicle = payload.activeVehicle;
    if (!state.worldVehicle) state.worldVehicle = { ...payload.activeVehicle, lat: currentLocation.lat, lon: currentLocation.lon, heading: 0 };
  }
  if (payload.location && Number.isFinite(payload.location.lat) && Number.isFinite(payload.location.lon)) {
    currentLocation = { ...payload.location };
    state.location = { ...payload.location };
  }
  // Migrate older saves that selected a vehicle but did not store a parked world position.
  if (state.activeVehicle && state.worldVehicle && !payload.worldVehicle) {
    state.worldVehicle.lat = currentLocation.lat;
    state.worldVehicle.lon = currentLocation.lon;
  }
  if (payload.appearance) state.appearance = payload.appearance;
  if (payload.stats) state.stats = { ...state.stats, ...payload.stats };
  if (payload.mission && payload.mission.target) state.mission = payload.mission;
  if (Number.isFinite(payload.gameMinutes)) gameMinutes = payload.gameMinutes;
  updateHUD();
}

function initMap() {
  map = new maplibregl.Map({
    container: "map",
    style: `https://tiles.openfreemap.org/styles/${mapStyle}`,
    center: [currentLocation.lon, currentLocation.lat],
    zoom: 16.7,
    pitch: 58,
    bearing: 0,
    maxPitch: 78,
    minZoom: 2,
    maxZoom: 19.5,
    cooperativeGestures: true,
    attributionControl: { compact: true }
  });
  map.on("load", () => {
    add3DBuildings();
    attachCharacterLayer();
    if (state.mission?.target) drawMissionMarker();
    map.resize();
    setTimeout(() => map.easeTo({ zoom: 17.3, pitch: 62, duration: 1000 }), 450);
  });
  map.on("click", (event) => {
    if (!$("#start-overlay").classList.contains("hidden")) {
      startAt({ lat: event.lngLat.lat, lon: event.lngLat.lng, name: "Custom map pin" });
    }
  });
  map.on("error", (event) => {
    if (event?.error) console.warn("Map tile/style issue:", event.error.message || event.error);
  });
}

function attachCharacterLayer() {
  if (!characterController) {
    characterController = new CharacterController({
      map,
      maplibregl,
      collisionTest: (lon, lat) => buildingCollisionAt(lon, lat),
      onStatus: ({ state: status, message }) => {
        if (status === "error") {
          console.warn(message);
          toast(`${message}. Check the deployment assets and refresh.`, "error");
        } else if (message === "3D character ready") {
          toast("3D character loaded.", "success");
        }
      }
    });
  }
  if (!map.getLayer(characterController.id)) {
    const layers = map.getStyle()?.layers || [];
    const labelLayer = layers.find((layer) => layer.type === "symbol" && layer.layout?.["text-field"]);
    map.addLayer(characterController.getCustomLayer(), labelLayer?.id);
  }
  characterController.setLocation(currentLocation);
  characterController.applyHairStyle(state.appearance.hair);
  if (state.worldVehicle && !characterController.vehicleRoot) {
    characterController.setVehicle(state.worldVehicle, state.worldVehicle, state.worldVehicle.heading || 0);
  }
}

function add3DBuildings() {
  try {
    const sources = map.getStyle().sources || {};
    const sourceId = Object.keys(sources).find((id) => id.toLowerCase().includes("openfreemap") || sources[id]?.url?.includes("openfreemap.org/planet"));
    if (!sourceId || map.getLayer("earth-3d-buildings")) return;
    const layers = map.getStyle().layers || [];
    const labelLayer = layers.find((layer) => layer.type === "symbol" && layer.layout?.["text-field"]);
    map.addLayer({
      id: "earth-3d-buildings",
      source: sourceId,
      "source-layer": "building",
      type: "fill-extrusion",
      minzoom: 14.6,
      filter: ["!=", ["get", "hide_3d"], true],
      paint: {
        "fill-extrusion-color": ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 0], 0, "#a6b1b8", 80, "#758796", 220, "#536e83"],
        "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 14.5, 0, 16, ["coalesce", ["get", "render_height"], ["get", "height"], 8]],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], ["get", "min_height"], 0],
        "fill-extrusion-opacity": 0.88
      }
    }, labelLayer?.id);
  } catch (error) {
    console.warn("3D building layer could not be added; the base map will still work.", error);
  }
}

function startAt(location) {
  currentLocation = { lat: Number(location.lat), lon: Number(location.lon), name: location.name || "Selected location" };
  state.location = { ...currentLocation };
  if (state.activeVehicle && state.worldVehicle) {
    state.worldVehicle.lat = currentLocation.lat;
    state.worldVehicle.lon = currentLocation.lon;
    state.worldVehicle.heading = playerHeading;
  }
  characterController?.setLocation(currentLocation);
  if (map) map.flyTo({ center: [currentLocation.lon, currentLocation.lat], zoom: 17.2, pitch: 62, duration: 1300 });
  cameraFollowAt = Date.now() + 1450;
  if (state.mission && distanceMeters(currentLocation.lat, currentLocation.lon, state.mission.target.lat, state.mission.target.lon) > 200000) {
    state.mission = null;
    if (missionMarker) { missionMarker.remove(); missionMarker = null; }
  }
  state.started = true;
  document.body.classList.add("game-started");
  $("#start-overlay").classList.add("hidden");
  map?.dragPan.disable();
  map?.dragRotate.disable();
  map?.scrollZoom.disable();
  map?.doubleClickZoom.disable();
  map?.keyboard.disable();
  setupGameCameraInput();
  updateHUD();
  persistLocal();
  scanNearbyPlaces(false);
  toast(`World loaded: ${currentLocation.name}`, "success");
}

function offsetLocation(origin, dxEast, dyNorth) {
  const latitude = origin.lat + dyNorth / 111320;
  const metersPerDegreeLongitude = Math.max(1, 111320 * Math.cos(origin.lat * Math.PI / 180));
  const longitude = origin.lon + dxEast / metersPerDegreeLongitude;
  return {
    lat: Math.max(-85, Math.min(85, latitude)),
    lon: ((longitude + 540) % 360) - 180,
    name: origin.name || currentLocation.name
  };
}

function buildingCollisionAt(lon, lat) {
  if (!map || !map.getLayer("earth-3d-buildings") || !map.isStyleLoaded()) return false;
  try {
    const point = map.project([lon, lat]);
    const features = map.queryRenderedFeatures(point, { layers: ["earth-3d-buildings"] });
    return features.some((feature) => feature.geometry?.type === "Polygon" || feature.geometry?.type === "MultiPolygon");
  } catch (error) {
    return false;
  }
}

function canOccupyLocation(location, radius = 0.38) {
  if (Math.abs(location.lat) >= 85) return false;
  const offsets = [
    [0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius],
    [radius * 0.7, radius * 0.7], [-radius * 0.7, radius * 0.7],
    [radius * 0.7, -radius * 0.7], [-radius * 0.7, -radius * 0.7]
  ];
  const buildingBlocked = offsets.some(([east, north]) => {
    const sample = offsetLocation(location, east, north);
    return buildingCollisionAt(sample.lon, sample.lat);
  });
  if (buildingBlocked) return false;
  if (state.worldVehicle && !state.activeVehicle) {
    const vehicleRadius = state.worldVehicle.type === "bike" ? 0.58 : 1.55;
    if (distanceMeters(location.lat, location.lon, state.worldVehicle.lat, state.worldVehicle.lon) < vehicleRadius + radius) return false;
  }
  return true;
}

function movePlayer(dxEast, dyNorth) {
  if (!Number.isFinite(dxEast) || !Number.isFinite(dyNorth)) return false;
  const radius = state.activeVehicle ? 1.05 : 0.38;
  let next = offsetLocation(currentLocation, dxEast, dyNorth);
  if (!canOccupyLocation(next, radius)) {
    const eastOnly = offsetLocation(currentLocation, dxEast, 0);
    const northOnly = offsetLocation(currentLocation, 0, dyNorth);
    if (canOccupyLocation(eastOnly, radius)) next = eastOnly;
    else if (canOccupyLocation(northOnly, radius)) next = northOnly;
    else return false;
  }
  const longitudeDelta = Math.atan2(
    Math.sin((next.lon - currentLocation.lon) * Math.PI / 180),
    Math.cos((next.lon - currentLocation.lon) * Math.PI / 180)
  ) * 180 / Math.PI;
  const movedEast = longitudeDelta * 111320 * Math.cos(currentLocation.lat * Math.PI / 180);
  const movedNorth = (next.lat - currentLocation.lat) * 111320;
  if (Math.hypot(movedEast, movedNorth) < 0.001) return false;
  currentLocation = { ...next, name: state.location?.name || currentLocation.name };
  if (state.activeVehicle && state.worldVehicle) {
    state.worldVehicle.lat = currentLocation.lat;
    state.worldVehicle.lon = currentLocation.lon;
    state.worldVehicle.heading = playerHeading;
  }
  state.stats.distanceKm += Math.hypot(movedEast, movedNorth) / 1000;
  state.location = { ...currentLocation };
  return true;
}

function approach(current, target, rate, delta) {
  return current + (target - current) * Math.min(1, rate * delta);
}

function lerpAngle(from, to, amount) {
  const difference = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + difference * amount;
}

function updateInteractionPrompt() {
  const prompt = $("#interaction-prompt");
  if (!prompt || !state.started) return;
  if (vehicleTransition) prompt.textContent = "VEHICLE TRANSITION…";
  else if (state.activeVehicle) prompt.textContent = "E · EXIT VEHICLE";
  else if (state.worldVehicle && distanceMeters(currentLocation.lat, currentLocation.lon, state.worldVehicle.lat, state.worldVehicle.lon) <= 4.2) {
    prompt.textContent = `E · ENTER ${String(state.worldVehicle.name || "VEHICLE").toUpperCase()}`;
  } else {
    const nearest = lastPlaces.map((place) => ({ place, distance: distanceMeters(currentLocation.lat, currentLocation.lon, place.lat, place.lon) }))
      .sort((a, b) => a.distance - b.distance)[0];
    if (nearest && nearest.distance <= 65) prompt.textContent = `E · INTERACT · ${nearest.place.name.toUpperCase().slice(0, 25)}`;
    else if (document.pointerLockElement !== map?.getCanvas()) prompt.textContent = "CLICK WORLD TO LOOK · WHEEL TO ZOOM";
    else prompt.textContent = "MOUSE LOOK · SPACE JUMP · C CROUCH";
  }
}

function setupGameCameraInput() {
  const canvas = map?.getCanvas();
  if (!canvas || canvas.dataset.gameCameraBound === "true") return;
  canvas.dataset.gameCameraBound = "true";
  canvas.addEventListener("click", () => {
    if (!state.started || document.body.classList.contains("modal-open") || vehicleTransition) return;
    if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
      try { const result = canvas.requestPointerLock(); result?.catch?.(() => {}); } catch (error) { console.warn("Pointer lock was not available.", error); }
    }
  });
  canvas.addEventListener("wheel", (event) => {
    if (!state.started || !characterController) return;
    event.preventDefault();
    characterController.adjustCameraDistance(Math.sign(event.deltaY) * 0.55);
  }, { passive: false });
  document.addEventListener("pointerlockchange", () => {
    document.body.classList.toggle("pointer-locked", document.pointerLockElement === canvas);
    updateInteractionPrompt();
  });
  document.addEventListener("mousemove", (event) => {
    if (document.pointerLockElement !== canvas || !characterController) return;
    characterController.cameraYaw += event.movementX * 0.0024;
    characterController.setCameraPitch(event.movementY * 0.0015);
  });
  document.addEventListener("pointerlockerror", () => toast("Mouse capture was blocked by the browser. Click the map again to retry.", "error"));
}

function frame(timestamp) {
  const delta = Math.min(0.05, (timestamp - (lastFrame || timestamp)) / 1000);
  lastFrame = timestamp;
  const paused = document.body.classList.contains("modal-open") || vehicleTransition;
  const driving = Boolean(state.activeVehicle);
  const crouching = keys.has("c") && !driving;
  const sprinting = keys.has("shift") && !crouching && !driving;

  if (state.started && !paused) {
    let inputX = 0;
    let inputY = 0;
    if (keys.has("a") || keys.has("arrowleft")) inputX -= 1;
    if (keys.has("d") || keys.has("arrowright")) inputX += 1;
    if (keys.has("w") || keys.has("arrowup")) inputY += 1;
    if (keys.has("s") || keys.has("arrowdown")) inputY -= 1;
    const inputMagnitude = Math.hypot(inputX, inputY);
    if (inputMagnitude > 1) { inputX /= inputMagnitude; inputY /= inputMagnitude; }

    const cameraYaw = characterController?.cameraYaw || 0;
    const forwardEast = Math.sin(cameraYaw);
    const forwardNorth = Math.cos(cameraYaw);
    const rightEast = Math.cos(cameraYaw);
    const rightNorth = -Math.sin(cameraYaw);
    const desiredEast = rightEast * inputX + forwardEast * inputY;
    const desiredNorth = rightNorth * inputX + forwardNorth * inputY;
    const hasInput = inputMagnitude > 0.01;
    const maxSpeed = driving ? (Number(state.activeVehicle.speed) || 45) / 3.6 : crouching ? 1.05 : sprinting ? 4.75 : 2.15;
    const targetEast = desiredEast * maxSpeed;
    const targetNorth = desiredNorth * maxSpeed;
    const response = hasInput ? (driving ? 3.8 : 11.5) : (driving ? 5.2 : 13.5);
    velocityEast = approach(velocityEast, targetEast, response, delta);
    velocityNorth = approach(velocityNorth, targetNorth, response, delta);

    if (hasInput) {
      const targetHeading = Math.atan2(desiredEast, desiredNorth);
      playerHeading = lerpAngle(playerHeading, targetHeading, Math.min(1, delta * (driving ? 5.5 : 10.5)));
    }

    const didMove = Math.abs(velocityEast) + Math.abs(velocityNorth) > 0.012
      ? movePlayer(velocityEast * delta, velocityNorth * delta)
      : false;
    if (!didMove && hasInput && currentSpeed > 0.1) {
      velocityEast *= 0.18;
      velocityNorth *= 0.18;
    }
    currentSpeed = Math.hypot(velocityEast, velocityNorth);

    if (!driving && !playerGrounded) {
      verticalVelocity -= 16.5 * delta;
      verticalOffset += verticalVelocity * delta;
      if (verticalOffset <= 0) {
        verticalOffset = 0;
        verticalVelocity = 0;
        playerGrounded = true;
      }
    }
    if (driving) {
      verticalOffset = 0;
      verticalVelocity = 0;
      playerGrounded = true;
    }
    if (didMove) updateMissionProgress();
  } else if (!state.started || paused) {
    velocityEast = 0;
    velocityNorth = 0;
    currentSpeed = 0;
  }

  if (!paused) gameMinutes = (gameMinutes + delta * 0.55) % (24 * 60);
  syncTimeOfDay();
  $("#game-clock").textContent = formatClock(gameMinutes);
  if (state.started && !paused) {
    autosaveAccumulator += delta;
    if (autosaveAccumulator >= 30) { persistLocal(); autosaveAccumulator = 0; }
  }
  currentMovementState = characterController?.currentState || (driving ? "driving" : "idle");
  characterController?.update(delta, {
    location: currentLocation,
    heading: playerHeading,
    speed: currentSpeed,
    sprinting,
    crouching,
    grounded: playerGrounded,
    verticalVelocity,
    verticalOffset,
    isDriving: driving,
    vehicle: state.worldVehicle,
    followCamera: state.started && !paused && Date.now() >= cameraFollowAt
  });
  $("#speed-value").textContent = Math.round(currentSpeed * 3.6);
  interactionRefresh += delta;
  if (interactionRefresh >= 0.12) {
    updateInteractionPrompt();
    interactionRefresh = 0;
  }
  requestAnimationFrame(frame);
}

function setMovementKey(event, isDown) {
  if (document.body.classList.contains("modal-open") || vehicleTransition) return;
  let key = event.code === "Space" ? "space" : event.key.toLowerCase();
  const accepted = ["w", "a", "s", "d", "arrowup", "arrowleft", "arrowdown", "arrowright", "shift", "space", "c"];
  if (!accepted.includes(key)) return;
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
  event.preventDefault();
  if (isDown) {
    keys.add(key);
    if (key === "space" && !event.repeat && !state.activeVehicle && state.started && playerGrounded) {
      verticalVelocity = 5.35;
      playerGrounded = false;
    }
  } else {
    keys.delete(key);
  }
}

async function scanNearbyPlaces(showToast = true) {
  if (!state.started) return;
  const button = $("#refresh-places");
  button.disabled = true;
  button.textContent = "SCANNING…";
  try {
    const places = await getNearbyPlaces(currentLocation.lat, currentLocation.lon);
    renderPlaces(places);
    const score = Math.min(100, Math.round((places.length / 34) * 100));
    lastActivityScan = { score, label: score > 72 ? "BUSY" : score > 35 ? "ACTIVE" : score > 0 ? "QUIET" : "LOW DATA" };
    updateHUD();
    if (showToast) toast(`${places.length} real-world places found nearby.`, "success");
  } catch (error) {
    console.warn(error);
    if (showToast) toast(error.message || "Could not load nearby places right now.", "error");
  } finally {
    button.disabled = false;
    button.textContent = "SCAN AREA ↻";
  }
}

function renderPlaces(places) {
  placeMarkers.forEach((marker) => marker.remove());
  placeMarkers = [];
  const list = $("#places-list");
  list.replaceChildren();
  if (!places.length) {
    list.innerHTML = '<div class="empty-state"><span class="empty-icon">⌖</span><span>No mapped businesses were found in this scan. Try a denser area or scan again later.</span></div>';
    return;
  }
  places.slice(0, 24).forEach((place) => {
    const markerEl = document.createElement("button");
    markerEl.className = `place-pin ${place.category}`;
    markerEl.type = "button";
    markerEl.innerHTML = `<span>${escapeHTML(place.icon)}</span>`;
    markerEl.title = place.name;
    markerEl.addEventListener("click", () => selectPlace(place));
    const marker = new maplibregl.Marker({ element: markerEl, anchor: "bottom" }).setLngLat([place.lon, place.lat]).addTo(map);
    placeMarkers.push(marker);

    const row = document.createElement("button");
    row.className = "place-row";
    row.type = "button";
    const distance = Math.round(distanceMeters(currentLocation.lat, currentLocation.lon, place.lat, place.lon));
    row.innerHTML = `<span class="place-row-icon">${escapeHTML(place.icon)}</span><span class="place-row-copy"><strong>${escapeHTML(place.name)}</strong><small>${escapeHTML(place.categoryLabel)} · ${distance} m</small></span><span class="place-arrow">↗</span>`;
    row.addEventListener("click", () => selectPlace(place));
    list.append(row);
  });
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
}

function selectPlace(place) {
  selectedPlace = place;
  // Let the map move to the selected POI before the player camera resumes.
  cameraFollowAt = Date.now() + 1050;
  map.flyTo({ center: [place.lon, place.lat], zoom: 18, pitch: 65, duration: 800 });
  showPlaceModal(place);
}

function openModal(title, eyebrow, html) {
  keys.clear();
  velocityEast = 0;
  velocityNorth = 0;
  currentSpeed = 0;
  if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
  $("#modal-title").textContent = title;
  $("#modal-eyebrow").textContent = eyebrow;
  $("#modal-body").innerHTML = html;
  $("#modal-backdrop").hidden = false;
  document.body.classList.add("modal-open");
}

function closeModal() {
  keys.clear();
  $("#modal-backdrop").hidden = true;
  document.body.classList.remove("modal-open");
}

function showPlaceModal(place) {
  const distance = Math.round(distanceMeters(currentLocation.lat, currentLocation.lon, place.lat, place.lon));
  const details = [place.categoryLabel, place.address, distance ? `${distance} metres away` : "Nearby"].filter(Boolean).join(" · ");
  let safeWebsite = null;
  try {
    const candidate = new URL(place.website);
    if (candidate.protocol === "https:" || candidate.protocol === "http:") safeWebsite = candidate.href;
  } catch { /* Ignore malformed OSM website tags. */ }
  let actions = "";
  const canInteract = distance <= 55;
  if (canInteract) {
    if (["shop", "clothing", "food"].includes(place.category)) actions = '<button class="modal-action primary" data-action="shop">BROWSE PRODUCTS</button>';
    if (place.category === "barber") actions = '<button class="modal-action primary" data-action="barber">CUSTOMISE HAIR</button>';
    if (place.category === "dealer") actions = '<button class="modal-action primary" data-action="dealer">BROWSE VEHICLES</button>';
    if (place.category === "fuel") actions = '<button class="modal-action primary" data-action="fuel">REFUEL VEHICLE</button>';
    if (place.category === "mechanic") actions = '<button class="modal-action primary" data-action="mechanic">SERVICE VEHICLE</button>';
    if (!actions) actions = '<button class="modal-action primary" data-action="visit">CHECK IN</button>';
  } else {
    actions = '<button class="modal-action primary" data-action="waypoint">SET WAYPOINT</button>';
  }
  const proximityNote = canInteract ? "You are close enough to interact with this location." : "Get within 55 metres of this place to use its in-game services.";
  openModal(place.name, "REAL-WORLD LOCATION", `<p class="modal-lead">${escapeHTML(details)}</p><div class="business-facts"><span>MAP SOURCE</span><strong>OpenStreetMap community data</strong>${place.openingHours ? `<span>OPENING HOURS</span><strong>${escapeHTML(place.openingHours)}</strong>` : ""}${safeWebsite ? `<span>WEBSITE</span><a href="${escapeHTML(safeWebsite)}" target="_blank" rel="noopener noreferrer">Open business website ↗</a>` : ""}</div><div class="modal-actions">${actions}${canInteract ? '<button class="modal-action secondary" data-action="waypoint">SET WAYPOINT</button>' : ""}</div><p class="microcopy">${proximityNote} The real location is mapped where OSM data exists; in-game products and services are fictional.</p>`);
  $$("[data-action]").forEach((button) => button.addEventListener("click", () => handlePlaceAction(button.dataset.action, place)));
}

function handlePlaceAction(action, place) {
  if (action === "waypoint") {
    state.mission = { type: "visit", title: `Visit ${place.name}`, description: `Head to this real-world location (${Math.round(distanceMeters(currentLocation.lat, currentLocation.lon, place.lat, place.lon))} m away).`, target: { lat: place.lat, lon: place.lon }, reward: 35, placeName: place.name };
    updateMissionCard();
    drawMissionMarker();
    persistLocal();
    closeModal();
    toast("Waypoint set. Follow the map marker.", "success");
    return;
  }
  if (action === "shop") return showShopModal(place);
  if (action === "barber") return showBarberModal(place);
  if (action === "dealer") return showDealerModal(place);
  if (action === "fuel") return refuelVehicle(place);
  if (action === "mechanic") return serviceVehicle(place);
  if (action === "visit") {
    state.stats.placesVisited += 1;
    selectedPlace = null;
    state.cash += 12;
    toast("Check-in complete · $12 exploration bonus", "success");
    persistLocal(); updateHUD(); closeModal();
  }
}

function showShopModal(place) {
  const stock = place.category === "food" ? FOOD_ITEMS : place.category === "clothing" ? CLOTHING_ITEMS : ITEMS;
  const items = stock.map((item) => `<div class="catalog-row"><span class="catalog-icon">${item.icon}</span><span class="catalog-copy"><strong>${item.name}</strong><small>${money(item.price)}</small></span><button class="buy-button" data-buy-item="${item.id}">BUY</button></div>`).join("");
  openModal(place.name, "IN-GAME STORE · REAL LOCATION", `<p class="modal-lead">Pick up a few things. Products are in-game items, not the actual shop's stock.</p><div class="catalog-list">${items}</div>`);
  $$('[data-buy-item]').forEach((button) => button.addEventListener("click", () => buyItem(button.dataset.buyItem)));
}

function buyItem(id) {
  const item = ALL_ITEMS.find((entry) => entry.id === id);
  if (!item) return;
  if (state.cash < item.price) return toast("Not enough cash for that.", "error");
  state.cash -= item.price;
  const owned = state.inventory.find((entry) => entry.id === item.id);
  if (owned) owned.quantity += 1;
  else state.inventory.push({ ...item, quantity: 1 });
  persistLocal(); updateHUD(); toast(`${item.name} added to your bag.`, "success");
}

function showBarberModal(place) {
  const styles = ["Default", "Short crop", "Curly", "Side part", "Long waves"];
  openModal("Style studio", `BARBER · ${place.name}`, `<p class="modal-lead">Choose a new look for your character.</p><div class="style-options">${styles.map((style) => `<button class="style-option ${state.appearance.hair === style ? "selected" : ""}" data-hair="${style}"><span>✂</span><strong>${style}</strong><small>${money(25)}</small></button>`).join("")}</div>`);
  $$('[data-hair]').forEach((button) => button.addEventListener("click", () => {
    if (state.cash < 25) return toast("You need $25 for a fresh style.", "error");
    state.cash -= 25; state.appearance.hair = button.dataset.hair; persistLocal(); updateHUD();
    toast(`New style: ${state.appearance.hair}`, "success"); showBarberModal(place);
  }));
}

function showDealerModal(place) {
  const rows = CATALOG.map((vehicle) => {
    const owned = state.vehicles.some((entry) => entry.id === vehicle.id);
    return `<div class="catalog-row"><span class="catalog-icon">${vehicle.icon}</span><span class="catalog-copy"><strong>${vehicle.name}</strong><small>${vehicle.description} · ${vehicle.speed} km/h</small></span><button class="buy-button" ${owned ? "disabled" : ""} data-buy-vehicle="${vehicle.id}">${owned ? "OWNED" : money(vehicle.price)}</button></div>`;
  }).join("");
  openModal("Vehicle showroom", `DEALERSHIP · ${place.name}`, `<p class="modal-lead">Buy a vehicle to add it to your garage. Vehicles are fictional game models.</p><div class="catalog-list">${rows}</div>`);
  $$('[data-buy-vehicle]').forEach((button) => button.addEventListener("click", () => buyVehicle(button.dataset.buyVehicle, place)));
}

function buyVehicle(id, place) {
  const vehicle = CATALOG.find((entry) => entry.id === id);
  if (!vehicle || state.vehicles.some((entry) => entry.id === id)) return;
  if (state.cash < vehicle.price) return toast("Not enough cash for this vehicle.", "error");
  state.cash -= vehicle.price;
  state.vehicles.push({ ...vehicle, purchasedAt: Date.now() });
  persistLocal(); updateHUD(); toast(`${vehicle.name} added to your garage.`, "success"); showDealerModal(place);
}

function serviceVehicle(place) {
  if (!state.activeVehicle) return toast("Bring one of your owned vehicles here for a service.", "error");
  if (state.cash < 45) return toast("You need $45 for a service.", "error");
  state.cash -= 45; persistLocal(); updateHUD();
  toast(`Service complete at ${place.name}.`, "success"); closeModal();
}

function refuelVehicle(place) {
  if (!state.activeVehicle) return toast("Bring one of your vehicles here to refuel.", "error");
  if (state.cash < 20) return toast("You need $20 for a refuel.", "error");
  state.cash -= 20; persistLocal(); updateHUD();
  toast(`Refuelled at ${place.name}.`, "success"); closeModal();
}

function showGarage() {
  const vehicles = state.vehicles.length ? state.vehicles.map((vehicle) => {
    const parked = state.worldVehicle?.id === vehicle.id;
    const active = state.activeVehicle?.id === vehicle.id;
    const label = active ? "DRIVING" : parked ? "SPAWN AGAIN" : "SPAWN NEARBY";
    return `<div class="catalog-row"><span class="catalog-icon">${escapeHTML(vehicle.icon || "🚗")}</span><span class="catalog-copy"><strong>${escapeHTML(vehicle.name)}</strong><small>${Number(vehicle.speed) || 0} km/h · ${escapeHTML(vehicle.type || "vehicle")}${parked ? " · currently parked nearby" : ""}</small></span><button class="buy-button" data-spawn="${escapeHTML(vehicle.id)}">${label}</button></div>`;
  }).join("") : '<div class="empty-state">No vehicles yet. Visit a real-world dealership marker to browse the in-game showroom.</div>';
  openModal("Your garage", "VEHICLE COLLECTION", `<p class="modal-lead">Choose an owned vehicle to place it nearby. Walk to it and press E to enter.</p><div class="catalog-list">${vehicles}</div><div class="modal-actions"><button class="modal-action secondary" id="leave-vehicle" ${state.activeVehicle ? "" : "disabled"}>EXIT VEHICLE</button></div>`);
  $$('[data-spawn]').forEach((button) => button.addEventListener("click", () => {
    const vehicle = state.vehicles.find((entry) => entry.id === button.dataset.spawn);
    if (!vehicle) return;
    spawnOwnedVehicle(vehicle);
    closeModal();
  }));
  $("#leave-vehicle")?.addEventListener("click", () => {
    if (state.activeVehicle) requestExitVehicle();
    closeModal();
  });
}

function spawnOwnedVehicle(vehicle) {
  const sideEast = Math.cos(playerHeading);
  const sideNorth = -Math.sin(playerHeading);
  let parkedAt = offsetLocation(currentLocation, sideEast * 3.4, sideNorth * 3.4);
  if (!canOccupyLocation(parkedAt, 0.8)) {
    parkedAt = offsetLocation(currentLocation, -sideEast * 3.4, -sideNorth * 3.4);
  }
  state.activeVehicle = null;
  state.worldVehicle = {
    ...vehicle,
    lat: parkedAt.lat,
    lon: parkedAt.lon,
    heading: playerHeading,
    spawnedAt: Date.now()
  };
  characterController?.setVehicle(state.worldVehicle, state.worldVehicle, playerHeading);
  persistLocal();
  updateHUD();
  updateInteractionPrompt();
  toast(`${vehicle.name} parked nearby. Walk over and press E to enter.`, "success");
}

function requestEnterVehicle() {
  if (vehicleTransition || state.activeVehicle || !state.worldVehicle) return;
  const distance = distanceMeters(currentLocation.lat, currentLocation.lon, state.worldVehicle.lat, state.worldVehicle.lon);
  if (distance > 4.2) return toast("Move closer to your parked vehicle first.", "error");
  vehicleTransition = true;
  document.body.classList.add("vehicle-transition");
  keys.clear();
  characterController?.playTransition("enter");
  setTimeout(() => {
    state.activeVehicle = state.vehicles.find((vehicle) => vehicle.id === state.worldVehicle.id) || state.worldVehicle;
    currentLocation = { ...currentLocation, lat: state.worldVehicle.lat, lon: state.worldVehicle.lon };
    playerHeading = Number(state.worldVehicle.heading) || playerHeading;
    velocityEast = 0; velocityNorth = 0; currentSpeed = 0;
    vehicleTransition = false;
    document.body.classList.remove("vehicle-transition");
    updateHUD();
    persistLocal();
    toast(`Entered ${state.activeVehicle.name}. Press E to exit.`, "success");
  }, 650);
}

function requestExitVehicle() {
  if (!state.activeVehicle || vehicleTransition) return;
  vehicleTransition = true;
  document.body.classList.add("vehicle-transition");
  keys.clear();
  characterController?.playTransition("exit");
  const parked = state.worldVehicle ? { ...state.worldVehicle } : { ...currentLocation, heading: playerHeading };
  setTimeout(() => {
    const heading = Number(parked.heading) || playerHeading;
    const rightEast = Math.cos(heading);
    const rightNorth = -Math.sin(heading);
    let exitPoint = offsetLocation({ ...currentLocation, ...parked }, rightEast * 2.1, rightNorth * 2.1);
    if (!canOccupyLocation(exitPoint, 0.4)) {
      exitPoint = offsetLocation({ ...currentLocation, ...parked }, -rightEast * 2.1, -rightNorth * 2.1);
    }
    currentLocation = { ...exitPoint, name: currentLocation.name };
    state.location = { ...currentLocation };
    if (state.worldVehicle) {
      state.worldVehicle.lat = parked.lat;
      state.worldVehicle.lon = parked.lon;
      state.worldVehicle.heading = heading;
    }
    playerHeading = heading;
    state.activeVehicle = null;
    velocityEast = 0; velocityNorth = 0; currentSpeed = 0;
    verticalOffset = 0; verticalVelocity = 0; playerGrounded = true;
    vehicleTransition = false;
    document.body.classList.remove("vehicle-transition");
    characterController?.setLocation(currentLocation);
    updateHUD();
    persistLocal();
    toast("Exited vehicle. Your vehicle is parked beside you.");
  }, 630);
}

function showInventory() {
  const items = state.inventory.length ? state.inventory.map((item) => `<div class="catalog-row"><span class="catalog-icon">${escapeHTML(item.icon || "▣")}</span><span class="catalog-copy"><strong>${escapeHTML(item.name)}</strong><small>Quantity: ${Number(item.quantity) || 0}</small></span></div>`).join("") : '<div class="empty-state">Your bag is empty.</div>';
  openModal("Your bag", "INVENTORY", `<div class="catalog-list">${items}</div><div class="business-facts"><span>HAIR STYLE</span><strong>${escapeHTML(state.appearance.hair)}</strong><span>DISTANCE TRAVELLED</span><strong>${state.stats.distanceKm.toFixed(2)} km</strong><span>PLACES VISITED</span><strong>${state.stats.placesVisited}</strong></div>`);
}

function showPauseMenu() {
  openModal("Game paused", "PAUSE MENU", `<div class="pause-options"><button class="modal-action primary" id="resume-game">RESUME EXPLORING</button><button class="modal-action secondary" id="save-game">SAVE PROGRESS</button><button class="modal-action secondary" id="new-start">CHANGE STARTING LOCATION</button></div><p class="microcopy">Save status: ${cloudEnabled ? "Firebase cloud save enabled" : "local browser save enabled"}. Configure Firebase to sync across devices.</p>`);
  $("#resume-game")?.addEventListener("click", closeModal);
  $("#save-game")?.addEventListener("click", () => { persistLocal(); toast("Progress saved.", "success"); closeModal(); });
  $("#new-start")?.addEventListener("click", () => { closeModal(); $("#start-overlay").classList.remove("hidden"); });
}

function createMission() {
  if (!lastActivityScan) return toast("Scan the area first to find nearby activities.", "error");
  const list = [...$$(".place-row")];
  if (!list.length) return toast("No nearby mapped places yet. Try another area.", "error");
  const place = selectedPlace || null;
  const target = place || null;
  if (target) {
    state.mission = { type: "visit", title: `Visit ${target.name}`, description: "Reach the highlighted location to complete your activity.", target: { lat: target.lat, lon: target.lon }, reward: 55, placeName: target.name };
  } else {
    const nearest = lastPlaces[0];
    if (!nearest) return toast("Scan the area again to load places.", "error");
    state.mission = { type: "visit", title: `Explore ${nearest.name}`, description: "Head to the nearest mapped place and check in.", target: { lat: nearest.lat, lon: nearest.lon }, reward: 55, placeName: nearest.name };
  }
  updateMissionCard();
  drawMissionMarker();
  persistLocal();
  toast("New exploration activity added.", "success");
}

let lastPlaces = [];
const originalRenderPlaces = renderPlaces;
renderPlaces = function (places) { lastPlaces = places; originalRenderPlaces(places); };

function updateMissionCard() {
  const mission = state.mission;
  $("#mission-title").textContent = mission?.title || "Explore your world";
  $("#mission-description").textContent = mission?.description || "Find a nearby place, visit it, or pick up a delivery.";
  $("#mission-button").textContent = mission ? "ACTIVITY ACTIVE" : "FIND A TASK";
  $("#mission-button").disabled = Boolean(mission);
  $("#cancel-mission").hidden = !mission;
}

function drawMissionMarker() {
  if (missionMarker) { missionMarker.remove(); missionMarker = null; }
  if (!map || !state.mission?.target) return;
  const element = document.createElement("div");
  element.className = "mission-pin";
  element.textContent = "✦";
  element.title = state.mission.title || "Activity destination";
  missionMarker = new maplibregl.Marker({ element, anchor: "center" })
    .setLngLat([state.mission.target.lon, state.mission.target.lat])
    .addTo(map);
}

function updateMissionProgress() {
  if (!state.mission?.target) return;
  const distance = distanceMeters(currentLocation.lat, currentLocation.lon, state.mission.target.lat, state.mission.target.lon);
  if (distance <= 38) {
    const mission = state.mission;
    state.cash += mission.reward || 40;
    state.stats.deliveries += 1;
    selectedPlace = null;
    state.mission = null;
    if (missionMarker) { missionMarker.remove(); missionMarker = null; }
    updateMissionCard(); updateHUD(); persistLocal();
    toast(`Activity complete · ${money(mission.reward || 40)} earned`, "success");
  }
}

function syncTimeOfDay() {
  const hour = Math.floor(gameMinutes / 60);
  const shouldBeNight = hour >= 19 || hour < 6;
  if (shouldBeNight === isNight) return;
  isNight = shouldBeNight;
  document.body.classList.toggle("night-mode", isNight);
  $("#daynight-button").innerHTML = isNight ? "<span>☀</span><small>DAYLIGHT</small>" : "<span>☾</span><small>NIGHT</small>";
}

function toggleLighting() {
  gameMinutes = isNight ? 8 * 60 : 22 * 60;
  syncTimeOfDay();
  $("#game-clock").textContent = formatClock(gameMinutes);
  persistLocal();
  toast(isNight ? "Night time." : "Daylight restored.");
}

function toggleWeather() {
  weather = weather === "clear" ? "rain" : "clear";
  document.body.classList.toggle("rain-mode", weather === "rain");
  $("#weather-button").innerHTML = weather === "rain" ? "<span>☂</span><small>RAIN</small>" : "<span>☁</span><small>WEATHER</small>";
  toast(weather === "rain" ? "Rain effect enabled." : "Weather cleared.");
}

function toggleMapStyle() {
  mapStyle = mapStyle === "liberty" ? "positron" : "liberty";
  const center = map.getCenter();
  const zoom = map.getZoom();
  const pitch = map.getPitch();
  map.setStyle(`https://tiles.openfreemap.org/styles/${mapStyle}`);
  map.once("style.load", () => {
    add3DBuildings();
    attachCharacterLayer();
    map.jumpTo({ center, zoom, pitch });
    cameraFollowAt = Date.now() + 180;
  });
}

function locateMe() {
  if (!navigator.geolocation) return toast("This browser does not support location access.", "error");
  toast("Requesting your location…");
  navigator.geolocation.getCurrentPosition((position) => {
    startAt({ lat: position.coords.latitude, lon: position.coords.longitude, name: "Your current location" });
  }, (error) => {
    toast(error.code === 1 ? "Location permission was not granted." : "Could not get your location.", "error");
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
}

async function submitLocationSearch(event) {
  event.preventDefault();
  const query = $("#location-search").value.trim();
  const results = $("#search-results");
  if (!query) return;
  results.hidden = false;
  results.innerHTML = '<div class="search-loading">SEARCHING THE PLANET…</div>';
  try {
    const matches = await searchLocations(query);
    if (!matches.length) {
      results.innerHTML = '<div class="search-loading">No matching places found. Try a different spelling.</div>';
      return;
    }
    results.replaceChildren();
    matches.forEach((match) => {
      const button = document.createElement("button");
      button.className = "search-result";
      button.type = "button";
      button.innerHTML = `<strong>${escapeHTML(match.name || match.display_name.split(",")[0])}</strong><small>${escapeHTML(match.display_name)}</small>`;
      button.addEventListener("click", () => startAt({ lat: Number(match.lat), lon: Number(match.lon), name: match.display_name }));
      results.append(button);
    });
  } catch (error) {
    results.innerHTML = `<div class="search-loading">${escapeHTML(error.message)}</div>`;
  }
}

function wireEvents() {
  window.addEventListener("keydown", (event) => {
    setMovementKey(event, true);
    const targetIsText = event.target instanceof Element && event.target.matches("input,textarea,select,[contenteditable='true']");
    if (event.key.toLowerCase() === "e" && !event.repeat && !targetIsText && !document.body.classList.contains("modal-open")) interact();
    if (event.key === "Escape") closeModal();
  });
  window.addEventListener("keyup", (event) => setMovementKey(event, false));
  window.addEventListener("blur", () => keys.clear());
  document.addEventListener("visibilitychange", () => { if (document.hidden) keys.clear(); });
  $("#location-form").addEventListener("submit", submitLocationSearch);
  $$(".quick-starts button").forEach((button) => button.addEventListener("click", () => startAt({ lat: Number(button.dataset.lat), lon: Number(button.dataset.lon), name: button.dataset.name })));
  $("#refresh-places").addEventListener("click", () => scanNearbyPlaces(true));
  $("#garage-button").addEventListener("click", showGarage);
  $("#inventory-button").addEventListener("click", showInventory);
  $("#pause-button").addEventListener("click", showPauseMenu);
  $("#modal-close").addEventListener("click", closeModal);
  $("#modal-backdrop").addEventListener("click", (event) => { if (event.target === $("#modal-backdrop")) closeModal(); });
  $("#mission-button").addEventListener("click", createMission);
  $("#cancel-mission").addEventListener("click", () => { state.mission = null; if (missionMarker) { missionMarker.remove(); missionMarker = null; } updateMissionCard(); persistLocal(); toast("Activity cancelled."); });
  $("#daynight-button").addEventListener("click", toggleLighting);
  $("#weather-button").addEventListener("click", toggleWeather);
  $("#map-style-button").addEventListener("click", toggleMapStyle);
  $("#zoom-in-button").addEventListener("click", () => map?.zoomIn({ duration: 250 }));
  $("#zoom-out-button").addEventListener("click", () => map?.zoomOut({ duration: 250 }));
  $("#locate-button").addEventListener("click", locateMe);
}

function interact() {
  if (!state.started || vehicleTransition) return;
  if (state.activeVehicle) return requestExitVehicle();
  if (state.worldVehicle) {
    const vehicleDistance = distanceMeters(currentLocation.lat, currentLocation.lon, state.worldVehicle.lat, state.worldVehicle.lon);
    if (vehicleDistance <= 4.2) return requestEnterVehicle();
  }
  if (selectedPlace && distanceMeters(currentLocation.lat, currentLocation.lon, selectedPlace.lat, selectedPlace.lon) < 160) return showPlaceModal(selectedPlace);
  const nearby = lastPlaces.map((place) => ({ place, distance: distanceMeters(currentLocation.lat, currentLocation.lon, place.lat, place.lon) })).sort((a, b) => a.distance - b.distance)[0];
  if (nearby && nearby.distance < 100) return selectPlace(nearby.place);
  if (state.vehicles.length && !state.worldVehicle) {
    toast("Open your garage to spawn one of your owned vehicles nearby.");
  } else {
    toast("No nearby interaction. Move closer to a mapped place or your parked vehicle.");
  }
}

async function initSave() {
  let local = null;
  try {
    local = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
    if (local) applySave(local);
  } catch (error) { console.warn("Could not read local save", error); }

  const result = await connectFirebase((status) => { $("#save-status").textContent = status; });
  cloudEnabled = result.enabled;
  if (cloudEnabled) {
    const cloud = await loadCloudProfile();
    const cloudIsNewer = cloud && Number(cloud.savedAt || 0) >= Number(local?.savedAt || 0);
    if (cloudIsNewer) applySave(cloud);
    $("#save-status").textContent = cloud ? "CLOUD SAVE ON" : "CLOUD SAVE READY";
    // Reconcile this browser's copy with whichever profile was most recently saved.
    persistLocal();
  }
  updateHUD();
}

async function boot() {
  await initSave();
  initMap();
  wireEvents();
  if (state.location && state.location.name && state.location.name !== DEFAULT_LOCATION.name && localStorage.getItem(SAVE_KEY)) {
    // The saved place is offered as a convenient resume, but the player explicitly starts the session.
    $("#location-search").placeholder = `Resume: ${state.location.name}`;
  }
  updateMissionCard();
  requestAnimationFrame(frame);
}

boot().catch((error) => {
  console.error(error);
  toast("The game could not fully initialise. Refresh the page to retry.", "error");
});
