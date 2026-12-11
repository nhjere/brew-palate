"""PostGIS lookup of breweries within the crawl radius (read-only)."""
from dataclasses import dataclass

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Engine

from crawl.config import EXCLUDED_BREWERY_TYPES, METERS_PER_MILE


@dataclass
class Candidate:
    brewery_id: str
    name: str
    brewery_type: str | None
    street: str | None
    city: str | None
    state: str | None
    website_url: str | None
    lat: float
    lng: float
    distance_mi: float  # straight-line from the crawl start


# COALESCE keeps breweries with a null type (only planning/closed are excluded).
_CANDIDATES_SQL = text("""
    SELECT p.brewery_id, p.brewery_name, p.brewery_type, p.street, p.city, p.state,
           p.website_url, p.latitude, p.longitude,
           ST_Distance(p.geog, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography)
               / :m_per_mi AS distance_mi
    FROM brewery_profiles p
    WHERE COALESCE(p.brewery_type, '') NOT IN :excluded
      AND p.geog IS NOT NULL
      AND p.brewery_name IS NOT NULL
      AND p.latitude IS NOT NULL AND p.longitude IS NOT NULL
      AND ST_DWithin(p.geog, ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography, :radius_m)
    ORDER BY distance_mi, p.brewery_id
""").bindparams(bindparam("excluded", expanding=True))


def fetch_candidates(engine: Engine, lat: float, lng: float, radius_mi: float) -> list[Candidate]:
    """Open breweries within radius_mi of (lat, lng), nearest first."""
    params = {
        "lat": lat,
        "lng": lng,
        "radius_m": radius_mi * METERS_PER_MILE,
        "m_per_mi": METERS_PER_MILE,
        "excluded": list(EXCLUDED_BREWERY_TYPES),
    }
    with engine.connect() as conn:
        rows = conn.execute(_CANDIDATES_SQL, params).fetchall()
    return [
        Candidate(
            brewery_id=str(r.brewery_id),
            name=r.brewery_name,
            brewery_type=r.brewery_type,
            street=r.street,
            city=r.city,
            state=r.state,
            website_url=r.website_url,
            lat=float(r.latitude),
            lng=float(r.longitude),
            distance_mi=float(r.distance_mi),
        )
        for r in rows
    ]
