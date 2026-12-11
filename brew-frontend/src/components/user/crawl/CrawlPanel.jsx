import { ChevronDownIcon, ChevronUpIcon } from '@heroicons/react/20/solid';

// Collapsible sidebar panel in the dashboard's PanelShell style, but controlled
// so the page can collapse it (e.g. the form after a crawl is generated).
// `summary` shows under the header while collapsed. `grow` lets the panel take
// the sidebar's leftover height and scroll its body inside.
export default function CrawlPanel({ title, open, onToggle, summary, grow = false, children }) {
  return (
    <section
      className={`w-full bg-[#f2f2f2] shadow-md border border-[#d7d7d7] flex flex-col ${
        grow && open ? 'lg:flex-1 lg:min-h-0' : 'flex-shrink-0'
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between !rounded-none !border-0 px-4 py-3 bg-[#445A7D] text-white font-semibold focus:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70"
      >
        <span className="tracking-[0.12em] uppercase text-sm">{title}</span>
        {open ? <ChevronUpIcon className="w-5 h-5" /> : <ChevronDownIcon className="w-5 h-5" />}
      </button>

      {!open && summary && (
        <button
          type="button"
          onClick={onToggle}
          className="w-full text-left !rounded-none !border-0 !px-4 !py-2.5 text-sm text-[#3F4C5F] bg-transparent hover:bg-white/60"
        >
          {summary}
        </button>
      )}

      {open && (
        <div className={`px-4 py-4 ${grow ? 'lg:flex-1 lg:min-h-0 lg:overflow-y-auto custom-scrollbar' : ''}`}>
          {children}
        </div>
      )}
    </section>
  );
}
