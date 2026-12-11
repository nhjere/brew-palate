import { ChevronDownIcon } from '@heroicons/react/20/solid';
import { ArrowTopRightOnSquareIcon, MapIcon } from '@heroicons/react/16/solid';
import { formatMinutes, googleDirectionsUrl, lyftRideUrl, MODES, uberRideUrl } from './crawlUtils';

function formatAbv(abv) {
  return abv == null ? null : `${(abv * 100).toFixed(1)}% ABV`;
}

function legText(leg, mode, first) {
  const from = first ? 'from start' : 'from last stop';
  if (leg.minutes == null) return `${leg.miles.toFixed(1)} mi ${from}`;
  return `${leg.miles.toFixed(1)} mi · ${formatMinutes(leg.minutes)} ${MODES[mode].verb}`;
}

function ActionLink({ href, children, primary = false }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${
        primary
          ? 'bg-[#3C547A] !text-white hover:bg-[#314466]'
          : 'bg-white ring-1 ring-[#3C547A]/40 !text-[#3C547A] hover:bg-[#eef2f7]'
      }`}
    >
      {children}
    </a>
  );
}

// One crawl stop as an accordion row. The header (number, name, rec type, leg)
// expands to the address, the beer picks or style tip, and actions for getting
// there. Hovering the row highlights its pin on the map.
// `from` is the previous point ({lat, lng}): the start for stop 1.
export default function StopCard({ stop, leg, mode, color, from, expanded, active, onToggle, onHover }) {
  const { brewery } = stop;
  const address = [brewery.street, brewery.city, brewery.state].filter(Boolean).join(', ');
  const isBeers = stop.recType === 'beers';
  const hasFavorite = isBeers && stop.beers.some((b) => b.isFavorite);

  return (
    <li
      id={`crawl-stop-${brewery.breweryId}`}
      onMouseEnter={() => onHover(brewery.breweryId)}
      onMouseLeave={() => onHover(null)}
      style={{ borderLeftColor: color }}
      className={`bg-white border border-l-4 transition-shadow ${
        active ? 'border-y-[#3C547A] border-r-[#3C547A] shadow-md' : 'border-y-slate-200 border-r-slate-200 shadow-sm'
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full items-start gap-3 !rounded-none !border-0 !px-3 !py-2.5 text-left bg-transparent focus:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#3C547A]/50"
      >
        <span
          style={{ backgroundColor: color }}
          className={`mt-0.5 flex-shrink-0 flex items-center justify-center w-8 h-8 rounded-full text-white text-sm font-bold transition-transform ${
            active ? 'scale-110 ring-2 ring-black/15' : ''
          }`}
        >
          {stop.order}
        </span>
        <span className="min-w-0 flex-1">
          {/* Names wrap to two lines instead of truncating */}
          <span className="block font-semibold leading-snug text-[#3C547A] line-clamp-2">{brewery.name}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E7F99]">
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                isBeers ? 'bg-[#3C547A] text-white' : 'bg-[#E0D4C2] text-[#8C6F52]'
              }`}
            >
              {isBeers ? (hasFavorite ? 'Picks · favorite' : 'Picks') : 'Style tip'}
            </span>
            <span>{legText(leg, mode, stop.order === 1)}</span>
          </span>
        </span>
        <ChevronDownIcon
          className={`mt-1.5 flex-shrink-0 w-5 h-5 text-[#6E7F99] transition-transform ${expanded ? 'rotate-180' : ''}`}
        />
      </button>

      {expanded && (
        <div className="px-3 pb-3 pl-14 space-y-3">
          {address && <p className="text-xs text-slate-500">{address} · ~{stop.minutesAtStop} min here</p>}

          {isBeers ? (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#3C547A]">BrewPalate picks</p>
              <ul className="mt-1 space-y-1.5">
                {stop.beers.map((beer) => (
                  <li key={beer.beerId} className="flex items-start justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-[#3F4C5F]">
                        {beer.name}
                        {beer.isFavorite && (
                          <span className="ml-2 rounded-full bg-[#3C547A] text-white text-[10px] font-semibold uppercase px-2 py-0.5 align-middle">
                            Your favorite
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        {[beer.style, formatAbv(beer.abv), beer.ibu != null ? `${Math.round(beer.ibu)} IBU` : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <span className="flex-shrink-0 text-xs font-semibold text-[#3C547A]">{beer.matchPct}%</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wide text-[#8C6F52]">Style suggestion</p>
              <p className="mt-1 text-sm font-medium text-[#3F4C5F]">{stop.styleSuggestion?.text}</p>
              <p className="text-xs text-slate-500">{stop.styleSuggestion?.reason}</p>
            </div>
          )}

          {/* Getting there */}
          <div className="flex flex-wrap gap-1.5">
            <ActionLink href={googleDirectionsUrl(from, brewery, mode)} primary>
              <MapIcon className="w-3.5 h-3.5" />
              Directions
            </ActionLink>
            {mode === 'rideshare' && (
              <>
                <ActionLink href={uberRideUrl(brewery, brewery.name)}>Uber</ActionLink>
                <ActionLink href={lyftRideUrl(brewery)}>Lyft</ActionLink>
              </>
            )}
            <ActionLink href={`/brewery/${brewery.breweryId}`}>
              Brewery page
              <ArrowTopRightOnSquareIcon className="w-3 h-3" />
            </ActionLink>
          </div>
        </div>
      )}
    </li>
  );
}
