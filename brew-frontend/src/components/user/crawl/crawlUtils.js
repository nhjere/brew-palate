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
  rideshare: { label: 'Rideshare', profile: 'driving', verb: 'drive' },
  walk: { label: 'Walk', profile: 'walking', verb: 'walk' },
};

const METERS_PER_MILE = 1609.344;

export function haversineMi(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 3958.7613 * Math.asin(Math.sqrt(a));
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

/**
 * Mapbox Directions through the start and stops in order.
 * Returns {geometry, legs: [{miles, minutes}]} or null if routing fails.
 */
export async function fetchRoute(mode, points) {
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
  try {
    const res = await axios.get(
      `https://api.mapbox.com/directions/v5/mapbox/${MODES[mode].profile}/${coords}`,
      { params: { access_token: MAPBOX_TOKEN, geometries: 'geojson', overview: 'full' } },
    );
    const route = res.data.routes?.[0];
    if (!route) return null;
    return {
      geometry: { type: 'Feature', properties: {}, geometry: route.geometry },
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
