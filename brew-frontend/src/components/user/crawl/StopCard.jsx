import { ChevronDownIcon } from '@heroicons/react/20/solid';
import { formatMinutes, MODES } from './crawlUtils';

function formatAbv(abv) {
  return abv == null ? null : `${(abv * 100).toFixed(1)}% ABV`;
}

function legText(leg, mode, first) {
  const from = first ? 'from start' : 'from last stop';
  if (leg.minutes == null) return `${leg.miles.toFixed(1)} mi ${from}`;
  return `${leg.miles.toFixed(1)} mi · ${formatMinutes(leg.minutes)} ${MODES[mode].verb}`;
}

// One crawl stop as an accordion row: a compact header (number, name, leg,
// rec type) that expands to the address and the beer picks or style tip.
// Hovering the row highlights its pin on the map.
export default function StopCard({ stop, leg, mode, expanded, active, onToggle, onHover }) {
  const { brewery } = stop;
  const address = [brewery.street, brewery.city, brewery.state].filter(Boolean).join(', ');
  const isBeers = stop.recType === 'beers';

  return (
    <li
      id={`crawl-stop-${brewery.breweryId}`}
      onMouseEnter={() => onHover(brewery.breweryId)}
      onMouseLeave={() => onHover(null)}
      className={`bg-white border transition-colors ${
        active ? 'border-[#3C547A] shadow-md' : 'border-slate-200 shadow-sm'
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="flex w-full items-center gap-3 !rounded-none !border-0 !px-3 !py-2.5 text-left bg-transparent"
      >
        <span
          className={`flex-shrink-0 flex items-center justify-center w-8 h-8 rounded-full text-white text-sm font-bold ${
            active ? 'bg-[#3C547A]' : 'bg-[#8C6F52]'
          }`}
        >
          {stop.order}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold text-[#3C547A]">{brewery.name}</span>
          <span className="block text-xs text-[#6E7F99]">{legText(leg, mode, stop.order === 1)}</span>
        </span>
        <span
          className={`flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            isBeers ? 'bg-[#3C547A] text-white' : 'bg-[#E0D4C2] text-[#8C6F52]'
          }`}
        >
          {isBeers ? 'Picks' : 'Style tip'}
        </span>
        <ChevronDownIcon
          className={`flex-shrink-0 w-5 h-5 text-[#6E7F99] transition-transform ${expanded ? 'rotate-180' : ''}`}
        />
      </button>

      {expanded && (
        <div className="px-3 pb-3 pl-14 space-y-2">
          <p className="text-xs text-slate-500">
            {address && <>{address} · </>}~{stop.minutesAtStop} min here ·{' '}
            <a
              href={`/brewery/${brewery.breweryId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-[#3C547A] hover:underline"
            >
              Brewery page
            </a>
          </p>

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
                          <span className="ml-2 rounded-full bg-[#E0D4C2] text-[#8C6F52] text-[10px] font-semibold uppercase px-2 py-0.5 align-middle">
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
        </div>
      )}
    </li>
  );
}
