"""Shared test setup: importable modules, dummy env, and small fixtures. No DB or network."""
import os
import sys
from pathlib import Path

# Modules read these at import time; dummy values keep tests independent of .env.
# create_engine() doesn't connect, and no test calls the database.
for key, val in {
    "SUPABASE_URL": "https://example.supabase.co",
    "DB_USER": "test", "DB_PASS": "test", "DB_HOST": "localhost", "DB_PORT": "5432", "DB_NAME": "test",
}.items():
    os.environ.setdefault(key, val)

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
