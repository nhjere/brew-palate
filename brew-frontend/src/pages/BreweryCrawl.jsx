import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import FullHeader from '../components/user/UserHeader';
import BreweryMap from '../components/user/BreweryMap';
import CrawlForm from '../components/user/crawl/CrawlForm';
import CrawlItinerary from '../components/user/crawl/CrawlItinerary';
import CrawlPanel from '../components/user/crawl/CrawlPanel';
import CrawlSummary from '../components/user/crawl/CrawlSummary';
import OnboardingModal from '../components/user/onboarding/OnboardingModal.jsx';
import recommenderClient from '../api/recommenderClient.js';
import {
  CITIES, DEFAULT_STOPS, MAX_STOPS, MIN_STOPS, MODES, SERVICE_RADIUS_MI,
  cityForPoint, crawlErrorMessage, fetchRoute, geocodeAddress, milesFromCity,
} from '../components/user/crawl/crawlUtils';

const MY_LOCATION = 'My location';

/** Crawl params from the URL, or null unless every required one is present and valid. */
function parseCrawlParams(sp) {
  const city = sp.get('city');
  const mode = sp.get('mode');
  const lat = Number(sp.get('lat'));
  const lng = Number(sp.get('lng'));
  const stops = Number(sp.get('stops'));
  const seed = Number(sp.get('seed') ?? 0);
  if (!CITIES[city] || !MODES[mode] || !sp.get('lat') || !sp.get('lng')) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (!Number.isInteger(stops) || stops < MIN_STOPS || stops > MAX_STOPS) return null;
  return { city, mode, stops, lat, lng, label: sp.get('label') || '', seed: Number.isInteger(seed) && seed >= 0 ? seed : 0 };
}

function toSearchParams(p) {
  const out = { city: p.city, lat: p.lat.toFixed(6), lng: p.lng.toFixed(6), stops: String(p.stops), mode: p.mode, seed: String(p.seed) };
  if (p.label) out.label = p.label;
  return new URLSearchParams(out);
}

export default function BreweryCrawl() {
  const [searchParams, setSearchParams] = useSearchParams();

  // Form state, prefilled from the URL (a shared link, or Find Breweries' "Plan a crawl").
  const [form, setForm] = useState(() => {
    const city = searchParams.get('city');
    const stops = Number(searchParams.get('stops'));
    return {
      city: CITIES[city] ? city : 'austin',
      address: searchParams.get('label') || '',
      stops: stops >= MIN_STOPS && stops <= MAX_STOPS ? stops : DEFAULT_STOPS,
      mode: MODES[searchParams.get('mode')] ? searchParams.get('mode') : 'rideshare',
    };
  });
  // Coordinates for the start, kept while the address box still shows their label.
  const [startPoint, setStartPoint] = useState(() => {
    const lat = Number(searchParams.get('lat'));
    const lng = Number(searchParams.get('lng'));
    if (!searchParams.get('lat') || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng, label: searchParams.get('label') || '' };
  });

  const [crawl, setCrawl] = useState(null);
  const [legs, setLegs] = useState([]);
  const [route, setRoute] = useState(null);
  const [loading, setLoading] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [formError, setFormError] = useState('');
  const [apiError, setApiError] = useState(null); // {code, message}
  const [showSurvey, setShowSurvey] = useState(false);

  // Panels and map/list linking. Hover wins over selection for the highlighted stop.
  const [formOpen, setFormOpen] = useState(true);
  const [crawlOpen, setCrawlOpen] = useState(true);
  const [expandedId, setExpandedId] = useState(null);
  const [hoveredId, setHoveredId] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const activeStopId = hoveredId ?? selectedId;

  const requestId = useRef(0);
  const surveyPrompted = useRef(false);

  const generate = useCallback(async (params) => {
    const id = ++requestId.current;
    setLoading(true);
    setApiError(null);
    try {
      const { data } = await recommenderClient.post('/crawl/generate', {
        city: params.city,
        start: { lat: params.lat, lng: params.lng, label: params.label || null },
        stops: params.stops,
        mode: params.mode,
        seed: params.seed,
      });
      const directions = await fetchRoute(data.mode, [data.start, ...data.stops.map((s) => s.brewery)]);
      if (id !== requestId.current) return; // a newer request replaced this one
      setCrawl(data);
      setRoute(directions?.geometry ?? null);
      setLegs(directions?.legs ?? data.stops.map((s) => ({ miles: s.distanceFromPrevMiles, minutes: null })));
      setExpandedId(data.stops[0]?.brewery.breweryId ?? null);
      setSelectedId(null);
      setHoveredId(null);
      setFormOpen(false); // the form folds into a one-line summary to give the stops room
      setCrawlOpen(true);
    } catch (err) {
      if (id !== requestId.current) return;
      const code = err.response?.data?.detail?.code ?? null;
      setCrawl(null);
      setRoute(null);
      setApiError({ code, message: crawlErrorMessage(err, params.mode) });
      setCrawlOpen(true);
      if (code === 'NO_PROFILE' && !surveyPrompted.current) {
        surveyPrompted.current = true;
        setShowSurvey(true);
      }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  // The URL drives generation: a shared link, Generate and Regenerate all land here.
  const urlKey = searchParams.toString();
  useEffect(() => {
    const params = parseCrawlParams(searchParams);
    if (params) generate(params);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey, generate]);

  const handleSubmit = async () => {
    setFormError('');
    const address = form.address.trim();
    if (!address) {
      setFormError('Enter a start address or use your location.');
      return;
    }

    let start = startPoint && startPoint.label === form.address ? startPoint : null;
    if (!start) {
      setResolving(true);
      try {
        start = await geocodeAddress(address, form.city);
      } catch {
        start = null;
      } finally {
        setResolving(false);
      }
      if (!start) {
        setFormError("We couldn't find that address. Try adding a street number or zip code.");
        return;
      }
      setStartPoint(start);
      setForm((f) => ({ ...f, address: start.label }));
    }

    const miles = milesFromCity(form.city, start.lat, start.lng);
    if (miles > SERVICE_RADIUS_MI) {
      setFormError(
        `That start is ${Math.round(miles)} miles from ${CITIES[form.city].label}. Pick one within ${SERVICE_RADIUS_MI} miles.`,
      );
      return;
    }

    const params = { ...form, lat: start.lat, lng: start.lng, label: start.label, seed: 0 };
    const next = toSearchParams(params);
    if (next.toString() === urlKey) generate(params); // same URL won't re-trigger the effect
    else setSearchParams(next);
  };

  const handleRegenerate = () => {
    const current = parseCrawlParams(searchParams);
    if (current) setSearchParams(toSearchParams({ ...current, seed: current.seed + 1 }));
  };

  const handleUseLocation = () => {
    setFormError('');
    if (!navigator.geolocation) {
      setFormError("Your browser can't share its location. Enter an address instead.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        const city = cityForPoint(coords.latitude, coords.longitude);
        if (!city) {
          const nearest = Object.keys(CITIES).reduce((a, b) =>
            milesFromCity(a, coords.latitude, coords.longitude) <= milesFromCity(b, coords.latitude, coords.longitude) ? a : b);
          const miles = Math.round(milesFromCity(nearest, coords.latitude, coords.longitude));
          setFormError(
            `You're about ${miles} miles from ${CITIES[nearest].label}. Crawls are available within ${SERVICE_RADIUS_MI} miles of Austin or Chicago, so enter an address there instead.`,
          );
          return;
        }
        setStartPoint({ lat: coords.latitude, lng: coords.longitude, label: MY_LOCATION });
        setForm((f) => ({ ...f, city, address: MY_LOCATION }));
      },
      () => {
        setLocating(false);
        setFormError("We couldn't get your location. Check your browser's location permission, or enter an address.");
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  };

  const closeSurvey = () => {
    setShowSurvey(false);
    const params = parseCrawlParams(searchParams);
    if (params) generate(params);
  };

  const mapCenter = useMemo(() => {
    if (crawl) return { lat: crawl.start.lat, lng: crawl.start.lng };
    if (startPoint && startPoint.label === form.address) return { lat: startPoint.lat, lng: startPoint.lng };
    return { lat: CITIES[form.city].lat, lng: CITIES[form.city].lng };
  }, [crawl, startPoint, form.address, form.city]);

  const mapStops = useMemo(
    () => crawl?.stops.map((s) => ({
      breweryId: s.brewery.breweryId, order: s.order, name: s.brewery.name, city: s.brewery.city,
      state: s.brewery.state, lat: s.brewery.lat, lng: s.brewery.lng,
      detail: s.recType === 'beers' && s.beers[0]
        ? `Top pick: ${s.beers[0].name} (${s.beers[0].matchPct}% match)`
        : s.styleSuggestion?.text,
    })),
    [crawl],
  );

  // Clicking a pin opens its row in the list; expanding a row pins its popup on the map.
  const selectStop = (id) => {
    setSelectedId(id);
    if (!id) return;
    setExpandedId(id);
    setCrawlOpen(true);
    requestAnimationFrame(() =>
      document.getElementById(`crawl-stop-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const toggleStop = (id) => {
    const opening = expandedId !== id;
    setExpandedId(opening ? id : null);
    setSelectedId(opening ? id : null);
  };

  const formSummary = (
    <span className="block truncate">
      <span className="font-semibold">{CITIES[form.city].label}</span> · {form.stops} stops · {MODES[form.mode].label}
      {form.address && <span className="text-[#6E7F99]"> · from {form.address}</span>}
    </span>
  );

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden w-full overflow-x-hidden bg-white flex flex-col">
      <FullHeader />

      {/* Mobile: title, form, map, stops (stacked). Desktop: sidebar of panels beside a full-height map. */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-4 lg:gap-6 px-4 md:px-8 pt-2 pb-4">
        <aside className="contents lg:flex lg:flex-col lg:gap-3 lg:w-[380px] lg:flex-shrink-0 lg:min-h-0 lg:overflow-y-auto no-scrollbar">
          <div className="order-1">
            <h1 className="text-lg text-[#8C6F52] font-bold">Brewery Crawl</h1>
            <p className="text-sm text-[#6E7F99]">A route of breweries picked for your taste.</p>
          </div>

          <div className="order-2">
            <CrawlPanel
              title="Plan your crawl"
              open={formOpen}
              onToggle={() => setFormOpen((v) => !v)}
              summary={formSummary}
            >
              <CrawlForm
                values={form}
                onChange={setForm}
                onSubmit={handleSubmit}
                onUseLocation={handleUseLocation}
                busy={loading || resolving}
                locating={locating}
                error={formError}
              />
            </CrawlPanel>
          </div>

          <div className={`order-4 flex flex-col ${crawlOpen ? 'lg:flex-1 lg:min-h-0' : ''}`}>
            <CrawlPanel
              title={crawl ? `Your crawl · ${crawl.stops.length} stops` : 'Your crawl'}
              open={crawlOpen}
              onToggle={() => setCrawlOpen((v) => !v)}
              summary={crawl ? <span className="block truncate">{crawl.stops.map((s) => s.brewery.name).join(' → ')}</span> : null}
              grow
            >
              {loading && !crawl ? (
                <div className="flex flex-col items-center py-8 space-y-3">
                  <div className="animate-spin rounded-full h-10 w-10 border-[3px] border-[#8C6F52]/40 border-t-[#8C6F52]" />
                  <p className="text-sm font-medium text-[#3F4C5F]">Building your crawl…</p>
                </div>
              ) : apiError ? (
                <div className="space-y-3">
                  <p role="alert" className="text-sm text-[#3F4C5F]">{apiError.message}</p>
                  {apiError.code === 'NO_PROFILE' && (
                    <button
                      type="button"
                      onClick={() => setShowSurvey(true)}
                      className="!rounded-full !border-0 bg-[#8C6F52] !px-5 !py-2 text-sm font-semibold uppercase tracking-wide text-white hover:bg-[#75593f] transition-colors"
                    >
                      Take the taste survey
                    </button>
                  )}
                </div>
              ) : crawl ? (
                <div className={loading ? 'opacity-50 pointer-events-none transition-opacity' : 'transition-opacity'}>
                  <CrawlItinerary
                    crawl={crawl}
                    legs={legs}
                    expandedId={expandedId}
                    activeId={activeStopId}
                    onToggle={toggleStop}
                    onHover={setHoveredId}
                  />
                </div>
              ) : (
                <p className="text-sm text-[#6E7F99]">
                  Pick a city and a start point, then generate a crawl. Each stop shows beers matched to your taste,
                  or a style to look for at breweries we don't have menus for yet.
                </p>
              )}
            </CrawlPanel>
          </div>
        </aside>

        <main className="order-3 relative h-[55vh] lg:h-auto lg:flex-1 min-h-[320px] overflow-hidden rounded-xl ring-1 ring-[#3C547A]/25 shadow-sm">
          <BreweryMap
            className="absolute inset-0"
            center={mapCenter}
            stops={mapStops}
            route={route}
            activeStopId={activeStopId}
            onStopHover={setHoveredId}
            onStopSelect={selectStop}
          />

          {crawl && (
            <div className="absolute top-3 left-3 right-3 z-10 pointer-events-none">
              <div className="pointer-events-auto inline-block max-w-full">
                <CrawlSummary crawl={crawl} legs={legs} onRegenerate={handleRegenerate} regenerating={loading} />
              </div>
            </div>
          )}

          {loading && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 rounded-full bg-white/95 px-4 py-2 text-sm font-medium text-[#3F4C5F] shadow-lg">
              <span className="animate-spin rounded-full h-4 w-4 border-2 border-[#8C6F52]/40 border-t-[#8C6F52]" />
              Building your crawl…
            </div>
          )}
        </main>
      </div>

      {showSurvey && <OnboardingModal onClose={closeSurvey} />}
    </div>
  );
}
