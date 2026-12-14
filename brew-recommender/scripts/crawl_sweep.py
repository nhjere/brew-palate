"""Session 4 crawl sweep (read-only).

Replays real users' Elo profiles through the crawl pipeline from many starts in
both cities, for every stop count, both modes and two seeds, and checks the
plan's rules. Prints a fingerprint of all results so separate processes (i.e. a
"restart") can be compared for determinism.

Run from brew-recommender/ with its venv (backend must be running for survey beers):
    PYTHONPATH=. python scripts/crawl_sweep.py [--users N]
Compare the fingerprint across two runs (e.g. PYTHONHASHSEED=1 vs 2) to check restart determinism.
"""
import hashlib
import json
import statistics
import sys
import time

import httpx
import pandas as pd
from sqlalchemy import text

from crawl.candidates import fetch_candidates
from crawl.config import CITY_CENTERS, CRAWL_RADIUS_MI, MAX_STOPS, MIN_STOPS
from crawl.router import CrawlData, plan_crawl
from crawl.schemas import CrawlRequest
from crawl.scoring import ELO_BASELINE
from elo import SPRING_BOOT_BASE_URL
from fastapi import HTTPException
from recommender import engine, getProfileVector, loadData, loadSurveyBeers
from vectors import compute_fill_medians

MAX_USERS = int(sys.argv[sys.argv.index("--users") + 1]) if "--users" in sys.argv else 6

beers_df, beer_vectors = loadData()
survey = httpx.get(f"{SPRING_BOOT_BASE_URL}/api/survey-beers", timeout=10).json()
_, survey_vectors = loadSurveyBeers(survey, beer_vectors.columns.tolist(), compute_fill_medians(beers_df))
all_vectors = pd.concat([beer_vectors, survey_vectors])
data = CrawlData(beers_df, beer_vectors, survey_vectors)
catalogued_ids = {str(b) for b in beers_df["brewery_uuid"].unique()}

# --- users with a usable profile ---
with engine.connect() as c:
    rows = c.execute(text("SELECT user_id, beer_id, score FROM user_elo_scores")).fetchall()
elo_by_user: dict[str, dict[str, float]] = {}
for uid, bid, score in rows:
    elo_by_user.setdefault(str(uid), {})[str(bid)] = float(score)
profiles = {}
for uid, elo in sorted(elo_by_user.items()):
    prof = getProfileVector(elo, all_vectors)
    if prof is not None:
        profiles[uid] = (elo, prof)
users = list(profiles)[:MAX_USERS]

# --- starts: downtown, next to each catalogued brewery in range, and a far suburb ---
starts = []
for city, (lng, lat) in CITY_CENTERS.items():
    starts.append((city, "downtown", lat, lng))
    near = [c for c in fetch_candidates(engine, lat, lng, 50) if c.brewery_id in catalogued_ids]
    for c in near:
        starts.append((city, f"near {c.name}", c.lat + 0.002, c.lng + 0.002))
starts.append(("austin", "far suburb (Georgetown)", 30.6333, -97.6779))
starts.append(("chicago", "far suburb (Joliet)", 41.5250, -88.0817))

results, problems, timings = [], [], []
seed_pairs_differ, seed_pairs_total = 0, 0
counts = {"crawls": 0, "not_enough": 0, "short_warning": 0}

for uid in users:
    elo, prof = profiles[uid]
    for city, start_name, lat, lng in starts:
        for mode in CRAWL_RADIUS_MI:
            t0 = time.perf_counter()
            cands = fetch_candidates(engine, lat, lng, CRAWL_RADIUS_MI[mode])
            timings.append(("query", time.perf_counter() - t0))
            for stops in range(MIN_STOPS, MAX_STOPS + 1):
                by_seed = {}
                for seed in (0, 1):
                    req = CrawlRequest(city=city, start={"lat": lat, "lng": lng}, stops=stops, mode=mode, seed=seed)
                    tag = f"{uid[:8]} {city}/{start_name} {mode} stops={stops} seed={seed}"
                    t0 = time.perf_counter()
                    try:
                        out = plan_crawl(req, cands, prof, elo, data, all_vectors)
                    except HTTPException as e:
                        timings.append(("plan", time.perf_counter() - t0))
                        code = e.detail["code"]
                        if code != "NOT_ENOUGH_BREWERIES" or len(cands) >= 2:
                            problems.append(f"{tag}: unexpected {code} with {len(cands)} candidates")
                        counts["not_enough"] += 1
                        results.append([tag, code])
                        continue
                    timings.append(("plan", time.perf_counter() - t0))
                    counts["crawls"] += 1
                    ids = [s["brewery"]["breweryId"] for s in out["stops"]]
                    by_seed[seed] = ids
                    results.append([tag, ids, [[b["beerId"] for b in s["beers"]] for s in out["stops"]]])

                    # Rule checks
                    if len(ids) != min(stops, len(cands)):
                        problems.append(f"{tag}: {len(ids)} stops, expected {min(stops, len(cands))}")
                    if len(set(ids)) != len(ids):
                        problems.append(f"{tag}: duplicate brewery")
                    if len(ids) < stops:
                        counts["short_warning"] += 1
                        if f"ONLY_{len(ids)}_BREWERIES_IN_RANGE" not in out["warnings"]:
                            problems.append(f"{tag}: missing ONLY_k warning")
                    for s in out["stops"]:
                        if s["recType"] == "beers":
                            if not 1 <= len(s["beers"]) <= 3:
                                problems.append(f"{tag}: {len(s['beers'])} beers at {s['brewery']['name']}")
                            if sum(b["isFavorite"] for b in s["beers"]) > 1:
                                problems.append(f"{tag}: >1 favorite at {s['brewery']['name']}")
                            if any(elo.get(b["beerId"], ELO_BASELINE) < ELO_BASELINE for b in s["beers"]):
                                problems.append(f"{tag}: disliked beer shown at {s['brewery']['name']}")
                        elif not (s["styleSuggestion"] and s["styleSuggestion"]["text"]):
                            problems.append(f"{tag}: empty stop {s['brewery']['name']}")
                    # Catalogued-stop rule: a brewery with recommendable beers in range => a beers stop
                    has_recommendable = any(
                        c.brewery_id in catalogued_ids and any(
                            elo.get(str(b), ELO_BASELINE) >= ELO_BASELINE
                            for b in beers_df.loc[beers_df["brewery_uuid"].astype(str) == c.brewery_id, "beer_id"]
                        )
                        for c in cands
                    )
                    if has_recommendable and not any(s["recType"] == "beers" for s in out["stops"]):
                        problems.append(f"{tag}: no beers stop though one is in range")
                if 0 in by_seed and 1 in by_seed and len(cands) > stops:
                    seed_pairs_total += 1
                    seed_pairs_differ += by_seed[0] != by_seed[1]

fingerprint = hashlib.sha256(json.dumps(results, sort_keys=True).encode()).hexdigest()
plan_ms = [t * 1000 for k, t in timings if k == "plan"]
query_ms = [t * 1000 for k, t in timings if k == "query"]
print(f"users={len(users)} starts={len(starts)} crawls={counts['crawls']} "
      f"not_enough={counts['not_enough']} short_with_warning={counts['short_warning']}")
print(f"starts: {[f'{c}/{n}' for c, n, _, _ in starts]}")
print(f"seed 1 differs from seed 0 (where alternatives exist): {seed_pairs_differ}/{seed_pairs_total}")
print(f"timing ms  plan: median {statistics.median(plan_ms):.1f}, max {max(plan_ms):.1f}  |  "
      f"PostGIS query: median {statistics.median(query_ms):.1f}, max {max(query_ms):.1f}")
print(f"problems: {len(problems)}")
for p in problems[:25]:
    print("  -", p)
print(f"fingerprint: {fingerprint}")
