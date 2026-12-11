"""POST /crawl/generate: build a solo brewery crawl for the signed-in user."""
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

import httpx
import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.engine import Engine

from auth import AuthUser, get_current_user
from crawl.candidates import Candidate, fetch_candidates
from crawl.config import (
    CITY_CENTERS, CRAWL_RADIUS_MI, MAX_STOPS, MIN_STOPS, MINUTES_AT_STOP, SERVICE_RADIUS_MI,
)
from crawl.fallback import style_suggestion
from crawl.geo import haversine_mi
from crawl.ordering import order_stops
from crawl.schemas import CrawlRequest, CrawlResponse
from crawl.scoring import (
    beer_similarities, beers_by_brewery, match_pct, pick_stop_beers, score_breweries,
)
from crawl.selection import select_stops
from elo import fetch_elo_scores
from recommender import getProfileVector

log = logging.getLogger("uvicorn.error")


@dataclass
class CrawlData:
    """What the crawl needs from the app's in-memory state, read per request."""
    beers_df: pd.DataFrame
    beer_vectors: pd.DataFrame
    survey_vectors: pd.DataFrame | None


def catalogued_brewery_ids(beers_df: pd.DataFrame) -> set[str]:
    return {str(b) for b in beers_df["brewery_uuid"].dropna().unique()}


def crawl_error(status: int, code: str, message: str, **extra) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message, **extra})


def validate_request(req: CrawlRequest) -> None:
    """400 INVALID_PARAMS for unknown city/mode or stops outside 2-5; 422 if the start is out of area."""
    if req.city not in CITY_CENTERS:
        raise crawl_error(400, "INVALID_PARAMS", f"Unknown city '{req.city}'")
    if req.mode not in CRAWL_RADIUS_MI:
        raise crawl_error(400, "INVALID_PARAMS", f"Unknown mode '{req.mode}'")
    if not MIN_STOPS <= req.stops <= MAX_STOPS:
        raise crawl_error(400, "INVALID_PARAMS", f"stops must be between {MIN_STOPS} and {MAX_STOPS}")
    if not (-90 <= req.start.lat <= 90 and -180 <= req.start.lng <= 180):
        raise crawl_error(400, "INVALID_PARAMS", "start is not a valid lat/lng")
    center_lng, center_lat = CITY_CENTERS[req.city]
    if haversine_mi(req.start.lat, req.start.lng, center_lat, center_lng) > SERVICE_RADIUS_MI:
        raise crawl_error(
            422, "OUT_OF_SERVICE_AREA",
            f"Start must be within {SERVICE_RADIUS_MI} miles of {req.city.title()}",
        )


def plan_crawl(
    req: CrawlRequest, candidates: list[Candidate],
    profile: np.ndarray,
    elo_scores: dict[str, float],
    data: CrawlData,
    all_vectors: pd.DataFrame,
) -> dict:
    """Score, select, order and fill in recommendations. Pure: no I/O."""
    radius = CRAWL_RADIUS_MI[req.mode]
    if len(candidates) < MIN_STOPS:
        hint = "Try rideshare for a wider radius, or move the start." if req.mode == "walk" \
            else "Try moving the start closer to the city."
        raise crawl_error(
            422, "NOT_ENOUGH_BREWERIES",
            f"{len(candidates)} {'brewery' if len(candidates) == 1 else 'breweries'} within {radius} miles. {hint}",
            available=len(candidates),
        )

    sims = beer_similarities(profile, data.beer_vectors)
    scored = score_breweries(candidates, beers_by_brewery(data.beers_df, sims, elo_scores), radius)
    picks = select_stops(scored, req.stops, req.seed)
    route = order_stops(picks, req.start.lat, req.start.lng)

    stops = []
    no_beer_index = 0
    for order, (stop, dist) in enumerate(route, start=1):
        c = stop.candidate
        entry = {
            "order": order,
            "brewery": {
                "breweryId": c.brewery_id, "name": c.name, "breweryType": c.brewery_type,
                "street": c.street, "city": c.city, "state": c.state, "websiteUrl": c.website_url,
                "lat": c.lat, "lng": c.lng,
            },
            "distanceFromPrevMiles": round(dist, 2),
            "minutesAtStop": MINUTES_AT_STOP,
        }
        if stop.catalogued:
            entry.update(recType="beers", styleSuggestion=None, beers=[
                {
                    "beerId": b.beer_id, "name": b.name, "style": b.style, "abv": b.abv,
                    "ibu": b.ibu, "matchPct": match_pct(b.similarity), "isFavorite": b.is_favorite,
                }
                for b in pick_stop_beers(stop.beers)
            ])
        else:
            entry.update(recType="style", beers=[], styleSuggestion=style_suggestion(
                no_beer_index, profile, elo_scores, all_vectors,
            ))
            no_beer_index += 1
        stops.append(entry)

    warnings = []
    if len(stops) < req.stops:
        warnings.append(f"ONLY_{len(stops)}_BREWERIES_IN_RANGE")

    return {
        "city": req.city,
        "mode": req.mode,
        "start": req.start.model_dump(),
        "requestedStops": req.stops,
        "stops": stops,
        "warnings": warnings,
    }


def build_crawl_router(
    get_data: Callable[[], CrawlData],
    ensure_survey_loaded: Callable[[], Awaitable[bool]],
    engine: Engine,
) -> APIRouter:
    """The crawl router, wired to the app's data loaders (avoids importing main)."""
    router = APIRouter(prefix="/crawl", tags=["crawl"])

    @router.post("/generate", response_model=CrawlResponse)
    async def generate_crawl(req: CrawlRequest, auth: AuthUser = Depends(get_current_user)):
        validate_request(req)

        try:
            elo_data = await fetch_elo_scores(auth.user_id, auth.token)
        except httpx.HTTPError as e:
            log.error(f"Crawl: failed to fetch Elo scores: {e!r}")
            raise crawl_error(503, "UPSTREAM_UNAVAILABLE", "Couldn't load your taste profile; try again shortly")
        elo_scores = {str(item["beerId"]): float(item["score"]) for item in elo_data}
        if not elo_scores:
            raise crawl_error(409, "NO_PROFILE", "Complete the taste survey to generate a crawl")

        if not await ensure_survey_loaded():
            raise crawl_error(503, "SURVEY_NOT_LOADED", "Survey data is still loading; try again shortly")

        data = get_data()
        all_vectors = (
            pd.concat([data.beer_vectors, data.survey_vectors])
            if data.survey_vectors is not None else data.beer_vectors
        )
        profile = getProfileVector(elo_scores, all_vectors)
        if profile is None:
            raise crawl_error(409, "NO_PROFILE", "Complete the taste survey to generate a crawl")

        candidates = await run_in_threadpool(
            fetch_candidates, engine, req.start.lat, req.start.lng, CRAWL_RADIUS_MI[req.mode],
        )
        return plan_crawl(req, candidates, profile, elo_scores, data, all_vectors)

    @router.get("/candidates")
    async def crawl_candidates(
        lat: float, lng: float, mode: str = "rideshare", auth: AuthUser = Depends(get_current_user),
    ):
        """Breweries a crawl from (lat, lng) could visit: same radius and filters as /generate.

        For the map preview; no profile needed. `catalogued` marks breweries with beers in the catalog.
        """
        if mode not in CRAWL_RADIUS_MI:
            raise crawl_error(400, "INVALID_PARAMS", f"Unknown mode '{mode}'")
        if not (-90 <= lat <= 90 and -180 <= lng <= 180):
            raise crawl_error(400, "INVALID_PARAMS", "Not a valid lat/lng")
        radius = CRAWL_RADIUS_MI[mode]
        candidates = await run_in_threadpool(fetch_candidates, engine, lat, lng, radius)
        catalogued = catalogued_brewery_ids(get_data().beers_df)
        return {
            "radiusMi": radius,
            "breweries": [
                {
                    "breweryId": c.brewery_id, "name": c.name, "lat": c.lat, "lng": c.lng,
                    "distanceMi": round(c.distance_mi, 2), "catalogued": c.brewery_id in catalogued,
                }
                for c in candidates
            ],
        }

    return router
