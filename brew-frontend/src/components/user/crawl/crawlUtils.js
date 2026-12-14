import axios from 'axios';

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;

// Must match brew-recommender/crawl/config.py. The backend check is the source of truth.
export const CITIES = {
  austin: { label: 'Austin', lat: 30.2672, lng: -97.7431 },
  chicago: { label: 'Chicago', lat: 41.8781, lng: -87.6298 },
};
export const SERVICE_RADIUS_MI = 50;
export const MIN_STOPS = 2;
export const MAX_STOPS = 5;
export const DEFAULT_STOPS = 3;
export const MODES = {
  rideshare: { label: 'Rideshare', profile: 'driving', verb: 'drive', radiusMi: 10 },
  walk: { label: 'Walk', profile: 'walking', verb: 'walk', radiusMi: 3 },
};

const METERS_PER_MILE = 1609.344;

// Ordered colors for route legs and their stops (blue -> amber), so the crawl
// reads as a progression. Each leg shares its color with the stop it arrives at.
const LEG_RAMP = ['#4C7BC0', '#6A5FB5', '#9B4F96', '#C0566B', '#C46F1F'];

/** Color for the i-th leg/stop (0-based) of an n-stop crawl, spread across the ramp. */
export function stopColor(i, n) {
  if (n <= 1) return LEG_RAMP[0];
  return LEG_RAMP[Math.round((i * (LEG_RAMP.length - 1)) / (n - 1))];
}

export function haversineMi(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 3958.7613 * Math.asin(Math.sqrt(a));
}

/** Point radiusMi away from (lat, lng) on a compass bearing (degrees). Returns [lng, lat]. */
function destination(lat, lng, radiusMi, bearingDeg) {
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const d = radiusMi / 3958.7613;
  const b = rad(bearingDeg);
  const lat1 = rad(lat);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 = rad(lng) + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [deg(lng2), deg(lat2)];
}

/** GeoJSON polygon approximating a circle of radiusMi around (lat, lng). */
export function circleFeature(lat, lng, radiusMi, steps = 72) {
  const ring = Array.from({ length: steps + 1 }, (_, i) => destination(lat, lng, radiusMi, (i * 360) / steps));
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}

/** N/E/S/W points of a circle, for framing it on the map. */
export function circleFitPoints(lat, lng, radiusMi) {
  return [0, 90, 180, 270].map((b) => {
    const [pLng, pLat] = destination(lat, lng, radiusMi, b);
    return { lat: pLat, lng: pLng };
  });
}

/** The point halfway along a LineString's length. Returns [lng, lat]. */
export function lineMidpoint(coords) {
  if (coords.length < 2) return coords[0];
  const seg = coords.slice(1).map((c, i) => haversineMi(coords[i][1], coords[i][0], c[1], c[0]));
  let remaining = seg.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < seg.length; i += 1) {
    if (remaining <= seg[i] && seg[i] > 0) {
      const t = remaining / seg[i];
      return [coords[i][0] + t * (coords[i + 1][0] - coords[i][0]), coords[i][1] + t * (coords[i + 1][1] - coords[i][1])];
    }
    remaining -= seg[i];
  }
  return coords[coords.length - 1];
}

export function milesFromCity(city, lat, lng) {
  const c = CITIES[city];
  return haversineMi(lat, lng, c.lat, c.lng);
}

/** The service city whose zone contains this point, or null. */
export function cityForPoint(lat, lng) {
  return Object.keys(CITIES).find((city) => milesFromCity(city, lat, lng) <= SERVICE_RADIUS_MI) ?? null;
}

/** First Mapbox geocoding match for an address, biased toward the city. Returns {lat, lng, label} or null. */
export async function geocodeAddress(address, city) {
  const c = CITIES[city];
  const res = await axios.get(
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(address)}.json`,
    { params: { access_token: MAPBOX_TOKEN, proximity: `${c.lng},${c.lat}`, country: 'us', limit: 1 } },
  );
  const feature = res.data.features?.[0];
  if (!feature) return null;
  const [lng, lat] = feature.center;
  return { lat, lng, label: feature.place_name };
}

/** Short label for a Mapbox feature: "1100 Congress Ave" instead of the full place name. */
function shortPlaceName(feature) {
  if (feature.place_type?.includes('address')) {
    return [feature.address, feature.text].filter(Boolean).join(' ');
  }
  return feature.text || feature.place_name;
}

/**
 * Address suggestions as you type, biased toward the city.
 * Returns [{id, label, detail, lat, lng}], label short and detail the rest of the place name.
 */
export async function searchAddresses(query, city, signal) {
  const c = CITIES[city];
  const res = await axios.get(
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json`,
    {
      signal,
      params: {
        access_token: MAPBOX_TOKEN, proximity: `${c.lng},${c.lat}`, country: 'us', limit: 5, autocomplete: true,
        types: 'address,poi,neighborhood,locality,place,postcode',
      },
    },
  );
  return (res.data.features ?? []).map((f) => {
    const label = shortPlaceName(f);
    const detail = f.place_name.startsWith(label) ? f.place_name.slice(label.length).replace(/^,\s*/, '') : f.place_name;
    return { id: f.id, label, detail, lat: f.center[1], lng: f.center[0] };
  });
}

/** Google Maps directions between two points; works on phones and desktop. */
export function googleDirectionsUrl(from, to, mode) {
  const params = new URLSearchParams({
    api: '1',
    origin: `${from.lat},${from.lng}`,
    destination: `${to.lat},${to.lng}`,
    travelmode: mode === 'walk' ? 'walking' : 'driving',
  });
  return `https://www.google.com/maps/dir/?${params}`;
}

/**
 * The whole crawl in Google Maps: start -> every stop in order, as waypoints.
 * Google allows up to 9 waypoints in this URL; crawls have at most 4.
 */
export function googleRouteUrl(start, stops, mode) {
  const point = (p) => `${p.lat},${p.lng}`;
  const last = stops[stops.length - 1];
  const params = new URLSearchParams({
    api: '1',
    origin: point(start),
    destination: point(last),
    travelmode: mode === 'walk' ? 'walking' : 'driving',
  });
  if (stops.length > 1) params.set('waypoints', stops.slice(0, -1).map(point).join('|'));
  return `https://www.google.com/maps/dir/?${params}`;
}

/** Uber ride request to a stop, picking up wherever the rider is. */
export function uberRideUrl(to, name) {
  const params = new URLSearchParams({
    action: 'setPickup',
    pickup: 'my_location',
    'dropoff[latitude]': String(to.lat),
    'dropoff[longitude]': String(to.lng),
    'dropoff[nickname]': name,
  });
  return `https://m.uber.com/ul/?${params}`;
}

/** Lyft ride request to a stop. */
export function lyftRideUrl(to) {
  const params = new URLSearchParams({
    id: 'lyft',
    'destination[latitude]': String(to.lat),
    'destination[longitude]': String(to.lng),
  });
  return `https://lyft.com/ride?${params}`;
}

/**
 * Mapbox Directions through the start and stops in order.
 * Returns {geometry, legs: [{miles, minutes}]} or null if routing fails.
 * geometry is a FeatureCollection with one LineString per leg ({leg, color, label} properties).
 */
export async function fetchRoute(mode, points) {
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
  try {
    const res = await axios.get(
      `https://api.mapbox.com/directions/v5/mapbox/${MODES[mode].profile}/${coords}`,
      { params: { access_token: MAPBOX_TOKEN, geometries: 'geojson', overview: 'full', steps: true } },
    );
    const route = res.data.routes?.[0];
    if (!route) return null;
    const n = route.legs.length;
    return {
      geometry: {
        type: 'FeatureCollection',
        features: route.legs.map((leg, i) => ({
          type: 'Feature',
          properties: { leg: i, color: stopColor(i, n), label: formatMinutes(leg.duration / 60) },
          geometry: { type: 'LineString', coordinates: leg.steps.flatMap((step) => step.geometry.coordinates) },
        })),
      },
      legs: route.legs.map((leg) => ({
        miles: leg.distance / METERS_PER_MILE,
        minutes: leg.duration / 60,
      })),
    };
  } catch (err) {
    console.warn('Directions failed; using straight-line distances', err);
    return null;
  }
}

/** Friendly copy for /crawl/generate error codes. */
export function crawlErrorMessage(err, mode) {
  const status = err.response?.status;
  const detail = err.response?.data?.detail;
  const code = detail?.code;
  switch (code) {
    case 'INVALID_PARAMS':
      return "Something's off with those crawl settings. Check the city, stops and mode and try again.";
    case 'OUT_OF_SERVICE_AREA':
      return 'That start point is outside the crawl area. Pick a spot within 50 miles of Austin or Chicago.';
    case 'NOT_ENOUGH_BREWERIES':
      return mode === 'walk'
        ? `Only ${detail.available} ${detail.available === 1 ? 'brewery is' : 'breweries are'} within walking distance. Try Rideshare for a wider range, or move your start.`
        : `Only ${detail.available} ${detail.available === 1 ? 'brewery is' : 'breweries are'} near that start. Try a start closer to the city.`;
    case 'NO_PROFILE':
      return 'We need to know your taste first. Take the quick survey to build your crawl.';
    case 'SURVEY_NOT_LOADED':
    case 'UPSTREAM_UNAVAILABLE':
      return 'Crawls are warming up. Try again in a few seconds.';
    default:
      if (status === 401) return 'Your session expired. Sign in again to build a crawl.';
      return "We couldn't build a crawl right now. Try again in a moment.";
  }
}

export function formatMinutes(min) {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} hr ${rest} min` : `${h} hr`;
}
