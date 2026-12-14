import { useState } from 'react';
import { ArrowPathIcon, LinkIcon, MapIcon } from '@heroicons/react/20/solid';
import { formatMinutes, googleRouteUrl, MODES } from './crawlUtils';

function Stat({ value, label, emphasis = false }) {
  return (
    <div className="min-w-0">
      <p className={`font-bold leading-tight ${emphasis ? 'text-xl text-[#8C6F52]' : 'text-lg text-[#3F4C5F]'}`}>{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-[#6E7F99]">{label}</p>
    </div>
  );
}

const BUTTON =
  'inline-flex items-center gap-1.5 !rounded-full !px-3 !py-1.5 text-sm font-medium !border-0 ring-1 bg-white transition-colors';

// Floating card over the map: totals, then Regenerate, Copy link and the whole
// route in Google Maps. `legs` has one {miles, minutes} per stop; minutes is
// null when routing failed, so travel time is unknown.
export default function CrawlSummary({ crawl, legs, onRegenerate, regenerating }) {
  const [copied, setCopied] = useState(false);

  const totalMiles = legs.reduce((sum, leg) => sum + leg.miles, 0);
  const routed = legs.every((leg) => leg.minutes != null);
  const travelMinutes = routed ? legs.reduce((sum, leg) => sum + leg.minutes, 0) : null;
  const stopMinutes = crawl.stops.reduce((sum, s) => sum + s.minutesAtStop, 0);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this link:', window.location.href);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-white/95 backdrop-blur px-4 py-2.5 shadow-lg ring-1 ring-[#3C547A]/15">
      <Stat value={crawl.stops.length} label="stops" />
      <Stat value={`${totalMiles.toFixed(1)} mi`} label={routed ? `${MODES[crawl.mode].label} route` : 'straight line'} />
      <Stat value={routed ? formatMinutes(travelMinutes) : '—'} label={`${MODES[crawl.mode].verb} time`} />
      <Stat value={formatMinutes(stopMinutes)} label="at stops" />
      {routed && <Stat value={formatMinutes(travelMinutes + stopMinutes)} label="total" emphasis />}

      <div className="flex flex-wrap gap-2 ml-auto">
        <a
          href={googleRouteUrl(crawl.start, crawl.stops.map((s) => s.brewery), crawl.mode)}
          target="_blank"
          rel="noopener noreferrer"
          title="Open the whole route, with every stop, in Google Maps"
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold bg-[#3C547A] !text-white hover:bg-[#314466] transition-colors"
        >
          <MapIcon className="w-4 h-4" />
          Open in Google Maps
        </a>
        <button
          type="button"
          onClick={onRegenerate}
          disabled={regenerating}
          title="Generate a different crawl with the same settings"
          className={`${BUTTON} ring-[#8C6F52] text-[#8C6F52] hover:bg-[#f6eee7] disabled:opacity-50`}
        >
          <ArrowPathIcon className={`w-4 h-4 ${regenerating ? 'animate-spin' : ''}`} />
          Regenerate
        </button>
        <button
          type="button"
          onClick={copyLink}
          className={`${BUTTON} ring-[#3C547A] text-[#3C547A] hover:bg-[#eef2f7]`}
        >
          <LinkIcon className="w-4 h-4" />
          {copied ? 'Copied!' : 'Copy link'}
        </button>
      </div>
    </div>
  );
}
