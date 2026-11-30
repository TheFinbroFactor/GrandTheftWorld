const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://ovp.dresel.systems/api-oc/interpreter"
];
let lastGeocodeAt = 0;
let lastPlacesQueryAt = 0;
const cache = new Map();

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function searchLocations(query) {
  const clean = query.trim();
  if (clean.length < 2) throw new Error("Enter at least two characters.");
  const elapsed = Date.now() - lastGeocodeAt;
  if (elapsed < 1200) await wait(1200 - elapsed);
  lastGeocodeAt = Date.now();

  const url = new URL(NOMINATIM);
  url.searchParams.set("q", clean);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("limit", "6");
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Location search is unavailable (${response.status}). Try again shortly.`);
  return response.json();
}

function categoryFor(tags = {}) {
  const shop = tags.shop;
  const amenity = tags.amenity;
  if (shop === "hairdresser") return { type: "barber", icon: "✂", label: "Barber" };
  if (shop === "car" || shop === "car_repair" || shop === "motorcycle") return { type: "dealer", icon: "🚗", label: "Vehicle business" };
  if (shop === "clothes" || shop === "shoes" || shop === "fashion") return { type: "clothing", icon: "◈", label: "Clothing" };
  if (shop === "supermarket" || shop === "convenience" || shop === "bakery" || shop === "confectionery") return { type: "shop", icon: "▣", label: "Shop" };
  if (amenity === "restaurant" || amenity === "cafe" || amenity === "fast_food" || amenity === "food_court") return { type: "food", icon: "☕", label: "Food & drink" };
  if (amenity === "fuel") return { type: "fuel", icon: "⛽", label: "Petrol station" };
  if (amenity === "bank" || amenity === "atm") return { type: "bank", icon: "＄", label: "Bank" };
  if (amenity === "hospital" || amenity === "clinic" || amenity === "pharmacy") return { type: "health", icon: "+", label: "Health" };
  if (amenity === "police") return { type: "civic", icon: "⌂", label: "Civic building" };
  if (shop) return { type: "shop", icon: "▣", label: "Shop" };
  return { type: "place", icon: "⌖", label: "Place" };
}

function toPlace(element) {
  const tags = element.tags || {};
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const category = categoryFor(tags);
  return {
    id: `${element.type}-${element.id}`,
    name: tags.name || tags.brand || tags.operator || category.label,
    lat,
    lon,
    category: category.type,
    categoryLabel: category.label,
    icon: category.icon,
    address: [tags["addr:housenumber"], tags["addr:street"], tags["addr:suburb"], tags["addr:city"]].filter(Boolean).join(" "),
    website: tags.website || tags["contact:website"] || null,
    openingHours: tags.opening_hours || null,
    tags
  };
}

export async function getNearbyPlaces(lat, lon, radius = 850) {
  const key = `${lat.toFixed(3)}:${lon.toFixed(3)}:${radius}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.places;
  const elapsed = Date.now() - lastPlacesQueryAt;
  if (elapsed < 20000) await wait(20000 - elapsed);
  lastPlacesQueryAt = Date.now();

  const selectors = [
    `node["shop"](around:${radius},${lat},${lon});`,
    `way["shop"](around:${radius},${lat},${lon});`,
    `node["amenity"~"restaurant|cafe|fast_food|fuel|bank|atm|hospital|clinic|pharmacy|police"](around:${radius},${lat},${lon});`,
    `way["amenity"~"restaurant|cafe|fast_food|fuel|bank|atm|hospital|clinic|pharmacy|police"](around:${radius},${lat},${lon});`
  ].join("\n");
  const query = `[out:json][timeout:18];(${selectors});out center 80;`;
  let lastError;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: new URLSearchParams({ data: query })
      });
      if (!response.ok) throw new Error(`Nearby place data is busy (${response.status}).`);
      const data = await response.json();
      const places = (data.elements || []).map(toPlace).filter(Boolean);
      const unique = [...new Map(places.map((place) => [place.id, place])).values()]
        .sort((a, b) => distanceMeters(lat, lon, a.lat, a.lon) - distanceMeters(lat, lon, b.lat, b.lon));
      cache.set(key, { at: Date.now(), places: unique });
      return unique;
    } catch (error) {
      lastError = error;
      if (String(error.message).includes("429") || String(error.message).includes("406")) break;
    }
  }
  throw lastError || new Error("Nearby place data is temporarily unavailable.");
}

export function distanceMeters(lat1, lon1, lat2, lon2) {
  const toRad = (value) => value * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
