import StopCard from './StopCard';
import { stopColor } from './crawlUtils';

// The stop list as an accordion. Expanding and hovering are owned by the page
// so the map and the list stay in sync.
export default function CrawlItinerary({ crawl, legs, expandedId, activeId, onToggle, onHover }) {
  return (
    <div className="space-y-3">
      {crawl.warnings.some((w) => w.startsWith('ONLY_')) && (
        <p className="text-sm bg-[#faf6f0] border border-[#E0D4C2] text-[#8C6F52] px-3 py-2">
          Only {crawl.stops.length} breweries are in range, so your crawl is shorter than requested.
        </p>
      )}
      <ol className="space-y-2">
        {crawl.stops.map((stop, i) => (
          <StopCard
            key={stop.brewery.breweryId}
            stop={stop}
            leg={legs[i]}
            mode={crawl.mode}
            color={stopColor(i, crawl.stops.length)}
            from={i === 0 ? crawl.start : crawl.stops[i - 1].brewery}
            expanded={expandedId === stop.brewery.breweryId}
            active={activeId === stop.brewery.breweryId}
            onToggle={() => onToggle(stop.brewery.breweryId)}
            onHover={onHover}
          />
        ))}
      </ol>
    </div>
  );
}
