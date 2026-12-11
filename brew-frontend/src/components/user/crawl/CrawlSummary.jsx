import { useState } from 'react';
import { ArrowPathIcon, LinkIcon } from '@heroicons/react/20/solid';
import { formatMinutes, MODES } from './crawlUtils';

// Floating card over the map: totals plus Regenerate and Copy link.
// `legs` has one {miles, minutes} per stop; minutes is null when routing failed.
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

  const stat = (value, label) => (
    <div className="min-w-0">
      <p className="text-lg font-bold leading-tight text-[#3F4C5F]">{value}</p>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-[#6E7F99]">{label}</p>
    </div>
  );

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-white/95 backdrop-blur px-4 py-2.5 shadow-lg ring-1 ring-[#3C547A]/15">
      {stat(crawl.stops.length, 'stops')}
      {stat(`${totalMiles.toFixed(1)} mi`, routed ? `${MODES[crawl.mode].label.toLowerCase()} route` : 'straight line')}
      {stat(
        routed ? formatMinutes(travelMinutes + stopMinutes) : formatMinutes(stopMinutes),
        routed ? `total · ${formatMinutes(travelMinutes)} travel` : 'at stops + travel',
      )}
      <div className="flex gap-2 ml-auto">
        <button
          type="button"
          onClick={onRegenerate}
          disabled={regenerating}
          title="Generate a different crawl with the same settings"
          className="inline-flex items-center gap-1.5 !rounded-full !px-3 !py-1.5 text-sm font-medium !border-0 ring-1 ring-[#8C6F52] bg-white text-[#8C6F52] hover:bg-[#f6eee7] disabled:opacity-50 transition-colors"
        >
          <ArrowPathIcon className={`w-4 h-4 ${regenerating ? 'animate-spin' : ''}`} />
          Regenerate
        </button>
        <button
          type="button"
          onClick={copyLink}
          className="inline-flex items-center gap-1.5 !rounded-full !px-3 !py-1.5 text-sm font-medium !border-0 ring-1 ring-[#3C547A] bg-white text-[#3C547A] hover:bg-[#eef2f7] transition-colors"
        >
          <LinkIcon className="w-4 h-4" />
          {copied ? 'Copied!' : 'Copy link'}
        </button>
      </div>
    </div>
  );
}
