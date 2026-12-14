"""Tunables for the brewery crawl generator."""

CITY_CENTERS = {"austin": (-97.7431, 30.2672), "chicago": (-87.6298, 41.8781)}  # (lng, lat)
SERVICE_RADIUS_MI = 50
CRAWL_RADIUS_MI = {"rideshare": 10, "walk": 3}
MIN_STOPS, MAX_STOPS = 2, 5
MINUTES_AT_STOP = 45
EXCLUDED_BREWERY_TYPES = ("planning", "closed")
W_FIT, W_PROX = 0.6, 0.4
SEED_JITTER = 0.05
BEERS_PER_STOP = 3
MAX_FAVORITES_PER_STOP = 1

METERS_PER_MILE = 1609.344
