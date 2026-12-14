import numpy as np
import pandas as pd
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import crawl.router as router_mod
from auth import AuthUser, get_current_user
from crawl.router import CrawlData, build_crawl_router, plan_crawl, validate_request
from crawl.schemas import CrawlRequest
from tests.crawl.helpers import cand

AUSTIN = {"lat": 30.2672, "lng": -97.7431}


def req(**kw) -> CrawlRequest:
    base = {"city": "austin", "start": AUSTIN, "stops": 3, "mode": "rideshare"}
    return CrawlRequest(**(base | kw))


@pytest.mark.parametrize("kw", [{"city": "dallas"}, {"mode": "drive"}, {"stops": 1}, {"stops": 6},
                                {"start": {"lat": 120, "lng": 0}}])
def test_invalid_params(kw):
    with pytest.raises(HTTPException) as e:
        validate_request(req(**kw))
    assert e.value.status_code == 400 and e.value.detail["code"] == "INVALID_PARAMS"


def test_out_of_service_area():
    with pytest.raises(HTTPException) as e:
        validate_request(req(start={"lat": 29.4241, "lng": -98.4936}))  # San Antonio, ~74 mi
    assert e.value.status_code == 422 and e.value.detail["code"] == "OUT_OF_SERVICE_AREA"


def test_within_service_area_ok():
    validate_request(req(start={"lat": 30.5083, "lng": -97.6789}))  # Round Rock, ~17 mi


COLS = ["tag_hoppy", "family_IPA", "abv", "ibu"]
VECS = pd.DataFrame([[1.0, 1.0, 0.4, 0.4], [0.0, 1.0, 0.3, 0.2]], index=["b1", "b2"], columns=COLS)
BEERS = pd.DataFrame({"beer_id": ["b1", "b2"], "brewery_uuid": ["cat", "cat"], "name": ["One", "Two"],
                      "style": ["IPA", "IPA"], "abv": [0.07, 0.05], "ibu": [60.0, 30.0]})
DATA = CrawlData(BEERS, VECS, None)
PROFILE = np.array([0.7, 0.7, 0.1, 0.1])


def test_plan_crawl_shape_and_warning():
    cands = [cand("cat", 1.0, lat=30.27, lng=-97.74), cand("x", 0.5, lat=30.268, lng=-97.743)]
    out = plan_crawl(req(stops=4), cands, PROFILE, {"b1": 1600.0}, DATA, VECS)
    assert out["warnings"] == ["ONLY_2_BREWERIES_IN_RANGE"]
    assert [s["order"] for s in out["stops"]] == [1, 2]
    by = {s["brewery"]["breweryId"]: s for s in out["stops"]}
    assert by["cat"]["recType"] == "beers" and by["cat"]["beers"][0]["isFavorite"]
    assert by["x"]["recType"] == "style" and by["x"]["styleSuggestion"]["family"] == "IPA"


def test_not_enough_breweries():
    with pytest.raises(HTTPException) as e:
        plan_crawl(req(mode="walk"), [cand("x")], PROFILE, {"b1": 1600.0}, DATA, VECS)
    assert e.value.status_code == 422
    assert e.value.detail["code"] == "NOT_ENOUGH_BREWERIES" and e.value.detail["available"] == 1


# --- endpoint: auth and error paths, no network or DB ---

def make_client(monkeypatch, elo=None, survey_ok=True, authed=True):
    async def fake_elo(user_id, token):
        return elo or []

    async def fake_survey():
        return survey_ok

    monkeypatch.setattr(router_mod, "fetch_elo_scores", fake_elo)
    monkeypatch.setattr(router_mod, "fetch_candidates", lambda *a: [
        cand("cat", 1.0, lat=30.27, lng=-97.74), cand("x", 0.5, lat=30.268, lng=-97.743)])
    app = FastAPI()
    app.include_router(build_crawl_router(lambda: DATA, fake_survey, engine=None))
    if authed:
        app.dependency_overrides[get_current_user] = lambda: AuthUser(user_id="u1", token="t")
    return TestClient(app)


BODY = {"city": "austin", "start": AUSTIN, "stops": 2, "mode": "rideshare"}


def test_requires_jwt(monkeypatch):
    client = make_client(monkeypatch, authed=False)
    assert client.post("/crawl/generate", json=BODY).status_code == 401
    r = client.post("/crawl/generate", json=BODY, headers={"Authorization": "Bearer not-a-jwt"})
    assert r.status_code == 401


def test_no_profile(monkeypatch):
    r = make_client(monkeypatch, elo=[]).post("/crawl/generate", json=BODY)
    assert r.status_code == 409 and r.json()["detail"]["code"] == "NO_PROFILE"


def test_survey_not_loaded(monkeypatch):
    r = make_client(monkeypatch, elo=[{"beerId": "b1", "score": 1600}], survey_ok=False) \
        .post("/crawl/generate", json=BODY)
    assert r.status_code == 503 and r.json()["detail"]["code"] == "SURVEY_NOT_LOADED"


def test_generate_ok(monkeypatch):
    r = make_client(monkeypatch, elo=[{"beerId": "b1", "score": 1600}]).post("/crawl/generate", json=BODY)
    assert r.status_code == 200, r.text
    assert len(r.json()["stops"]) == 2


def test_candidates_endpoint(monkeypatch):
    client = make_client(monkeypatch)
    r = client.get("/crawl/candidates", params={**AUSTIN, "mode": "walk"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["radiusMi"] == 3
    assert {b["breweryId"]: b["catalogued"] for b in body["breweries"]} == {"cat": True, "x": False}
    assert client.get("/crawl/candidates", params={**AUSTIN, "mode": "drive"}).status_code == 400


def test_candidates_requires_jwt(monkeypatch):
    assert make_client(monkeypatch, authed=False).get("/crawl/candidates", params=AUSTIN).status_code == 401
