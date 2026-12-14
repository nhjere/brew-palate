from crawl.config import SEED_JITTER
from crawl.ordering import order_stops
from crawl.selection import seed_jitter, select_stops
from tests.crawl.helpers import scored


def ids(stops):
    return [s.candidate.brewery_id for s in stops]


def test_takes_top_n_by_score():
    pool = [scored("a", 0.2), scored("b", 0.9), scored("c", 0.5), scored("d", 0.7, catalogued=True)]
    assert ids(select_stops(pool, 3)) == ["b", "d", "c"]


def test_catalogued_rule_swaps_lowest_pick():
    pool = [scored("a", 0.9), scored("b", 0.8), scored("c", 0.7), scored("d", 0.1, catalogued=True)]
    assert ids(select_stops(pool, 3)) == ["a", "b", "d"]


def test_catalogued_rule_no_swap_when_none_in_range():
    pool = [scored("a", 0.9), scored("b", 0.8), scored("c", 0.7)]
    assert ids(select_stops(pool, 2)) == ["a", "b"]


def test_catalogued_rule_no_swap_when_already_satisfied():
    pool = [scored("a", 0.9), scored("b", 0.8, catalogued=True), scored("c", 0.1, catalogued=True)]
    assert ids(select_stops(pool, 2)) == ["a", "b"]


def test_seed_zero_has_no_jitter():
    assert seed_jitter(0, "abc") == 0.0


def test_seed_jitter_is_deterministic_and_bounded():
    vals = [seed_jitter(s, f"brewery-{i}") for s in range(1, 20) for i in range(20)]
    assert all(-SEED_JITTER <= v <= SEED_JITTER for v in vals)
    assert seed_jitter(42, "x") == seed_jitter(42, "x")
    assert len(set(vals)) > 1


def test_seed_selection_repeatable_and_can_change_picks():
    pool = [scored(str(i), 0.5 + i * 0.001) for i in range(30)]
    assert ids(select_stops(pool, 4, seed=3)) == ids(select_stops(pool, 4, seed=3))
    picks = {tuple(ids(select_stops(pool, 4, seed=s))) for s in range(1, 10)}
    assert len(picks) > 1


def test_nearest_neighbor_order_and_leg_distances():
    # Points on a line east of the start; given out of order.
    stops = [scored("far", 0, lat=30.0, lng=-96.8), scored("near", 0, lat=30.0, lng=-96.99),
             scored("mid", 0, lat=30.0, lng=-96.9)]
    route = order_stops(stops, 30.0, -97.0)
    assert [s.candidate.brewery_id for s, _ in route] == ["near", "mid", "far"]
    legs = [d for _, d in route]
    assert all(d > 0 for d in legs)
    assert abs(sum(legs) - 0.2 * 59.9) < 0.5  # ~0.2 deg of longitude at 30N ≈ 12 mi


def test_nearest_neighbor_is_greedy_from_current_stop():
    # B is closest to start; from B, D is closer than C even though C is closer to start.
    stops = [scored("C", 0, lat=30.02, lng=-97.0), scored("B", 0, lat=30.0, lng=-96.99),
             scored("D", 0, lat=30.0, lng=-96.97)]
    route = order_stops(stops, 30.0, -97.0)
    assert [s.candidate.brewery_id for s, _ in route] == ["B", "D", "C"]
