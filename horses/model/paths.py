"""Where the model's files are.

HORSES_RAW: the raw data, with Sporting Life's race JSON under raw_sl/ and Betfair's daily files under
raw/betfair/ (default ~/horses, only ever read). HORSES_DB: the built tables, features and models (default
horses/work/db in this repo, kept off GitHub).
"""
import os
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = Path(os.environ.get("HORSES_RAW", str(Path.home() / "horses")))
DB = Path(os.environ.get("HORSES_DB", str(HERE.parent / "work" / "db")))
