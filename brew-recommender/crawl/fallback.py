"""Style suggestions for stops with no beers to recommend."""
import numpy as np
import pandas as pd

from crawl.scoring import ELO_BASELINE

TOP_FAMILIES = 3
CATCH_ALL_FAMILIES = {"American", "Ale"}  # too broad to name; describe flavors instead

# Starter copy; edit freely.
FAMILY_COPY = {
    "IPA": "Look for an IPA, the hoppier end of the menu.",
    "Stout": "Look for a stout.",
    "Porter": "Look for a porter.",
    "Lager": "Look for a lager, like a Märzen or Vienna lager.",
    "Pilsner": "Look for a pilsner.",
    "Wheat": "Look for a wheat beer, like a hefeweizen or witbier.",
    "Belgian": "Look for a Belgian-style beer, like a saison or tripel.",
    "Amber / Red": "Look for an amber or red ale.",
    "American": "Look for a pale or blonde ale.",
    "Ale": "Ask what's malty and traditional on the menu.",
}
GENERIC_TEXT = "Ask what's on tap that fits your taste."
GENERIC_REASON = "Matches your taste profile."

# Tags that need rewording to read as "something X".
TAG_WORDS = {"summer": "summery", "winter": "wintry"}


def _top_components(profile: np.ndarray, columns: list[str], prefix: str, k: int) -> list[str]:
    """Names of the k largest positive profile components with this column prefix."""
    comps = [
        (profile[i], col[len(prefix):])
        for i, col in enumerate(columns)
        if col.startswith(prefix) and profile[i] > 0
    ]
    comps.sort(key=lambda c: (-c[0], c[1]))
    return [name for _, name in comps[:k]]


def top_families(profile: np.ndarray, columns: list[str]) -> list[str]:
    """The user's top style families by profile weight (positive only), best first."""
    return _top_components(profile, columns, "family_", TOP_FAMILIES)


def _flavor_text(profile: np.ndarray, columns: list[str]) -> str | None:
    tags = [TAG_WORDS.get(t, t) for t in _top_components(profile, columns, "tag_", 2)]
    if not tags:
        return None
    return f"Look for something {' and '.join(tags)}."


def _reason(family: str, elo_scores: dict[str, float], all_vectors: pd.DataFrame) -> str:
    col = f"family_{family}"
    if col not in all_vectors.columns:
        return GENERIC_REASON
    liked = [bid for bid, elo in elo_scores.items() if elo > ELO_BASELINE and bid in all_vectors.index]
    n = int((all_vectors.loc[liked, col] > 0).sum()) if liked else 0
    if n >= 2:
        return f"You've ranked {n} {family} beers above average."
    return GENERIC_REASON


def style_suggestion(
    k: int,
    profile: np.ndarray,
    elo_scores: dict[str, float],
    all_vectors: pd.DataFrame,
) -> dict:
    """Suggestion for the k-th no-beer stop (0-based, route order).

    Families rotate through the user's top 3 so consecutive stops differ.
    profile must be aligned with all_vectors.columns.
    """
    columns = all_vectors.columns.tolist()
    families = top_families(profile, columns)
    if not families:
        return {"family": None, "text": _flavor_text(profile, columns) or GENERIC_TEXT, "reason": GENERIC_REASON}

    family = families[k % len(families)]
    text = None
    if family in CATCH_ALL_FAMILIES:
        text = _flavor_text(profile, columns)
    text = text or FAMILY_COPY.get(family, f"Look for a {family}.")
    return {"family": family, "text": text, "reason": _reason(family, elo_scores, all_vectors)}
