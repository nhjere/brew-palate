import Map, { Layer, Marker, Popup, Source } from "react-map-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlagIcon } from "@heroicons/react/24/solid";
import beer27 from "../../assets/beer-27.svg";
import beerkeg from "../../assets/beer-keg-real.svg";
import houseIcon from "../../assets/house_icon.svg";

const ROUTE_LAYER = {
  id: "crawl-route",
  type: "line",
  layout: { "line-join": "round", "line-cap": "round" },
  paint: { "line-color": "#3C547A", "line-width": 4, "line-opacity": 0.85 },
};

// Crawl props are all optional; without them the map renders exactly as on Find Breweries.
// - stops: [{breweryId, order, name, city, state, lat, lng, detail}] in route order
// - route: GeoJSON LineString feature
// - activeStopId / onStopHover(id|null) / onStopSelect(id): hover and click linking with a list
// - className: sizing for the map box (default h-[480px])
export default function BreweryMap({
  breweries = [], center, stops, route,
  activeStopId = null, onStopHover, onStopSelect, className = "h-[480px]",
}) {
  const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;
  const mapRef = useRef(null);
  const hasStops = Boolean(stops?.length);

  const [selectedBrewery, setSelectedBrewery] = useState(null);
  const [viewState, setViewState] = useState({
    longitude: center.lng,
    latitude: center.lat,
    zoom: 10,
  });

  useEffect(() => {
    if (center && !hasStops) {
      setViewState(prev => ({
        ...prev,
        longitude: center.lng,
        latitude: center.lat,
      }));
    }
  }, [center, hasStops]);

  // Frame the start and every stop when a crawl is shown.
  const fitToStops = useCallback(() => {
    const map = mapRef.current;
    if (!map || !hasStops || !center) return;
    const lngs = [center.lng, ...stops.map((s) => s.lng)];
    const lats = [center.lat, ...stops.map((s) => s.lat)];
    map.fitBounds(
      [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
      { padding: { top: 110, bottom: 50, left: 50, right: 50 }, maxZoom: 15, duration: 800 },
    );
  }, [stops, center, hasStops]);

  useEffect(() => {
    fitToStops();
  }, [fitToStops]);

  if (!center) return null;

  const activeStop = hasStops ? stops.find((s) => s.breweryId === activeStopId) : null;

  return (
    <div className={`${className} w-full overflow-hidden bg-[#e7edf5] ring-1 ring-[#3C547A]/15 shadow-sm`}>
      <Map
        ref={mapRef}
        onLoad={fitToStops}
        mapboxAccessToken={MAPBOX_TOKEN}
        mapStyle="mapbox://styles/nhjere/cmddl0xe202l201s42sekazqp"
        style={{ width: "100%", height: "100%" }}
        {...viewState}
        onMove={(evt) => setViewState(evt.viewState)}
        onClick={(event) => {
          const clicked = event.originalEvent?.target;
          if (!clicked?.closest?.("button.map-pin-button")) {
            setSelectedBrewery(null);
            if (hasStops) onStopSelect?.(null);
          }
        }}
      >
        {/* Start marker: a flag for crawls, the house for Find Breweries */}
        <Marker longitude={center.lng} latitude={center.lat} anchor="bottom" style={{ zIndex: 1 }}>
          {hasStops ? (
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

        {route && (
          <Source id="crawl-route" type="geojson" data={route}>
            <Layer {...ROUTE_LAYER} />
          </Source>
        )}

        {/* Crawl stops, numbered in route order. Styles go on inner spans:
            index.css resets button.map-pin-button with all: unset. */}
        {stops?.map((stop) => {
          const active = stop.breweryId === activeStopId;
          return (
            <Marker
              key={stop.breweryId}
              longitude={stop.lng}
              latitude={stop.lat}
              anchor="center"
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
                  className={`flex items-center justify-center w-10 h-10 rounded-full border-[3px] border-white text-base font-extrabold text-white shadow-lg shadow-black/30 transition-transform duration-150 ${
                    active ? "bg-[#3C547A] scale-125" : "bg-[#8C6F52]"
                  }`}
                >
                  {stop.order}
                </span>
              </button>
            </Marker>
          );
        })}

        {activeStop && (
          <Popup
            longitude={activeStop.lng}
            latitude={activeStop.lat}
            anchor="bottom"
            offset={30}
            closeButton={false}
            closeOnClick={false}
            focusAfterOpen={false}
            className="text-sm"
          >
            <div className="space-y-0.5 max-w-[220px]">
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#8C6F52]">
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
