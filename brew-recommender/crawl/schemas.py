"""Request/response models for POST /crawl/generate.

City, mode and stop count are plain types here and checked in the router, so
bad values return 400 INVALID_PARAMS rather than FastAPI's generic 422.
"""
from typing import Literal

from pydantic import BaseModel, Field


class StartPoint(BaseModel):
    lat: float
    lng: float
    label: str | None = None


class CrawlRequest(BaseModel):
    city: str
    start: StartPoint
    stops: int
    mode: str = "rideshare"
    seed: int = Field(default=0, ge=0)


class BreweryOut(BaseModel):
    breweryId: str
    name: str
    breweryType: str | None
    street: str | None
    city: str | None
    state: str | None
    websiteUrl: str | None
    lat: float
    lng: float


class BeerOut(BaseModel):
    beerId: str
    name: str
    style: str | None
    abv: float | None  # fraction, as stored
    ibu: float | None
    matchPct: int
    isFavorite: bool


class StyleSuggestion(BaseModel):
    family: str | None
    text: str
    reason: str


class StopOut(BaseModel):
    order: int
    brewery: BreweryOut
    distanceFromPrevMiles: float  # straight-line; the frontend swaps in Mapbox leg distances
    minutesAtStop: int
    recType: Literal["beers", "style"]
    beers: list[BeerOut]
    styleSuggestion: StyleSuggestion | None


class CrawlResponse(BaseModel):
    city: str
    mode: str
    start: StartPoint
    requestedStops: int
    stops: list[StopOut]
    warnings: list[str]
