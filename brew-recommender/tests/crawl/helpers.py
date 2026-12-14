from crawl.candidates import Candidate
from crawl.scoring import ScoredBeer, ScoredBrewery


def cand(bid: str, dist: float = 1.0, lat: float = 30.0, lng: float = -97.0) -> Candidate:
    return Candidate(bid, f"Brewery {bid}", "micro", None, None, None, None, lat, lng, dist)


def beer(bid: str, sim: float, elo: float | None = None) -> ScoredBeer:
    return ScoredBeer(bid, f"Beer {bid}", "IPA", 0.06, 50, sim, elo)


def scored(bid: str, score: float, catalogued: bool = False, **kw) -> ScoredBrewery:
    return ScoredBrewery(candidate=cand(bid, **kw), beers=[beer(f"{bid}-b", 0.5)] if catalogued else [], score=score)
