import numpy as np
import pandas as pd
import pytest

from crawl.config import W_FIT, W_PROX
from crawl.fallback import style_suggestion, top_families
from crawl.scoring import beers_by_brewery, pick_stop_beers, score_breweries
from tests.crawl.helpers import beer, cand


def test_neutral_fit_is_median_of_catalogued():
    beers = {"a": [beer("a1", 0.9)], "b": [beer("b1", 0.5)], "c": [beer("c1", 0.1)]}
    out = {s.candidate.brewery_id: s for s in score_breweries(
        [cand("a", 0), cand("b", 0), cand("c", 0), cand("x", 0)], beers, 10)}
    assert out["x"].fit == pytest.approx(0.5)
    assert out["x"].score == pytest.approx(W_FIT * 0.5 + W_PROX * 1.0)


def test_no_catalogued_candidates_scores_on_proximity_alone():
    out = score_breweries([cand("a", 2.0), cand("b", 8.0)], {}, 10)
    assert [round(s.score, 2) for s in out] == [0.8, 0.2]


def test_fit_is_mean_of_top_three():
    beers = {"a": [beer("1", 0.9), beer("2", 0.8), beer("3", 0.7), beer("4", 0.0)]}
    (s,) = score_breweries([cand("a", 5.0)], beers, 10)
    assert s.fit == pytest.approx(0.8)
    assert s.proximity == pytest.approx(0.5)


def test_disliked_beers_dropped_and_brewery_becomes_uncatalogued():
    df = pd.DataFrame({
        "beer_id": ["1", "2", "3"], "brewery_uuid": ["a", "a", "b"], "name": ["x", "y", "z"],
        "style": ["IPA"] * 3, "abv": [0.06] * 3, "ibu": [50.0, None, 40.0],
    })
    sims = pd.Series({"1": 0.9, "2": 0.4, "3": 0.8})
    by = beers_by_brewery(df, sims, {"1": 1400.0, "3": 1450.0})
    assert [b.beer_id for b in by["a"]] == ["2"]
    assert "b" not in by
    assert by["a"][0].ibu is None


def test_favorite_gets_guaranteed_slot_and_max_one():
    beers = [beer("1", 0.9), beer("2", 0.8), beer("3", 0.7), beer("f1", 0.2, elo=1550), beer("f2", 0.1, elo=1700)]
    picks = pick_stop_beers(beers)
    assert [b.beer_id for b in picks] == ["f2", "1", "2"]
    assert sum(b.is_favorite for b in picks) == 1


def test_no_favorite_takes_top_matches():
    assert [b.beer_id for b in pick_stop_beers([beer("1", 0.9), beer("2", 0.8), beer("3", 0.7), beer("4", 0.6)])] \
        == ["1", "2", "3"]


COLUMNS = ["tag_hoppy", "tag_malty", "tag_summer", "family_IPA", "family_Stout", "family_Wheat",
           "family_Lager", "family_American", "abv", "ibu"]


def _vectors(rows: dict[str, dict[str, float]]) -> pd.DataFrame:
    return pd.DataFrame([{c: r.get(c, 0.0) for c in COLUMNS} for r in rows.values()],
                        index=list(rows.keys()), columns=COLUMNS)


def test_style_families_rotate_through_top_three():
    profile = np.array([0, 0, 0, 0.5, 0.4, 0.3, 0.2, -0.1, 0, 0])
    vecs = _vectors({"s1": {"family_IPA": 1}})
    fams = [style_suggestion(k, profile, {}, vecs)["family"] for k in range(5)]
    assert fams == ["IPA", "Stout", "Wheat", "IPA", "Stout"]
    assert top_families(profile, COLUMNS) == ["IPA", "Stout", "Wheat"]


def test_catch_all_family_uses_flavor_text():
    profile = np.array([0.2, 0, 0.3, 0, 0, 0, 0, 0.9, 0, 0])
    s = style_suggestion(0, profile, {}, _vectors({}))
    assert s["family"] == "American"
    assert s["text"] == "Look for something summery and hoppy."


def test_reason_counts_liked_beers_in_family():
    profile = np.array([0, 0, 0, 0.9, 0, 0, 0, 0, 0, 0])
    vecs = _vectors({"a": {"family_IPA": 1}, "b": {"family_IPA": 1}, "c": {"family_IPA": 1}, "d": {"family_Stout": 1}})
    s = style_suggestion(0, profile, {"a": 1600, "b": 1520, "c": 1400, "d": 1700}, vecs)
    assert s["reason"] == "You've ranked 2 IPA beers above average."
    s = style_suggestion(0, profile, {"a": 1600}, vecs)
    assert s["reason"] == "Matches your taste profile."
