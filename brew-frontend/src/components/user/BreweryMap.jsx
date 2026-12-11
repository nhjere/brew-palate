import Map, { Layer, Marker, Popup, Source } from "react-map-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlagIcon } from "@heroicons/react/24/solid";
import beerkeg from "../../assets/beer-keg-real.svg";
import houseIcon from "../../assets/house_icon.svg";
import { lineMidpoint } from "./crawl/crawlUtils";

const PIN_SIZE = 40; // px, stop pin diameter
const MIN_PIN_GAP = 36; // px between pin centers before they're spread apart
const MIN_LABEL_LEG_PX = 70; // legs shorter than this on screen get no time label

// Route legs carry {leg, color, label} properties; the hovered stop's leg is drawn
// thicker and the others fade. A white casing keeps overlapping legs legible.
function routeLayers(activeLeg) {
  const isActive = ["==", ["get", "leg"], activeLeg];
  const hasActive = activeLeg >= 0;
  return [
    {
      id: "crawl-route-casing",
      type: "line",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": "#ffffff",
        "line-width": hasActive ? ["case", isActive, 11, 8] : 8,
        "line-opacity": hasActive ? ["case", isActive, 0.95, 0.4] : 0.9,
      },
    },
    {
      id: "crawl-route",
      type: "line",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["coalesce", ["get", "color"], "#3C547A"],
        "line-width": hasActive ? ["case", isActive, 7, 4] : 5,
        "line-opacity": hasActive ? ["case", isActive, 1, 0.35] : 0.95,
      },
    },
  ];
}

const RADIUS_FILL = { id: "crawl-radius-fill", type: "fill", paint: { "fill-color": "#3C547A", "fill-opacity": 0.05 } };
const RADIUS_LINE = {
  id: "crawl-radius-line",
  type: "line",
  paint: { "line-color": "#3C547A", "line-width": 1.5, "line-opacity": 0.5, "line-dasharray": [3, 2] },
};
// Breweries in range: filled for ones with beers in the catalog, hollow otherwise.
const CONTEXT_LAYER = {
  id: "crawl-context",
  type: "circle",
  paint: {
    "circle-radius": ["case", ["get", "catalogued"], 5, 4],
    "circle-color": ["case", ["get", "catalogued"], "#3C547A", "#ffffff"],
    "circle-stroke-color": ["case", ["get", "catalogued"], "#ffffff", "#6E7F99"],
    "circle-stroke-width": 1.5,
    "circle-opacity": 0.85,
    "circle-stroke-opacity": 0.9,
  },
};

/**
 * Screen-space offsets that spread apart pins closer than MIN_PIN_GAP.
 * Overlapping pins are grouped and fanned out around the group's center.
 * Returns [[dx, dy], ...] aligned with `points` ([{x, y}]).
 */
function spreadOffsets(points) {
  const n = points.length;
  const group = points.map((_, i) => i);
  const find = (i) => (group[i] === i ? i : (group[i] = find(group[i])));
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y) < MIN_PIN_GAP) {
        group[find(j)] = find(i);
      }
    }
  }
  const members = {};
  points.forEach((_, i) => (members[find(i)] ??= []).push(i));
  const offsets = points.map(() => [0, 0]);
  Object.values(members).forEach((idx) => {
    if (idx.length < 2) return;
    const cx = idx.reduce((s, i) => s + points[i].x, 0) / idx.length;
    const cy = idx.reduce((s, i) => s + points[i].y, 0) / idx.length;
    const r = Math.max(MIN_PIN_GAP / (2 * Math.sin(Math.PI / idx.length)), MIN_PIN_GAP / 2);
    idx.forEach((i, k) => {
      const angle = Math.PI + (2 * Math.PI * k) / idx.length; // first pin on the left
      offsets[i] = [cx + r * Math.cos(angle) - points[i].x, cy + r * Math.sin(angle) - points[i].y];
    });
  });
  return offsets;
}

// Crawl props are all optional; without them the map renders exactly as on Find Breweries.
// - stops: [{breweryId, order, name, city, state, lat, lng, detail, color}] in route order
// - route: GeoJSON FeatureCollection of leg LineStrings with {leg, color, label} properties
// - activeStopId / onStopHover(id|null) / onStopSelect(id): hover and click linking with a list
// - startMarker: "house" (default), "flag" or "none"
// - fitPoints: [{lat, lng}] to frame whenever it changes (replaces re-centering on `center`)
// - radiusArea: GeoJSON polygon drawn as a dashed crawl radius
// - contextBreweries: [{breweryId, name, lat, lng, catalogued}] drawn as small dots
// - className: sizing for the map box (default h-[480px])
export default function BreweryMap({
  breweries = [], center, stops, route,
  activeStopId = null, onStopHover, onStopSelect,
  startMarker = "house", fitPoints, radiusArea, contextBreweries,
  className = "h-[480px]",
}) {
  const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;
  const mapRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const hasStops = Boolean(stops?.length);

  const [selectedBrewery, setSelectedBrewery] = useState(null);
  const [hoveredContext, setHoveredContext] = useState(null);
  const [viewState, setViewState] = useState({
    longitude: center.lng,
    latitude: center.lat,
    zoom: 10,
  });

  useEffect(() => {
    if (center && !fitPoints?.length) {
      setViewState(prev => ({
        ...prev,
        longitude: center.lng,
        latitude: center.lat,
      }));
    }
  }, [center, fitPoints]);

  // Frame the given points (the crawl, or the crawl radius before generating).
  const fitToPoints = useCallback((duration = 800) => {
    const map = mapRef.current;
    if (!map || !fitPoints?.length) return;
    const lngs = fitPoints.map((p) => p.lng);
    const lats = fitPoints.map((p) => p.lat);
    map.fitBounds(
      [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
      { padding: { top: 110, bottom: 60, left: 60, right: 60 }, maxZoom: 15, duration },
    );
  }, [fitPoints]);

  useEffect(() => {
    fitToPoints();
  }, [fitToPoints]);

  const contextGeojson = useMemo(() => {
    if (!contextBreweries?.length) return null;
    return {
      type: "FeatureCollection",
      features: contextBreweries.map((b) => ({
        type: "Feature",
        properties: { name: b.name, catalogued: Boolean(b.catalogued) },
        geometry: { type: "Point", coordinates: [b.lng, b.lat] },
      })),
    };
  }, [contextBreweries]);

  const legMidpoints = useMemo(
    () => route?.features?.map((f) => ({
      leg: f.properties.leg,
      color: f.properties.color,
      label: f.properties.label,
      coords: f.geometry.coordinates,
      mid: lineMidpoint(f.geometry.coordinates),
    })) ?? [],
    [route],
  );

  if (!center) return null;

  // Recomputed on every render; viewState changes re-render on pan/zoom.
  const map = mapReady ? mapRef.current : null;
  const pinOffsets = hasStops && map
    ? spreadOffsets(stops.map((s) => map.project([s.lng, s.lat])))
    : null;
  const offsetOf = (i) => pinOffsets?.[i] ?? [0, 0];
  const legOnScreenPx = (coords) => {
    if (!map || coords.length < 2) return 0;
    const a = map.project(coords[0]);
    const b = map.project(coords[coords.length - 1]);
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  const activeIndex = hasStops ? stops.findIndex((s) => s.breweryId === activeStopId) : -1;
  const activeStop = activeIndex >= 0 ? stops[activeIndex] : null;
  const [popupDx, popupDy] = offsetOf(activeIndex);

  return (
    <div className={`${className} w-full overflow-hidden bg-[#e7edf5] ring-1 ring-[#3C547A]/15 shadow-sm`}>
      <Map
        ref={mapRef}
        onLoad={() => {
          setMapReady(true);
          fitToPoints(0); // first frame already framed, no fly-in
        }}
        mapboxAccessToken={MAPBOX_TOKEN}
        mapStyle="mapbox://styles/nhjere/cmddl0xe202l201s42sekazqp"
        style={{ width: "100%", height: "100%" }}
        {...viewState}
        onMove={(evt) => setViewState(evt.viewState)}
        interactiveLayerIds={mapReady && contextGeojson ? [CONTEXT_LAYER.id] : undefined}
        cursor={hoveredContext ? "pointer" : undefined}
        onMouseMove={(e) => {
          if (!contextGeojson) return;
          const f = e.features?.[0];
          setHoveredContext(f ? { name: f.properties.name, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] } : null);
        }}
        onMouseLeave={() => setHoveredContext(null)}
        onClick={(event) => {
          const clicked = event.originalEvent?.target;
          if (!clicked?.closest?.("button.map-pin-button")) {
            setSelectedBrewery(null);
            if (hasStops) onStopSelect?.(null);
          }
        }}
      >
        {/* Sources wait for the map's load event: adding one while the style (which
            imports other styles) is still loading throws "Style is not done loading". */}
        {mapReady && radiusArea && (
          <Source id="crawl-radius" type="geojson" data={radiusArea}>
            <Layer {...RADIUS_FILL} />
            <Layer {...RADIUS_LINE} />
          </Source>
        )}

        {mapReady && contextGeojson && (
          <Source id="crawl-context" type="geojson" data={contextGeojson}>
            <Layer {...CONTEXT_LAYER} />
          </Source>
        )}

        {mapReady && route && (
          <Source id="crawl-route" type="geojson" data={route}>
            {routeLayers(activeIndex).map((layer) => (
              <Layer key={layer.id} {...layer} />
            ))}
          </Source>
        )}

        {/* Start marker: a flag for crawls, the house for Find Breweries */}
        {startMarker !== "none" && (
          <Marker longitude={center.lng} latitude={center.lat} anchor="bottom" style={{ zIndex: 1 }}>
            {startMarker === "flag" ? (
              <div className="flex flex-col items-center" aria-label="Crawl start">
                <span className="flex items-center gap-1 rounded-full bg-[#3C547A] pl-2 pr-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-white shadow-lg shadow-black/25 ring-2 ring-white">
                  <FlagIcon className="h-3.5 w-3.5" />
                  Start
                </span>
                <span className="h-2.5 w-0.5 bg-[#3C547A]" />
              </div>
            ) : (
              <img
                src={houseIcon}
                alt="Current location"
                className="w-7 h-7 drop-shadow-md"
              />
            )}
          </Marker>
        )}

        {/* Travel time at the middle of each leg (skipped when the leg is too short on screen) */}
        {legMidpoints.map((leg) =>
          leg.label && legOnScreenPx(leg.coords) >= MIN_LABEL_LEG_PX ? (
            <Marker
              key={`leg-${leg.leg}`}
              longitude={leg.mid[0]}
              latitude={leg.mid[1]}
              anchor="center"
              style={{ zIndex: leg.leg === activeIndex ? 3 : 1, pointerEvents: "none" }}
            >
              <span
                style={{ borderColor: leg.color, color: leg.color }}
                className={`rounded-full border-2 bg-white px-2 py-0.5 text-[11px] font-bold whitespace-nowrap shadow-md transition-opacity ${
                  activeIndex >= 0 && leg.leg !== activeIndex ? "opacity-40" : ""
                }`}
              >
                {leg.label}
              </span>
            </Marker>
          ) : null
        )}

        {/* Crawl stops, numbered in route order. Styles go on inner spans:
            index.css resets button.map-pin-button with all: unset. */}
        {stops?.map((stop, i) => {
          const active = stop.breweryId === activeStopId;
          const [dx, dy] = offsetOf(i);
          const spread = dx !== 0 || dy !== 0;
          return (
            <Marker
              key={stop.breweryId}
              longitude={stop.lng}
              latitude={stop.lat}
              anchor="center"
              offset={[dx, dy]}
              style={{ zIndex: active ? 4 : 2 }}
            >
              <button
                type="button"
                className="map-pin-button"
                aria-label={`Stop ${stop.order}: ${stop.name}`}
                onMouseEnter={() => onStopHover?.(stop.breweryId)}
                onMouseLeave={() => onStopHover?.(null)}
                onFocus={() => onStopHover?.(stop.breweryId)}
                onBlur={() => onStopHover?.(null)}
                onClick={() => onStopSelect?.(stop.breweryId)}
              >
                <span
                  style={{ backgroundColor: stop.color ?? "#8C6F52", width: PIN_SIZE, height: PIN_SIZE }}
                  className={`flex items-center justify-center rounded-full border-[3px] border-white text-base font-extrabold text-white shadow-lg shadow-black/30 transition-transform duration-150 ${
                    active ? "scale-125 ring-4 ring-black/15" : ""
                  }`}
                >
                  {stop.order}
                </span>
              </button>
              {/* A spread-out pin keeps a small dot on its true location */}
              {spread && (
                <span
                  aria-hidden
                  style={{ left: PIN_SIZE / 2 - dx - 3, top: PIN_SIZE / 2 - dy - 3, backgroundColor: stop.color }}
                  className="pointer-events-none absolute h-1.5 w-1.5 rounded-full ring-1 ring-white"
                />
              )}
            </Marker>
          );
        })}

        {activeStop && (
          <Popup
            longitude={activeStop.lng}
            latitude={activeStop.lat}
            anchor="bottom"
            offset={[popupDx, popupDy - 30]}
            closeButton={false}
            closeOnClick={false}
            focusAfterOpen={false}
            className="text-sm"
          >
            <div className="space-y-0.5 max-w-[220px]">
              <p
                className="text-[10px] font-bold uppercase tracking-wide"
                style={{ color: activeStop.color ?? "#8C6F52" }}
              >
                Stop {activeStop.order}
              </p>
              <a
                href={`/brewery/${activeStop.breweryId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#3C547A] hover:underline"
              >
                {activeStop.name}
              </a>
              <p className="text-xs text-slate-500">
                {[activeStop.city, activeStop.state].filter(Boolean).join(", ")}
              </p>
              {activeStop.detail && (
                <p className="text-xs text-[#3F4C5F] pt-1">{activeStop.detail}</p>
              )}
            </div>
          </Popup>
        )}

        {hoveredContext && !activeStop && (
          <Popup
            longitude={hoveredContext.lng}
            latitude={hoveredContext.lat}
            anchor="bottom"
            offset={10}
            closeButton={false}
            closeOnClick={false}
            focusAfterOpen={false}
            className="text-xs"
          >
            <span className="font-medium text-[#3F4C5F]">{hoveredContext.name}</span>
          </Popup>
        )}

        {/* Brewery markers */}
        {breweries.map((brewery) =>
          brewery.longitude && brewery.latitude ? (
            <Marker
                key={brewery.breweryId}
                longitude={brewery.longitude}
                latitude={brewery.latitude}
                anchor="bottom"
                >
                <button
                    onClick={() => setSelectedBrewery(brewery)}
                    className="map-pin-button flex items-center justify-center bg-transparent"
                >
                    {/* Explicit circular badge */}
                    <span
                    className="
                        flex items-center justify-center
                        w-6 h-6
                        rounded-full
                        bg-[#6E7F99]
                        border border-[#3C547A]/40
                        shadow-lg shadow-black/10
                    "
                    >
                    <img src={beerkeg} alt="Brewery Icon" className="w-4 h-4" />
                    </span>
                </button>
                </Marker>

          ) : null
        )}

        {selectedBrewery && (
          <Popup
            longitude={selectedBrewery.longitude}
            latitude={selectedBrewery.latitude}
            anchor="top"
            onClose={() => setSelectedBrewery(null)}
            closeButton={false}
            closeOnClick={false}
            focusAfterOpen={false}
            className="text-sm"
          >
            <div className="space-y-1">
              <a
                href={`/brewery/${selectedBrewery.breweryId}`}
                className="font-semibold text-[#3C547A] hover:underline"
              >
                {selectedBrewery.breweryName}
              </a>
              <p className="text-xs text-slate-500">
                {selectedBrewery.city}, {selectedBrewery.state}
              </p>
            </div>
          </Popup>
        )}
      </Map>
    </div>
  );
}
