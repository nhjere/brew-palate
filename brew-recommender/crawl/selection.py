"""Pick the crawl's breweries: top N by score, with seeded jitter and the catalogued-stop rule."""
import hashlib

from crawl.config import SEED_JITTER
from crawl.scoring import ScoredBrewery


def seed_jitter(seed: int, brewery_id: str) -> float:
    """Deterministic offset in [-SEED_JITTER, +SEED_JITTER] for this seed and brewery.

    Uses sha256 rather than hash(), which is salted per process: the same URL
    has to give the same crawl after a restart.
    """
    if seed <= 0:
        return 0.0
    digest = hashlib.sha256(f"{seed}:{brewery_id}".encode()).digest()
    unit = int.from_bytes(digest[:8], "big") / 2**64  # [0, 1)
    return (unit * 2 - 1) * SEED_JITTER


def select_stops(scored: list[ScoredBrewery], n: int, seed: int = 0) -> list[ScoredBrewery]:
    """Top n breweries by score (plus jitter when seed > 0).

    If none of the picks has beers to recommend but a catalogued brewery is in
    range, the lowest-ranked pick is swapped for the best catalogued one.
    """
    ranked = sorted(
        scored,
        key=lambda s: (-(s.score + seed_jitter(seed, s.candidate.brewery_id)), s.candidate.brewery_id),
    )
    picks = ranked[:n]
    if picks and not any(s.catalogued for s in picks):
        best_catalogued = next((s for s in ranked[n:] if s.catalogued), None)
        if best_catalogued is not None:
            picks[-1] = best_catalogued
    return picks
