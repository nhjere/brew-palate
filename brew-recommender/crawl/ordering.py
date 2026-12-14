"""Route order: nearest-neighbor from the start, one-way."""
from crawl.geo import haversine_mi
from crawl.scoring import ScoredBrewery


def order_stops(
    stops: list[ScoredBrewery], start_lat: float, start_lng: float
) -> list[tuple[ScoredBrewery, float]]:
    """Visit the closest unvisited stop next, starting from the start point.

    Returns (stop, straight-line miles from the previous point) in route order.
    """
    remaining = list(stops)
    route: list[tuple[ScoredBrewery, float]] = []
    lat, lng = start_lat, start_lng
    while remaining:
        dist, nxt = min(
            ((haversine_mi(lat, lng, s.candidate.lat, s.candidate.lng), s) for s in remaining),
            key=lambda pair: (pair[0], pair[1].candidate.brewery_id),
        )
        route.append((nxt, dist))
        remaining.remove(nxt)
        lat, lng = nxt.candidate.lat, nxt.candidate.lng
    return route
