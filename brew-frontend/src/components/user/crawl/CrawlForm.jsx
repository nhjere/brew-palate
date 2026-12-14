import { useEffect, useRef, useState } from 'react';
import { MapPinIcon } from '@heroicons/react/16/solid';
import { CITIES, MAX_STOPS, MIN_STOPS, MODES, searchAddresses } from './crawlUtils';

// Start field with Mapbox suggestions as you type (biased toward the city).
// Picking one hands its coordinates to the page, so Generate needs no lookup.
function AddressInput({ value, city, onType, onPick }) {
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const typed = useRef(false); // only search after the user types, not after a pick

  useEffect(() => {
    const query = value.trim();
    if (!typed.current || query.length < 3) {
      setSuggestions([]);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const results = await searchAddresses(query, city, controller.signal);
        setSuggestions(results);
        setHighlight(-1);
        setOpen(results.length > 0);
      } catch {
        // aborted or offline; the field still works without suggestions
      }
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [value, city]);

  const pick = (s) => {
    typed.current = false;
    setOpen(false);
    setSuggestions([]);
    onPick(s);
  };

  const onKeyDown = (e) => {
    if (!open || !suggestions.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => (h + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => (h <= 0 ? suggestions.length - 1 : h - 1));
    } else if (e.key === 'Enter' && highlight >= 0) {
      e.preventDefault(); // pick instead of submitting the form
      pick(suggestions[highlight]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <input
        id="crawl-start"
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls="crawl-start-suggestions"
        aria-autocomplete="list"
        autoComplete="off"
        value={value}
        onChange={(e) => {
          typed.current = true;
          onType(e.target.value);
        }}
        onKeyDown={onKeyDown}
        onFocus={() => suggestions.length && setOpen(true)}
        onBlur={() => setOpen(false)}
        placeholder={`An address or place in ${CITIES[city].label}`}
        className="w-full rounded-full bg-white px-4 py-2 text-sm text-[#3F4C5F] ring-1 ring-[#3C547A]/30 focus:outline-none focus:ring-2 focus:ring-[#3C547A]"
      />
      {open && (
        <ul
          id="crawl-start-suggestions"
          role="listbox"
          className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl bg-white shadow-lg ring-1 ring-[#3C547A]/20"
        >
          {suggestions.map((s, i) => (
            <li
              key={s.id}
              role="option"
              aria-selected={i === highlight}
              onMouseDown={(e) => {
                e.preventDefault(); // keep focus so the click lands before blur closes the list
                pick(s);
              }}
              onMouseEnter={() => setHighlight(i)}
              className={`flex cursor-pointer items-start gap-2 px-3 py-2 ${i === highlight ? 'bg-[#eef2f7]' : ''}`}
            >
              <MapPinIcon className="mt-0.5 h-4 w-4 flex-shrink-0 text-[#6E7F99]" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-[#3F4C5F]">{s.label}</span>
                {s.detail && <span className="block truncate text-xs text-slate-500">{s.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Toggle({ options, value, onChange, name }) {
  return (
    <div role="radiogroup" aria-label={name} className="grid grid-flow-col auto-cols-fr rounded-full bg-white ring-1 ring-[#3C547A]/30 p-1">
      {Object.entries(options).map(([key, opt]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          onClick={() => onChange(key)}
          className={`!rounded-full !border-0 !px-3 !py-1.5 text-sm font-medium transition-colors ${
            value === key ? 'bg-[#3C547A] text-white' : 'text-[#3C547A] hover:bg-[#eef2f7]'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

// Crawl settings. State lives in the page; this only renders and reports changes.
export default function CrawlForm({ values, onChange, onSubmit, onUseLocation, onPickPlace, busy, locating, error }) {
  const set = (key) => (val) => onChange({ ...values, [key]: val });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="space-y-3"
    >
      <div>
        <label className="block text-xs font-semibold uppercase tracking-wide text-[#6E7F99] mb-1.5">City</label>
        <Toggle name="City" options={CITIES} value={values.city} onChange={set('city')} />
      </div>

      <div>
        <label htmlFor="crawl-start" className="block text-xs font-semibold uppercase tracking-wide text-[#6E7F99] mb-1.5">
          Start
        </label>
        <AddressInput value={values.address} city={values.city} onType={set('address')} onPick={onPickPlace} />
        <button
          type="button"
          onClick={onUseLocation}
          disabled={locating}
          className="mt-1 !p-0 !border-0 bg-transparent text-sm font-medium text-[#3C547A] hover:underline disabled:opacity-50"
        >
          {locating ? 'Finding you…' : 'Use my location'}
        </button>
      </div>

      <div>
        <label htmlFor="crawl-stops" className="flex justify-between text-xs font-semibold uppercase tracking-wide text-[#6E7F99] mb-1.5">
          <span>Stops</span>
          <span className="text-[#3F4C5F]">{values.stops}</span>
        </label>
        <input
          id="crawl-stops"
          type="range"
          min={MIN_STOPS}
          max={MAX_STOPS}
          value={values.stops}
          onChange={(e) => set('stops')(Number(e.target.value))}
          className="w-full accent-[#3C547A]"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold uppercase tracking-wide text-[#6E7F99] mb-1.5">Getting around</label>
        <Toggle name="Travel mode" options={MODES} value={values.mode} onChange={set('mode')} />
      </div>

      {error && (
        <p role="alert" className="text-sm bg-red-50 border border-red-200 text-red-700 px-3 py-2">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="w-full !rounded-full !border-0 bg-[#8C6F52] !px-5 !py-2.5 text-sm font-semibold uppercase tracking-wide text-white hover:bg-[#75593f] disabled:opacity-50 transition-colors"
      >
        {busy ? 'Building your crawl…' : 'Generate crawl'}
      </button>
    </form>
  );
}
