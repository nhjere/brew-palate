"""Per-beer similarity, brewery fit, and the combined brewery score."""
from dataclasses import dataclass, field
from statistics import median

import numpy as np
import pandas as pd

from crawl.candidates import Candidate
from crawl.config import BEERS_PER_STOP, MAX_FAVORITES_PER_STOP, W_FIT, W_PROX

ELO_BASELINE = 1500.0
FIT_TOP_K = 3


@dataclass
class ScoredBeer:
    beer_id: str
    name: str
    style: str | None
    abv: float | None
    ibu: float | None
    similarity: float
    elo: float | None  # the user's Elo for this beer, if they've compared it

    @property
    def is_favorite(self) -> bool:
        return self.elo is not None and self.elo > ELO_BASELINE


@dataclass
class ScoredBrewery:
    candidate: Candidate
    beers: list[ScoredBeer] = field(default_factory=list)  # best match first; disliked beers removed
    fit: float = 0.0
    proximity: float = 0.0
    score: float = 0.0

    @property
    def catalogued(self) -> bool:
        """Has at least one beer to recommend (after dropping beers the user ranked below 1500)."""
        return bool(self.beers)


def beer_similarities(profile: np.ndarray, beer_vectors: pd.DataFrame) -> pd.Series:
    """Cosine similarity of every catalog beer to the profile, indexed by beer_id."""
    mat = beer_vectors.values
    norms = np.linalg.norm(mat, axis=1) * (np.linalg.norm(profile) or 1.0)
    sims = np.divide(mat @ profile, norms, out=np.zeros(len(mat)), where=norms > 0)
    return pd.Series(sims, index=beer_vectors.index)


def _num(val) -> float | None:
    return None if val is None or pd.isna(val) else float(val)


def beers_by_brewery(
    beers_df: pd.DataFrame, similarities: pd.Series, elo_scores: dict[str, float]
) -> dict[str, list[ScoredBeer]]:
    """Each brewery's catalog beers, scored and sorted best match first.

    Beers the user ranked below 1500 are left out.
    """
    out: dict[str, list[ScoredBeer]] = {}
    for row in beers_df.itertuples(index=False):
        beer_id = str(row.beer_id)
        elo = elo_scores.get(beer_id)
        if elo is not None and elo < ELO_BASELINE:
            continue
        out.setdefault(str(row.brewery_uuid), []).append(ScoredBeer(
            beer_id=beer_id,
            name=row.name,
            style=row.style,
            abv=_num(row.abv),
            ibu=_num(row.ibu),
            similarity=float(similarities.get(beer_id, 0.0)),
            elo=elo,
        ))
    for beers in out.values():
        beers.sort(key=lambda b: (-b.similarity, b.beer_id))
    return out


def score_breweries(
    candidates: list[Candidate],
    beers_by_brewery_id: dict[str, list[ScoredBeer]],
    crawl_radius_mi: float,
) -> list[ScoredBrewery]:
    """Score each candidate: W_FIT * fit + W_PROX * proximity.

    - fit (catalogued): mean similarity of its top 3 beers.
    - fit (no beers): the median fit of catalogued candidates, so it's neither
      favored nor penalized. If nothing in range is catalogued, every brewery
      is scored on proximity alone.
    - proximity: 1 - distance / crawl radius, clipped to [0, 1].
    """
    scored = [
        ScoredBrewery(candidate=c, beers=beers_by_brewery_id.get(c.brewery_id, []))
        for c in candidates
    ]
    for s in scored:
        s.proximity = min(1.0, max(0.0, 1.0 - s.candidate.distance_mi / crawl_radius_mi))
        if s.catalogued:
            top = s.beers[:FIT_TOP_K]
            s.fit = sum(b.similarity for b in top) / len(top)

    catalogued_fits = [s.fit for s in scored if s.catalogued]
    if not catalogued_fits:
        for s in scored:
            s.score = s.proximity
        return scored

    neutral_fit = median(catalogued_fits)
    for s in scored:
        if not s.catalogued:
            s.fit = neutral_fit
        s.score = W_FIT * s.fit + W_PROX * s.proximity
    return scored


def match_pct(similarity: float) -> int:
    return round(min(1.0, max(0.0, similarity)) * 100)


def pick_stop_beers(beers: list[ScoredBeer]) -> list[ScoredBeer]:
    """The beers to show at a catalogued stop.

    The user's favorite here (highest Elo above 1500), if any, is guaranteed a
    slot and listed first. The other slots go to the best-matching beers that
    aren't favorites, so a stop shows at most MAX_FAVORITES_PER_STOP favorites.
    `beers` must already be sorted best match first.
    """
    favorites = sorted(
        (b for b in beers if b.is_favorite),
        key=lambda b: (-(b.elo or 0.0), -b.similarity, b.beer_id),
    )[:MAX_FAVORITES_PER_STOP]
    others = [b for b in beers if not b.is_favorite]
    return (favorites + others)[:BEERS_PER_STOP]
