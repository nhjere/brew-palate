import { CITIES, MAX_STOPS, MIN_STOPS, MODES } from './crawlUtils';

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
export default function CrawlForm({ values, onChange, onSubmit, onUseLocation, busy, locating, error }) {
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
        <input
          id="crawl-start"
          type="text"
          value={values.address}
          onChange={(e) => set('address')(e.target.value)}
          placeholder={`An address in ${CITIES[values.city].label}`}
          className="w-full rounded-full bg-white px-4 py-2 text-sm text-[#3F4C5F] ring-1 ring-[#3C547A]/30 focus:outline-none focus:ring-2 focus:ring-[#3C547A]"
        />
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
