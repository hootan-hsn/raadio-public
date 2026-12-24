"""
Raadio controller — continuous stream version.

One FFmpeg encoder stays connected to Icecast for as long as the server runs.
Each track is decoded to raw audio and piped into it, and silence fills any wait
(a slow download, a channel rescan), so listeners are never disconnected between
songs, skips are gapless, and phones with the screen off keep playing.

Settings come from .env (see .env.example). Run from the repo root:
    python -u controller/radio_controller.py
"""
import asyncio
import audioop                       # (3.12 still has it: the live studio mixes with it too)
import math
from contextlib import contextmanager
import os
import random
import re
import sqlite3
import subprocess
from datetime import datetime, UTC
import sys
import threading
import time
import traceback
from array import array
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from fastapi.middleware.cors import CORSMiddleware
from pyrogram import Client, enums

# =====================================================================
# CONFIG  -- read from environment variables, or from a .env file.
# No secrets live in this file. See .env.example for every setting.
# =====================================================================
from pathlib import Path
from urllib.parse import quote

BASE_DIR = Path(__file__).resolve().parent.parent      # repo root


def _load_dotenv():
    """Minimal .env reader (KEY=VALUE lines). Real environment variables win."""
    for candidate in (Path.cwd() / ".env", BASE_DIR / ".env"):
        if candidate.is_file():
            for line in candidate.read_text().splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                value = value.split(" #", 1)[0]
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))
            return


_load_dotenv()


def env(name, default=None, required=False):
    value = os.environ.get(name, default)
    if required and (value is None or value == ""):
        raise SystemExit(f"Missing setting {name}. Add it to .env (see .env.example).")
    return value


def env_bool(name, default):
    return str(env(name, str(default))).strip().lower() in ("1", "true", "yes", "on")


def data_path(value):
    """Relative paths are resolved against the repo root, not the current folder."""
    path = Path(value)
    return path if path.is_absolute() else BASE_DIR / path


# ---- Telegram --------------------------------------------------------
API_ID = int(env("TG_API_ID", required=True))
API_HASH = env("TG_API_HASH", required=True)
SESSION_NAME = env("TG_SESSION_NAME", "radio_user")       # data/<name>.session
CHANNEL_ID = int(env("TG_CHANNEL_ID", required=True))
# A chat to find better-quality copies of the channel's songs in (better_copy.py): its invite
# link, @name or id. The account above must be in it. Empty: off.
BETTER_COPY_CHAT = env("BETTER_COPY_CHAT", "")

# ---- Files (all under data/, which Git ignores) ----------------------
DATA_DIR = data_path(env("DATA_DIR", "data"))
DB_FILE = str(data_path(env("DB_PATH", str(DATA_DIR / "radio_analytics.db"))))
DOWNLOAD_DIR = data_path(env("DOWNLOAD_DIR", str(DATA_DIR / "downloads")))
DATA_DIR.mkdir(parents=True, exist_ok=True)
DOWNLOAD_DIR.mkdir(parents=True, exist_ok=True)

# ---- Icecast ---------------------------------------------------------
ICECAST_HOST = env("ICECAST_HOST", "127.0.0.1")
ICECAST_PORT = int(env("ICECAST_PORT", "8000"))
_ICECAST_PASSWORD = quote(env("ICECAST_SOURCE_PASSWORD", required=True), safe="")
_ICECAST_BASE = f"icecast://source:{_ICECAST_PASSWORD}@{ICECAST_HOST}:{ICECAST_PORT}"
ICECAST_URL = f"{_ICECAST_BASE}/radio.mp3"

BITRATE = env("HQ_MP3_BITRATE", "160k")          # MP3 mount, for older iPhones and car stereos

# ---- Opus mounts ---------------------------------------------------------
# Same audio on more Icecast mounts, same password. Listeners pick in the player:
#   /radio.opus       "HQ" (default): 80 kbps, close to CD quality, ~36 MB an hour
#   /radio-lite.opus  "Saver": 32 kbps, for slow or expensive connections, ~14 MB an hour
OPUS_ENABLED = env_bool("OPUS_ENABLED", True)
OPUS_BITRATE = env("HQ_OPUS_BITRATE", "80k")
OPUS_URL = f"{_ICECAST_BASE}/radio.opus"
OPUS_LITE_BITRATE = env("OPUS_LITE_BITRATE", "32k")   # empty = no Saver mount
OPUS_LITE_URL = f"{_ICECAST_BASE}/radio-lite.opus"
# "Saver" for devices without Opus (Safari on older Macs and iPhones): MP3 at half the rate
MP3_LITE_BITRATE = env("MP3_LITE_BITRATE", "64k")     # empty = no MP3 Saver mount
MP3_LITE_URL = f"{_ICECAST_BASE}/radio-lite.mp3"

# Relays (e.g. a server inside Iran) that re-serve the streams: their listeners are
# added to the curator's counts. Comma-separated status URLs, see relay/README.md.
RELAY_STATUS_URLS = [u.strip() for u in env("RELAY_STATUS_URLS", "").split(",") if u.strip()]

# ---- Loudness leveling ---------------------------------------------------
NORMALIZE = env_bool("NORMALIZE", True)
# How the loudness is evened out. "track" (default): each song's loudness is measured before
# it plays and it's turned up or down to the target, with a fast peak limiter on the way out
# (no added delay). "stream": the old continuous leveler (FFmpeg loudnorm), which looks 3 s
# ahead and so adds 3 s to everything a listener hears (skips, the title, the waveform).
LOUDNESS_MODE = env("LOUDNESS_MODE", "track").strip().lower()
LOUDNESS_TARGET = env("LOUDNESS_TARGET", "-14")   # LUFS; -14 like the big streaming apps (was -16: too quiet next to other audio)
LOUDNESS_RANGE = env("LOUDNESS_RANGE", "11")      # LU of dynamics kept within a track
# Opus goes out in Ogg pages of this many seconds. FFmpeg's default (1 s) held the audio back
# until a whole second had been encoded, so the stream arrived ~1 s late and in 1 s lumps.
OGG_PAGE = 0.25
# Seconds from a sound reaching the encoder to it leaving Icecast, per codec (measured with
# FFmpeg 6.1: MP3 frames go out at once; Ogg holds back about a page and a half), plus
# loudnorm's 3 s look-ahead in "stream" mode. See stream_edge().
_LEVELER_DELAY = 3.0 if (NORMALIZE and LOUDNESS_MODE == "stream") else 0.0
OUT_DELAY = {"mp3": 0.1 + _LEVELER_DELAY, "opus": 0.02 + 1.5 * OGG_PAGE + _LEVELER_DELAY}

# ---- Web API -----------------------------------------------------------
API_HOST = env("API_HOST", "127.0.0.1")       # 127.0.0.1 = only Nginx can reach it
API_PORT = int(env("API_PORT", "8080"))

# ---- Skip voting ----------------------------------------------------
SKIP_VOTES_NEEDED = 2          # different listeners (IPs) needed to skip
VOTE_WINDOW = 90               # seconds a vote stays valid
# Each device votes on its own, but one internet address can't cast more than this many
# (stops one person faking a crowd by clearing their browser)
VOTES_PER_IP = max(1, int(os.getenv("VOTES_PER_IP", "3")))
SKIP_FADE_SECONDS = 0.15       # short fade-out instead of a hard cut (the skipper hears the tuning sound over it)
PREFETCH = 2                   # songs kept downloaded and measured in line, so even skips in a row go straight on
DECODER_STALL = 10             # seconds without audio from a decoder before giving up on the file
WATCHDOG_AFTER = 8             # seconds without audio sent before the watchdog reports

# ---- Tiers: star, 1, 0, -1, blocked (see rank.py) --------------------
import rank                    # noqa: E402
LOVE_HALF_DAYS = 21            # likes fade by half in three weeks

# ---- Raw audio between the decoders and the encoder ------------------
SAMPLE_RATE = 44100
CHANNELS = 2
FRAME = 2 * CHANNELS                        # bytes per sample frame (16-bit)
BYTES_PER_SEC = SAMPLE_RATE * FRAME         # 176,400
CHUNK = BYTES_PER_SEC // 50                 # 20 ms per write (in 100 ms steps the stream's newest
                                            # audio jumped about, and players' timing with it)
SILENCE = bytes(CHUNK)
LEAD = 1.0                                  # seconds of audio kept queued ahead of real time
# Every listener hears the same moment at the same time, with a buffer in hand (SYNC): the
# station runs SYNC_LEAD seconds ahead of what's heard, so each player holds that much (a
# tunnel, a lift, a weak signal pass without a break), and plays by the station's clock.
# A skip can't wait for the buffer to run out: it's a cut (Broadcaster.cut), a moment
# SKIP_IN seconds after the vote when every player jumps from what it's playing to the new
# song, together. The station then sends ahead faster than real time until it's SYNC_LEAD
# ahead again (a few seconds of download, nothing heard). Live from the studio it runs only
# LIVE_LEAD ahead (the hosts and the chat would otherwise be half a minute apart).
SYNC = env_bool("SYNC", True)
SYNC_LEAD = float(env("SYNC_LEAD", "25"))
LIVE_LEAD = 1.0
SKIP_IN = 1.5

TG_APP = Client(SESSION_NAME, api_id=API_ID, api_hash=API_HASH, workdir=str(DATA_DIR))

# ---- Studio (logins, uploads, the shared schedule) ---------------------
# Scheduled items cut in on time: the song on air fades out and the item plays.
from studio import Studio                 # noqa: E402  (needs DATA_DIR from above)
from studio_api import build_router       # noqa: E402
from curator import Audience, ListenerStats, Tiers, build_curator_router   # noqa: E402
from geo import CountryLookup              # noqa: E402
from vibe import VibeCache                 # noqa: E402
from notes import FlamingoNotes, build_notes_router   # noqa: E402
from live import LiveStudio, add_pcm, build_live_router     # noqa: E402

UPLOAD_MAX_MB = int(env("UPLOAD_MAX_MB", "50"))
# Sites whose pages may call the studio API from another name (the player falls back
# between raadio.xyz and raadio.run.place). Add a relay's studio name in .env if it uses one.
STUDIO_ORIGINS = ["https://raadio.xyz", "https://raadio.run.place"] + [
    o.strip().rstrip("/") for o in env("STUDIO_ORIGINS", "").split(",") if o.strip()]
STUDIO = Studio(DATA_DIR)
CLEANUP_EVERY = 3600                       # seconds between studio housekeeping runs

# =====================================================================
# STATE
# =====================================================================
current_decoder = None         # FFmpeg decoding the track on air
current_track_id = None
current_track_title = "Unknown Track"
current_track_artist = ""
current_track_started = 0.0
# When a skip lands: the first moment after the old song's fade (the next song), on this
# server's clock, as it's due at the encoder. The vote that skipped gets it in its reply.
skip_turn = {"fut": None, "at": 0.0}
current_track_path = None      # the song being written (SYNC: maybe the one after the one heard)
current_heard_path = None      # ...and the one heard
current_wave_key = None         # key for /api/wave/{key}: the player's waveform follows it
VIBE = VibeCache()
current_is_show = False        # a scheduled studio item is on air (can't be vote-skipped)
skip_votes = {}                # "ip|device" (or "user:name") -> (time of the vote, its weight)
skip_who = []                  # who disliked the song being skipped (for rank.count_vote)
song_likes = set()             # who gave the song on air a thumbs-up (one each per song)
likes_made = {}                # who -> what their like changed, to take it back (see take_back_like)
recent_aired = []              # the songs before this one, newest first: {title, artist, started}


def _vote_weights():
    """VOTE_WEIGHTS=alice=2,bob=3: studio users whose skip vote counts more than one."""
    out = {}
    for part in os.getenv("VOTE_WEIGHTS", "").split(","):
        name, _, w = part.strip().partition("=")
        try:
            if name and int(w) > 1:
                out[name.lower()] = int(w)
        except ValueError:
            pass
    return out


VOTE_WEIGHTS = _vote_weights()


def votes_in():
    return sum(w for _t, w in skip_votes.values())
skip_requested = False
broadcaster = None


# =====================================================================
# DATABASE (track stats: plays, skips, tiers)
# =====================================================================
@contextmanager
def db():
    """One short-lived connection: commits on success, always closes. WAL (set once in
    init_db) lets the studio read while the radio writes, and a write waits up to 10 s
    for a lock instead of failing."""
    conn = sqlite3.connect(DB_FILE, timeout=10)
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def init_db():
    with db() as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("""
            CREATE TABLE IF NOT EXISTS play_log (
                ts INTEGER NOT NULL,
                telegram_msg_id INTEGER NOT NULL,
                reason TEXT NOT NULL
            )
        """)
        conn.execute("CREATE INDEX IF NOT EXISTS play_log_ts ON play_log (ts)")
        conn.execute("""
            CREATE TABLE IF NOT EXISTS track_stats (
                telegram_msg_id INTEGER PRIMARY KEY,
                title TEXT,
                play_count INTEGER DEFAULT 0,
                skip_count INTEGER DEFAULT 0,
                is_blacklisted INTEGER DEFAULT 0,
                tier INTEGER DEFAULT 1,
                skip_score REAL DEFAULT 0
            )
        """)
        existing = {row[1] for row in conn.execute("PRAGMA table_info(track_stats)")}
        if "tier" not in existing:
            conn.execute("ALTER TABLE track_stats ADD COLUMN tier INTEGER DEFAULT 1")
        if "skip_score" not in existing:
            conn.execute("ALTER TABLE track_stats ADD COLUMN skip_score REAL DEFAULT 0")
        if "boost" not in existing:      # (the old "play this more often", moved to star by rank.py)
            conn.execute("ALTER TABLE track_stats ADD COLUMN boost INTEGER DEFAULT 0")
        if "love" not in existing:       # listeners' likes, fading with time (love_at: as of when)
            conn.execute("ALTER TABLE track_stats ADD COLUMN love REAL DEFAULT 0")
            conn.execute("ALTER TABLE track_stats ADD COLUMN love_at REAL")
        moved = rank.ensure_columns(conn)   # (the tier: star 2, 1, 0, -1, blocked -2; see rank.py)
        if moved:
            print(f"Tiers moved to star/1/0/-1/blocked: {moved} songs")
        # About each post in the channel: who posted it (the channel's signature, when the
        # channel signs posts), its hashtags, when it was posted, and when it was pinned
        # (pinned_at: kept while it stays pinned, cleared when it's unpinned)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS track_meta (
                telegram_msg_id INTEGER PRIMARY KEY,
                posted_by TEXT,
                posted_at REAL,
                tags TEXT,
                pinned_at REAL
            )
        """)


def save_track_meta(meta):
    """meta: {msg_id: {"by", "at", "tags"}} from a channel scan."""
    with db() as conn:
        conn.executemany("""
            INSERT INTO track_meta (telegram_msg_id, posted_by, posted_at, tags) VALUES (?, ?, ?, ?)
            ON CONFLICT(telegram_msg_id) DO UPDATE SET
                posted_by = excluded.posted_by, posted_at = excluded.posted_at, tags = excluded.tags
        """, [(i, m.get("by"), m.get("at"), " ".join(sorted(m.get("tags") or ()))) for i, m in meta.items()])


def remember_pins(pinned_ids, pin_dates):
    """The posts pinned right now -> {msg_id: when it was pinned}. The date comes from the
    channel's "pinned a message" notice when there is one, otherwise from when the radio
    first saw it pinned. Unpinned posts lose their date, so pinning again starts afresh."""
    now = time.time()
    with db() as conn:
        if pinned_ids:
            conn.execute("UPDATE track_meta SET pinned_at = NULL WHERE pinned_at IS NOT NULL AND telegram_msg_id NOT IN "
                         f"({','.join('?' * len(pinned_ids))})", list(pinned_ids))
        else:
            conn.execute("UPDATE track_meta SET pinned_at = NULL WHERE pinned_at IS NOT NULL")
        out = {}
        for i in pinned_ids:
            row = conn.execute("SELECT pinned_at FROM track_meta WHERE telegram_msg_id = ?", (i,)).fetchone()
            at = pin_dates.get(i) or (row[0] if row and row[0] else now)
            conn.execute("""INSERT INTO track_meta (telegram_msg_id, pinned_at) VALUES (?, ?)
                            ON CONFLICT(telegram_msg_id) DO UPDATE SET pinned_at = excluded.pinned_at""", (i, at))
            out[i] = at
    return out


def log_track_start(msg_id, title, reason="rotation"):
    """reason: why it was picked (TrackQueue.next), for the studio's most played list."""
    with db() as conn:
        now = int(time.time())
        conn.execute("INSERT INTO play_log VALUES (?, ?, ?)", (now, msg_id, reason))
        conn.execute("DELETE FROM play_log WHERE ts < ?", (now - 400 * 86400,))
        conn.execute("""
            INSERT INTO track_stats (telegram_msg_id, title, play_count)
            VALUES (?, ?, 1)
            ON CONFLICT(telegram_msg_id) DO UPDATE SET
                play_count = play_count + 1,
                title = excluded.title
        """, (msg_id, title))


_STATE = "skip_score, plays_w, score_at, rank, star_until, hold_until"


def _state(row):
    return {"net": row[0] or 0.0, "plays": row[1] or 0.0, "at": row[2], "rank": row[3] or 0,
            "star_until": row[4], "hold_until": row[5]}


def _write_rank(conn, msg_id, st):
    """Save a song's tier and its fading net and plays (and the old columns other readers
    still look at)."""
    r = st["rank"]
    conn.execute("UPDATE track_stats SET rank = ?, skip_score = ?, plays_w = ?, score_at = ?, star_until = ?, "
                 "hold_until = ?, is_blacklisted = ?, tier = ? WHERE telegram_msg_id = ?",
                 (r, st["net"], st["plays"], st["at"], st["star_until"], st["hold_until"],
                  1 if r == rank.BLOCKED else 0, {rank.STAR: 1, 1: 1, 0: 2, -1: 3, rank.BLOCKED: 5}[r], msg_id))
    if st.get("moved") is not None:
        print(f"Track {msg_id}: tier {rank.NAMES[st['moved']]} -> {rank.NAMES[r]}")


def record_result(msg_id, skipped, weight=1.0, who=()):
    """A dislike that skipped the song (weight: how much it counts; a lone listener's, or one
    late in the song, counts less; who: the listeners who disliked it, each counted once a
    day) or a play to the end. See rank.step for how the tier follows."""
    with db() as conn:
        row = conn.execute(f"SELECT {_STATE} FROM track_stats WHERE telegram_msg_id = ?", (msg_id,)).fetchone()
        if not row:
            return
        if skipped:
            who = list(who)
            new = sum(1 for v in who if rank.count_vote(conn, msg_id, v, "dislike"))
            add = rank.DISLIKE * weight * (new / len(who) if who else 1.0)
        else:
            add = rank.FINISH
        st = rank.step(_state(row), add, played=True, voters=rank.voters(conn, msg_id), likers=rank.likers(conn, msg_id))
        _write_rank(conn, msg_id, st)
        if skipped:
            conn.execute("UPDATE track_stats SET skip_count = skip_count + 1 WHERE telegram_msg_id = ?", (msg_id,))
    print(f"Track {msg_id}: rate={rank.rate(st['net'], st['plays']):+.2f}, tier {rank.NAMES[st['rank']]}")


def love_of(love, love_at, now=None):
    """Likes as they stand now: each halves in LOVE_HALF_DAYS."""
    if not love or not love_at:
        return 0.0
    return love * 0.5 ** (((now or time.time()) - love_at) / (LOVE_HALF_DAYS * 86400))


def load_track_info():
    """(blocked ids, id -> tier, id -> rate) from the database. Stars whose two weeks are up
    become tier 1 here."""
    now = time.time()
    with db() as conn:
        expired = conn.execute(f"SELECT telegram_msg_id, {_STATE} FROM track_stats "
                               "WHERE rank = ? AND (star_until IS NULL OR star_until <= ?)", (rank.STAR, now)).fetchall()
        for row in expired:
            _write_rank(conn, row[0], rank.step(_state(row[1:]), now=now))
        rank.prune_votes(conn, now)
        rows = conn.execute("SELECT telegram_msg_id, rank, skip_score, plays_w, score_at FROM track_stats").fetchall()
    if expired:
        print(f"Star time over: {len(expired)} song(s) back to tier 1")
    banned = {r[0] for r in rows if r[1] == rank.BLOCKED}
    ranks = {r[0]: (r[1] if r[1] is not None else 0) for r in rows}
    rates = {r[0]: rank.rate(rank.fade(r[2] or 0.0, r[4], now), rank.fade(r[3] or 0.0, r[4], now)) for r in rows}
    return banned, ranks, rates


def mark_stars(ids_until):
    """{id: until}: songs pinned in the channel or newly posted become stars until then (not
    a blocked song, not one already a star for longer, and not one set in the studio lately:
    rank.hand_wins). Their net and plays carry on."""
    if not ids_until:
        return 0
    now, n = time.time(), 0
    with db() as conn:
        for mid, until in ids_until.items():
            if until <= now:
                continue
            row = conn.execute("SELECT rank, star_until, hand_at FROM track_stats WHERE telegram_msg_id = ?", (mid,)).fetchone()
            if row is None:
                conn.execute("INSERT OR IGNORE INTO track_stats (telegram_msg_id) VALUES (?)", (mid,))
                row = (0, None, None)
            if row[0] == rank.BLOCKED or (row[0] == rank.STAR and (row[1] or 0) >= until) or rank.hand_wins(row[2], now):
                continue
            conn.execute("UPDATE track_stats SET rank = ?, star_until = ?, is_blacklisted = 0, tier = 1 "
                         "WHERE telegram_msg_id = ?", (rank.STAR, until, mid))
            n += 1
    return n


# =====================================================================
# BROADCASTER: the one connection to Icecast
# =====================================================================
# The sound. SOUND=clean (the default): every song exactly as it was uploaded, only turned up
# or down to the same loudness as the others (LOUDNESS_TARGET), with a peak limiter last of
# all. Compared side by side with the songs as they play in Telegram, the station sound below
# was worse: on two songs it scooped ~3 dB out of the low mids (the body of voices and
# instruments), added treble the masters didn't have, narrowed the stereo image and added
# 2.5-4 dB more distortion and noise than everything else together; the codec itself (Opus HQ)
# changed the tone by under 0.3 dB. So it's off, but kept: SOUND=station brings it all back
# (and only then do MATCH_EQ, VINYL and VINYL_NOISE count, so old .env lines can't).
#
# SOUND=station: the station's sound, finished once on the server so every listener hears it
# on every device, and before the encoders.
#  - a gentle station EQ: a little warmth low down, less boxiness around 300 Hz; then per
#    quality, HQ gets a touch of clarity and air on top, Saver (whose top the encoder cuts)
#    gets presence in the middle instead
#  - a vinyl processor, after the idea of Sony's Walkman one: what a record on a turntable
#    adds to the sound. The tonearm's resonance (a soft, slightly ringing bump in the low
#    bass); acoustic feedback (the speakers' low end reaching the stylus again a few
#    milliseconds later, which thickens the sound); a little valve-and-groove warmth (soft,
#    mostly even harmonics, mixed in under the clean sound); the soft top end of a record and
#    a rumble filter; and, faintly, its surface: a few soft crackles and a breath of hiss.
#    VINYL=0 turns it off; VINYL_NOISE=0 keeps it but drops the surface noise.
STATION_SOUND = env("SOUND", "clean").strip().lower() == "station"
VINYL = STATION_SOUND and env_bool("VINYL", True)
VINYL_NOISE = env_bool("VINYL_NOISE", True)


def _valve(ch):
    # tanh with a small bias (the lopsidedness is the even harmonics), less its offset, scaled
    # so quiet sound passes at its own level; only the difference from the clean sound
    z = math.tanh(1.8 * 0.12)
    return f"0.5*((tanh(1.8*(val({ch})+0.12))-{z:.5f})/{1.8 * (1 - z * z):.5f}-val({ch}))"


_SOUND_CHECKED = []


def _sound_works(chain):
    """Can this server's FFmpeg run the vinyl processor? (checked once, on a moment of
    silence: an older FFmpeg missing a filter option must not keep the station off air)"""
    try:
        r = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-f", "lavfi",
                            "-i", "anullsrc=r=48000:cl=stereo", "-t", "0.3",
                            "-filter_complex", "[0:a]" + chain + "anull[o]", "-map", "[o]", "-f", "null", "-"],
                           capture_output=True, timeout=20, check=False)
        return r.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def station_sound():
    """The filters every output shares (ends in a comma, or is empty)."""
    global VINYL
    if not STATION_SOUND:
        return ""
    # (measured on pink noise against 1 kHz: a smooth rise of +1.5..+2.5 dB below 100 Hz, a
    # small dip round 200-300 Hz for the mud, +0.8 dB of presence at 3 kHz, flat above. The
    # old one was lumpy down low: +2.5 dB at 45 Hz, a dip at 95, a bump at 130.)
    eq = "bass=g=1.4:f=100:t=s:w=0.6,equalizer=f=300:t=q:w=0.8:g=-1,equalizer=f=3000:t=q:w=0.9:g=0.8,"
    if VINYL and not _SOUND_CHECKED:
        _SOUND_CHECKED.append(1)
        if not _sound_works(_vinyl(eq)):
            print("Sound: this FFmpeg can't run the vinyl processor; playing without it")
            VINYL = False
    return _vinyl(eq) if VINYL else eq


def _vinyl(eq):
    arm = "highpass=f=28:p=2,"         # (the narrow +1.5 dB at 72 Hz stacked on the bass: gone)
    split = "asplit=3[vd][vf][vw];"
    # (1 ms behind: 7 ms combed the bass, a dip at 95 Hz and a bump at 130)
    feedback = "[vf]highpass=f=40,lowpass=f=260,adelay=1|1,volume=-15dB[vfb];"
    warmth = f"[vw]aeval=exprs='{_valve(0)}|{_valve(1)}':c=same,highpass=f=18[vwm];"
    parts, n = "[vd][vfb][vwm]", 3
    noise = ""
    if VINYL_NOISE:
        # (a crackle every few hundred ms on average, softened to the clicks of a clean record,
        # and hiss some 70 dB down)
        noise = ("aevalsrc=exprs='if(lt(random(0)\\,0.00005)\\,(random(1)-0.5)*0.2\\,0)+(random(2)-0.5)*0.0012'"
                 ":s=48000:c=mono,highpass=f=350,lowpass=f=5500,aformat=channel_layouts=stereo[vn];")
        parts, n = parts + "[vn]", 4
    return (eq + arm + split + feedback + warmth + noise + parts
            + f"amix=inputs={n}:duration=first:normalize=0,lowpass=f=17500:w=0.5,")


def station_finish():
    """The last touch before the peak limiter (ends in a comma). HQ and Saver get the same
    finish, so switching between them (the player crossfades one into the other) changes
    nothing but the codec's own top end; they used to differ by up to 1.5 dB. Being the
    same, it runs once for every stream, before they split (four copies of it and of the
    limiter made the same samples four times: ~6% of the encoder's work)."""
    return "treble=g=2:f=10000:t=s:w=0.6," if STATION_SOUND else ""


def encoder_command(mp3_url, opus_url=None, lite_url=None, mp3_lite_url=None):
    """One encoder: raw PCM in, MP3 (+ Opus HQ + Opus Saver + MP3 Saver) out.

    With NORMALIZE on, songs arrive already turned to the target loudness (play_file); in
    "stream" mode it's one continuous EBU R128 leveler (loudnorm) instead, which costs ~3 s of
    extra delay. Then, with SOUND=station only, a soft compressor, the station sound
    (station_sound: EQ and the vinyl processor) and the finish; always a peak limiter last. Opus goes out in short
    Ogg pages (OGG_PAGE) so it reaches listeners as steadily as MP3 does.
    """
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error",
           "-f", "s16le", "-ar", str(SAMPLE_RATE), "-ac", str(CHANNELS), "-i", "pipe:0"]

    def opus(bitrate, url):
        return ["-c:a", "libopus", "-b:a", bitrate, "-vbr", "on", "-application", "audio",
                "-ar", "48000", "-content_type", "audio/ogg", "-f", "ogg",
                "-page_duration", str(int(OGG_PAGE * 1_000_000)), "-flush_packets", "1", url]

    outputs = [["-c:a", "libmp3lame", "-b:a", BITRATE, "-content_type", "audio/mpeg",
                "-f", "mp3", mp3_url]]
    if opus_url:
        outputs.append(opus(OPUS_BITRATE, opus_url))
    if lite_url:
        outputs.append(opus(OPUS_LITE_BITRATE, lite_url))
    if mp3_lite_url:
        outputs.append(["-c:a", "libmp3lame", "-b:a", MP3_LITE_BITRATE, "-content_type", "audio/mpeg",
                        "-f", "mp3", mp3_lite_url])

    if NORMALIZE and LOUDNESS_MODE == "stream":
        level = f"loudnorm=I={LOUDNESS_TARGET}:TP=-1.5:LRA={LOUDNESS_RANGE},aresample=48000,"
    elif NORMALIZE and not STATION_SOUND:
        level = "aresample=48000,"     # (songs arrive already at the target loudness: clean, see SOUND)
    elif NORMALIZE:
        # songs arrive already at the target loudness and tone (play_file); a soft compressor
        # (about 2:1 above -18 dB, slow enough not to pump) holds the music together a
        # little, the way a radio station's does (no look-ahead: nothing is held back the way
        # loudnorm's 3 s window was)
        level = "acompressor=threshold=-18dB:ratio=1.8:attack=25:release=280:knee=6:detection=rms:makeup=1.6dB,aresample=48000,"
    else:
        level = "aresample=48000,"
    # the peak limiter last of all, then one copy of the sound for each output
    graph = ("[0:a]" + level + station_sound() + station_finish()
             + LIMITER + ","
             + f"asplit={len(outputs)}" + "".join(f"[o{k}]" for k in range(len(outputs))))
    cmd += ["-filter_complex", graph]
    for k, out in enumerate(outputs):
        cmd += ["-map", f"[o{k}]", *out]
    return cmd


def stream_edge():
    """Seconds by which each stream's newest audio, as it leaves Icecast, is ahead of its
    due time: the broadcaster keeps ~LEAD queued in front of real time, and the encoder (and
    the Opus pages) hold a little back. A listener hears a moment `edge` seconds before it's
    due, plus whatever their player has buffered."""
    lead = (broadcaster.ahead() if SYNC and broadcaster else LEAD) + CHUNK / BYTES_PER_SEC / 2   # (it tops up in CHUNK steps)
    return {k: round(lead - d, 3) for k, d in OUT_DELAY.items()}


class Broadcaster:
    """Feeds raw PCM into a single FFmpeg encoder at real-time speed.

    The pacing matters: Icecast doesn't slow a source down, so sending audio
    faster than real time would pile up in listeners' buffers.
    """

    def __init__(self):
        self.proc = None
        self.t0 = 0.0
        self.sent = 0
        self.last_write = 0.0          # for the watchdog
        self.lead = SYNC_LEAD if SYNC else LEAD
        self.cuts = []                 # this encoder's cuts, oldest first (see cut)
        self.shifted = 0.0             # ...and what they took off its clock, together
        self.gen = 0                   # a new encoder: a new stream, its own clock

    async def start(self):
        lite = OPUS_ENABLED and bool(OPUS_LITE_BITRATE)
        cmd = encoder_command(ICECAST_URL, OPUS_URL if OPUS_ENABLED else None,
                              OPUS_LITE_URL if lite else None,
                              MP3_LITE_URL if MP3_LITE_BITRATE else None)
        self.proc = await asyncio.create_subprocess_exec(
            *cmd, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.DEVNULL
        )
        self.t0 = time.monotonic()
        self.sent = 0
        self.cuts, self.shifted = [], 0.0
        self.gen += 1
        print("Encoder started, streaming to Icecast"
              + (f" (/radio.mp3 {BITRATE} + /radio.opus {OPUS_BITRATE}"
                 + (f" + /radio-lite.opus {OPUS_LITE_BITRATE}" if lite else "") + ")"
                 if OPUS_ENABLED else f" (/radio.mp3 {BITRATE})")
              + (f" + /radio-lite.mp3 {MP3_LITE_BITRATE}" if MP3_LITE_BITRATE else "")
              + (f", loudness leveled to {LOUDNESS_TARGET} LUFS"
                 + (" (continuous)" if LOUDNESS_MODE == "stream" else " per track") if NORMALIZE else "")
              + (", station sound (EQ, compressor" + (", vinyl" if VINYL else "") + ")" if STATION_SOUND else ", clean sound"))

    async def _ensure(self):
        if self.proc is not None and self.proc.returncode is None:
            return
        if self.proc is not None:
            print(f"Encoder stopped (code {self.proc.returncode}); restarting in 2 s")
            await asyncio.sleep(2)
        await self.start()

    async def write(self, data: bytes):
        await self._ensure()
        ahead = self.sent / BYTES_PER_SEC - (time.monotonic() - self.t0)
        if ahead > self.lead:
            await asyncio.sleep(ahead - self.lead)
        elif ahead < -2.0:
            # The event loop stalled; carry on from now instead of bursting to catch up
            self.t0 = time.monotonic() - self.sent / BYTES_PER_SEC
        try:
            self.proc.stdin.write(data)
            await self.proc.stdin.drain()
            self.sent += len(data)
            self.last_write = time.monotonic()
        except (BrokenPipeError, ConnectionResetError):
            print("Encoder pipe closed (Icecast restarted or rejected the source?)")
            await self.stop()

    def pos(self) -> float:
        """Where the next audio goes, in seconds of this encoder's stream (its sample count:
        an Opus stream's granule positions, which players read as their currentTime)."""
        return self.sent / BYTES_PER_SEC

    def clock0(self):
        """clock() as it was before any cut: what players count this stream's moments from
        (each cut since then is sent along with it, and how much it took off)."""
        c = self.clock()
        return None if c is None else c + self.shifted

    def due_of(self, s):
        """When the moment s seconds into this stream is heard, on this server's clock."""
        c = self.clock0()
        if c is None:
            return None
        return c + s - sum(k["shift"] for k in self.cuts if k["to"] <= s)

    def cut(self, at, to=None):
        """At `at` (wall clock) every player jumps from what it's playing then to `to` (seconds
        into the stream; default: the next audio written). What lay between is never heard;
        the clock moves back by that much, so the station sends ahead again at once."""
        c = self.clock()
        if c is None:
            return None
        frm = round(at - c, 3)                   # (heard at `at`: no later cut can come before it)
        # (rounded down: rounded up, it lay a hair after the new song's first sample, so that song
        # counted as heard before the cut, and its name came up to SYNC_LEAD late, or never)
        to = math.floor((self.pos() if to is None else to) * 1000) / 1000
        shift = round(to - frm, 3)
        if shift < 0.05:
            return None
        self.t0 -= shift
        self.shifted += shift
        k = {"from": frm, "to": to, "at": round(at, 3), "shift": shift}
        self.cuts.append(k)
        return k

    def ahead(self) -> float:
        """Seconds of audio already handed to the encoder but not yet due (up to its lead).
        A track that starts now is really heard this much later."""
        if not self.sent:
            return 0.0
        return max(0.0, self.sent / BYTES_PER_SEC - (time.monotonic() - self.t0))

    def clock(self):
        """When the encoder's first sample was due, on this server's wall clock (None while
        it isn't running). The encoder counts samples from there, and an Opus stream carries
        that count (Ogg granule positions), which Chrome reports as the audio's currentTime:
        so a player can tell exactly which moment it is playing, whatever it has buffered."""
        if self.proc is None or self.proc.returncode is not None or not self.sent:
            return None
        return time.time() - (time.monotonic() - self.t0)

    async def pump_until(self, task, stop=None):
        """Stream silence until the task finishes (or stop() turns true)."""
        while not task.done():
            if stop is not None and stop():
                return
            await self.write(SILENCE)

    async def stop(self):
        proc, self.proc = self.proc, None
        if proc is None:
            return
        if proc.returncode is None:
            try:
                proc.stdin.close()
            except Exception:
                pass
            try:
                await asyncio.wait_for(proc.wait(), 3)
            except TimeoutError:
                proc.kill()
                await proc.wait()
        # keep the exit code visible for the restart message
        self.proc = proc


def print_await_chain(task):
    """Every coroutine the task is waiting through, outermost first."""
    coro = task.get_coro()
    seen = 0
    while coro is not None and seen < 30:
        frame = getattr(coro, "cr_frame", None) or getattr(coro, "gi_frame", None)
        if frame is not None:
            print(f"  {frame.f_code.co_filename}:{frame.f_lineno} in {frame.f_code.co_name}")
        coro = getattr(coro, "cr_await", None) or getattr(coro, "gi_yieldfrom", None)
        seen += 1
    if coro is not None:
        print(f"  ... waiting on {coro!r}")
    sys.stdout.flush()


def start_watchdog(loop, radio_task):
    """If no audio reaches the encoder for WATCHDOG_AFTER seconds, print where the
    radio loop is. Runs in its own thread so it works even if the event loop froze."""
    main_id = threading.main_thread().ident

    def run():
        reported = False
        while not radio_task.done():
            time.sleep(2)
            bc = broadcaster
            if not bc or not bc.last_write:
                continue
            idle = time.monotonic() - bc.last_write
            if idle < WATCHDOG_AFTER:
                reported = False
                continue
            if reported:
                continue
            reported = True
            print(f"WATCHDOG: no audio sent for {idle:.0f} s. Main thread is at:")
            frame = sys._current_frames().get(main_id)
            if frame is not None:
                traceback.print_stack(frame, file=sys.stdout)
            print("WATCHDOG: radio loop task is waiting at:")
            loop.call_soon_threadsafe(lambda: print_await_chain(radio_task))
            sys.stdout.flush()

    threading.Thread(target=run, name="watchdog", daemon=True).start()


def fade(chunk: bytes, start: float, end: float) -> bytes:
    """Linear gain ramp over 16-bit stereo PCM."""
    samples = array("h")
    samples.frombytes(chunk[: len(chunk) // FRAME * FRAME])
    frames = len(samples) // CHANNELS
    for i in range(frames):
        g = start + (end - start) * i / max(1, frames)
        for c in range(CHANNELS):
            j = i * CHANNELS + c
            samples[j] = int(samples[j] * g)
    return samples.tobytes()


# =====================================================================
# APP
# =====================================================================
@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    clear_leftovers()                  # nothing is playing yet: every song file is stray
    radio_task = asyncio.create_task(live_radio_loop())
    library_task = asyncio.create_task(library_loop())     # every song's better copy, found ahead of time

    def _died(task):
        if task.cancelled():
            return
        exc = task.exception()
        if exc is not None:
            print("Radio loop stopped:\n" + "".join(
                traceback.format_exception(type(exc), exc, exc.__traceback__)))
            os._exit(1)          # Docker restarts the controller within seconds
    radio_task.add_done_callback(_died)
    start_watchdog(asyncio.get_running_loop(), radio_task)
    stats_task = asyncio.create_task(LISTENER_STATS.run())
    audience_task = asyncio.create_task(AUDIENCE.run())
    geo_task = asyncio.create_task(GEO.keep_fresh())
    notes_task = asyncio.create_task(NOTES.run())
    yield
    notes_task.cancel()
    stats_task.cancel()
    audience_task.cancel()
    geo_task.cancel()
    radio_task.cancel()
    library_task.cancel()
    if current_decoder and current_decoder.returncode is None:
        current_decoder.kill()
    if broadcaster:
        await broadcaster.stop()


app = FastAPI(lifespan=lifespan)

# Listeners' endpoints answer any site (relays, players opened under another name); the
# studio API only answers pages from our own names.
PUBLIC_PATHS = re.compile(r"^/(now-playing|skip|note)$|^/api/(upcoming|track/|wave/|chat$)")


class SplitCORS:
    def __init__(self, app):
        methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
        self.public = CORSMiddleware(app, allow_origins=["*"], allow_methods=methods, allow_headers=["*"])
        self.studio = CORSMiddleware(app, allow_origins=STUDIO_ORIGINS, allow_methods=methods, allow_headers=["*"])

    async def __call__(self, scope, receive, send):
        public = scope["type"] != "http" or PUBLIC_PATHS.match(scope["path"])
        await (self.public if public else self.studio)(scope, receive, send)


app.add_middleware(SplitCORS)


def get_client_ip(request: Request) -> str:
    # The API only listens on 127.0.0.1 behind Nginx, so these headers are
    # set by Nginx and can be trusted. Without this every vote would look
    # like it came from 127.0.0.1.
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host


studio_router, current_user = build_router(STUDIO, get_client_ip, max_upload_mb=UPLOAD_MAX_MB)
app.include_router(studio_router)
LISTENER_STATS = ListenerStats(STUDIO.db_path, f"http://{ICECAST_HOST}:{ICECAST_PORT}/status-json.xsl",
                               relays=RELAY_STATUS_URLS)
GEO = CountryLookup(DATA_DIR)
AUDIENCE = Audience(STUDIO.db_path, GEO)
NOTES = FlamingoNotes(STUDIO.db_path)       # notes listeners leave by catching a flamingo (notes.py)
NOTES.on_event = lambda kind, ip: AUDIENCE.event(kind, None, ip)
app.include_router(build_curator_router(LISTENER_STATS, Tiers(DB_FILE), current_user, AUDIENCE, NOTES))
app.include_router(build_notes_router(NOTES, current_user, get_client_ip))
def _forget_live_song(media_id):
    """A song played (or dropped) in a live show: its upload goes, unless it's on the schedule."""
    try:
        STUDIO.delete_media(media_id)
    except (ValueError, LookupError):
        pass
    except Exception as e:
        print(f"Live: couldn't remove a played song: {e}")


LIVE = LiveStudio(STUDIO.db_path, NOTES.problem, NOTES.clean, _forget_live_song)   # a host live from the studio, and its chat (live.py)
app.include_router(build_live_router(LIVE, current_user, get_client_ip, STUDIO.user_for_token, STUDIO.get_media))


# =====================================================================
# THE LAST FEW SONGS ON DISK
# The last few downloaded songs are kept for a while instead of deleted at once, and
# anything left behind (a restart, a crash, a song fetched but never played) is cleared.
# =====================================================================
KEEP_RECENT = 3                    # songs kept on disk after they start
CACHE_DIR = DATA_DIR / "cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
recent_tracks = {}                 # msg_id -> {path, title, artist, started}


def clear_leftovers(older_than=0.0):
    """Delete song files nothing refers to: downloads (and .m4a copies from before) left
    behind by a restart, a crash or a track that was fetched but never played. Studio files live
    elsewhere (data/studio) and are never touched here."""
    keep = {os.path.realpath(r["path"]) for r in recent_tracks.values()}
    keep |= {os.path.realpath(CACHE_DIR / f"{i}.m4a") for i in recent_tracks}
    for p in (current_track_path, current_heard_path):
        if p:
            keep.add(os.path.realpath(p))
    keep |= {os.path.realpath(got[3]) for got in map(_ready, COMING) if got}   # waiting in line
    now, freed = time.time(), 0
    for folder in (DOWNLOAD_DIR, CACHE_DIR):
        for f in folder.iterdir():
            try:
                if not f.is_file() or os.path.realpath(f) in keep:
                    continue
                st = f.stat()
                if now - st.st_mtime < older_than:
                    continue           # probably the next song, still downloading
                f.unlink()
                freed += st.st_size
            except FileNotFoundError:
                pass
            except Exception as e:
                print(f"Couldn't remove {f}: {e}")
    if freed:
        print(f"Removed {freed / 1e6:.1f} MB of leftover song files")


_sweep = {"n": 0}


def keep_recent(msg_id, path, title, artist):
    """Called when a song finishes: keep it, and drop the oldest beyond KEEP_RECENT."""
    if not path or not os.path.exists(path):
        return
    recent_tracks[msg_id] = {"path": path, "title": title, "artist": artist,
                             "started": current_track_started if current_track_id == msg_id else time.time()}
    _sweep["n"] += 1
    if _sweep["n"] % 10 == 0:
        clear_leftovers(older_than=3 * 3600)   # every 10 songs, anything stray for 3+ hours
    while len(recent_tracks) > KEEP_RECENT:
        old_id = next(iter(recent_tracks))
        old = recent_tracks.pop(old_id)
        for f in (old["path"], CACHE_DIR / f"{old_id}.m4a"):
            try:
                os.remove(f)
            except FileNotFoundError:
                pass
            except Exception as e:
                print(f"Failed to clear temp file: {e}")


def track_is_playing():
    if SYNC:                           # (what's heard: its writing may be over already)
        return current_track_id is not None and current_track_title != "Unknown Track"
    return current_decoder is not None and current_decoder.returncode is None and current_track_id


def skip_pending():
    """A skip of the song on air is on its way (the song fading out, or everyone's cut to come)."""
    return skip_requested or (SYNC and _skip_cut["id"] is not None and _skip_cut["id"] == current_track_id)


_skip_cut = {"id": None}               # (SYNC) the song on air a vote has skipped, until it's gone
skip_ctx = {}                          # (SYNC) when the skip being faded out cuts for everyone


async def votes_needed():
    """Votes it takes to skip. Alone on the station (Icecast counts one listener, or can't
    say), there is nobody else to agree, so the one vote is enough and the song goes at
    once instead of waiting for a second listener who isn't there."""
    try:
        listening = await asyncio.wait_for(LISTENER_STATS.live(), 1.5)
    except Exception:
        listening = None
    if listening is not None and listening <= 1:
        return 1
    return SKIP_VOTES_NEEDED


def like_result(msg_id, who=None):
    """A like (each listener's counts once a day): net comes down by as much as a dislike
    puts it up, and enough recent likes (rank.STAR_LOVE, each fading over weeks) make the
    song a star for two weeks. Returns what it changed, for unlike (None: it didn't count)."""
    with db() as conn:
        row = conn.execute(f"SELECT {_STATE}, love, love_at, hand_at FROM track_stats WHERE telegram_msg_id = ?",
                           (msg_id,)).fetchone()
        if not row or (who and not rank.count_vote(conn, msg_id, who, "like")):
            return None
        likers = rank.likers(conn, msg_id)
        st = rank.step(_state(row), rank.LIKE, voters=rank.voters(conn, msg_id), likers=likers)
        love = love_of(row[6], row[7]) + 1
        # (a star from likes needs them from MIN_LIKERS different listeners, as moving up does:
        # one listener liking it every day doesn't make it one)
        if love >= rank.STAR_LOVE and likers >= rank.MIN_LIKERS and st["rank"] not in (rank.STAR, rank.BLOCKED) \
                and not rank.hand_wins(row[8]):
            st.update(rank=rank.STAR, star_until=time.time() + rank.STAR_DAYS * 86400, moved=st["rank"])
        _write_rank(conn, msg_id, st)
        conn.execute("UPDATE track_stats SET love = ?, love_at = ? WHERE telegram_msg_id = ?", (love, time.time(), msg_id))
    return {"song": msg_id, "who": who, "at": st["at"], "before": _state(row), "after": st}


def unlike(did):
    """Take back a like (did: what like_result returned): its vote, its part of the net and of the
    recent likes, and the tier it moved the song to, unless something else has moved it since."""
    now = time.time()
    with db() as conn:
        row = conn.execute(f"SELECT {_STATE}, love, love_at FROM track_stats WHERE telegram_msg_id = ?",
                           (did["song"],)).fetchone()
        if not row:
            return
        if did["who"]:
            rank.drop_vote(conn, did["song"], did["who"], "like", did["at"])
        conn.execute("UPDATE track_stats SET love = ?, love_at = ? WHERE telegram_msg_id = ?",
                     (max(0.0, love_of(row[6], row[7], now) - 1), now, did["song"]))
        st, before, after = _state(row), did["before"], did["after"]
        if st["rank"] != after["rank"]:
            return
        net = rank.fade(st["net"], st["at"], now) + rank.fade(before["net"], before["at"], did["at"]) - after["net"]
        _write_rank(conn, did["song"], {
            "rank": before["rank"], "net": net, "plays": rank.fade(st["plays"], st["at"], now), "at": now,
            "star_until": before["star_until"], "hold_until": before["hold_until"],
            "moved": after["rank"] if after["rank"] != before["rank"] else None})


async def take_back_like(who, client_ip):
    """A dislike from someone who has just liked this song: the like goes, and no dislike is
    counted. A skip vote the like had taken back from someone else waits again."""
    song_likes.discard(who)
    made = likes_made.pop(who, None)
    if made:
        for k, (ts, w) in made["votes"].items():
            if k != who and k not in skip_votes and k not in song_likes and time.time() - ts <= VOTE_WINDOW:
                skip_votes[k] = (ts, w)
        if made["did"]:
            await asyncio.to_thread(unlike, made["did"])
        AUDIENCE.take_back("like", made["song"], client_ip)
    np_bump()
    print("A like taken back")
    return {"status": "undone", "skipped": False, "undone": True, "message": "Like taken back. No vote counted."}


async def register_like(request: Request):
    """The thumbs-up (POST /skip?up=1: the same address as a skip vote, so Nginx and the
    relays need nothing new). It takes back one skip vote waiting on this song, so it takes
    one more listener to skip it, and makes the song come round a little more often."""
    if not track_is_playing() or current_is_show or skip_pending():
        return {"status": "error", "liked": False, "message": "Nothing to like right now."}
    if heard_ended(request):
        return {"status": "ignored", "liked": False, "message": "That song has just ended."}
    client_ip = get_client_ip(request)
    device = request.query_params.get("d", "")
    if not re.fullmatch(r"[a-z0-9]{8,32}", device):
        device = "-"
    who = f"{client_ip}|{device}"
    if who in song_likes:
        return {"status": "ignored", "liked": True, "message": "You already liked this one."}
    if sum(1 for k in song_likes if k.split("|", 1)[0] == client_ip) >= VOTES_PER_IP:
        return {"status": "ignored", "liked": False, "message": "Enough likes from your network already."}
    song_likes.add(who)
    votes = {}                         # changed their mind: their own skip vote goes
    if skip_votes:                     # otherwise the newest vote against it
        k = who if who in skip_votes else max(skip_votes, key=lambda k: skip_votes[k][0])
        votes[k] = skip_votes.pop(k)
    rescued = bool(votes)
    song = current_track_id
    made = likes_made[who] = {"song": song, "votes": votes, "did": None}
    made["did"] = await asyncio.to_thread(like_result, song, who)
    AUDIENCE.event("like", song, client_ip)
    np_bump()
    # (no addresses in the log: a leaked log mustn't say who listens, from Iran above all)
    print("Thumbs-up" + (" (took back a skip vote)" if rescued else ""))
    return {"status": "success", "liked": True, "rescued": rescued,
            "message": "Saved from a skip!" if rescued else "Liked. It'll come round more often."}


def heard_ended(request: Request) -> bool:
    """The player says which song its listener is hearing (?id=). Listeners run up to ~30 s
    behind the station (the player's buffer for dropped connections), so near the end of a
    song the station may already be on the next one: a vote then is for a song that's over,
    not for the one the listener hasn't heard yet. (Players from before ?id= send none.)"""
    heard = request.query_params.get("id")
    return bool(heard) and current_track_id is not None and heard != str(current_track_id)


@app.post("/skip")
async def register_skip_vote(request: Request):
    global skip_requested

    if request.query_params.get("up") == "1":
        return await register_like(request)
    if not track_is_playing() or skip_pending():
        return {"status": "error", "skipped": False,
                "message": "No track is playing right now."}
    if current_is_show:
        return {"status": "error", "skipped": False,
                "message": "Studio shows can't be skipped."}
    if heard_ended(request):
        return {"status": "ignored", "skipped": False, "message": "That song has just ended."}
    # liked a moment ago, and now disliked: neither counts. (undo=1: the player knows of a like
    # this controller may not, from before a restart or another network: still no dislike)
    device = request.query_params.get("d", "")
    liker = f"{get_client_ip(request)}|{device if re.fullmatch(r'[a-z0-9]{8,32}', device) else '-'}"
    if liker in song_likes or request.query_params.get("undo") == "1":
        return await take_back_like(liker, get_client_ip(request))

    now = time.time()
    for key, (ts, _w) in list(skip_votes.items()):
        if now - ts > VOTE_WINDOW:
            del skip_votes[key]

    client_ip = get_client_ip(request)
    # Signed in to the studio as someone in VOTE_WEIGHTS? That vote counts more (the player
    # only sends the sign-in over HTTPS). Their vote is theirs, whichever device it's from.
    weight, voter = 1, None
    auth = request.headers.get("authorization", "")
    if auth[:7].lower() == "bearer " and VOTE_WEIGHTS:
        user = STUDIO.user_for_token(auth[7:].strip())
        if user and user["username"].lower() in VOTE_WEIGHTS:
            weight = VOTE_WEIGHTS[user["username"].lower()]
            voter = "user:" + user["username"].lower()
    if voter is None:
        device = request.query_params.get("d", "")
        if not re.fullmatch(r"[a-z0-9]{8,32}", device):
            device = "-"               # old players: one vote per address, like before
        voter = f"{client_ip}|{device}"
        if voter not in skip_votes:
            same_ip = sum(1 for k in skip_votes if k.split("|", 1)[0] == client_ip)
            if same_ip >= VOTES_PER_IP:
                return {"status": "ignored", "skipped": False,
                        "message": "Enough dislikes from your network already. Waiting for someone else."}
    if voter in skip_votes:
        return {"status": "ignored", "skipped": False,
                "message": "You already disliked it. Waiting for one more person."}

    skip_votes[voter] = (now, weight)
    needed = await votes_needed()
    print(f"Skip vote (x{weight}): {votes_in()}/{needed}")

    AUDIENCE.event("vote", current_track_id, client_ip)
    np_bump()
    if votes_in() >= needed:
        print(f"Skipping track globally: {current_track_title}")
        AUDIENCE.event("skip", current_track_id, None)
        if SYNC:
            _skip_cut["id"] = current_track_id
            _skipped.add(current_track_id)
            nxt = heard_next()
            writing = current_decoder is not None and current_decoder.returncode is None
            if nxt is not None or not writing:
                # what's heard has been written to its end already (the station is on the next
                # item, or waiting for it): everyone jumps there, nothing to stop
                who = list(skip_votes)
                skip_votes.clear()
                at = time.time() + SKIP_IN
                station_cut(at, nxt["s"] if nxt is not None else None)
                if isinstance(current_track_id, int):
                    await asyncio.to_thread(record_result, current_track_id, True, 1.0, who)
                return {"status": "success", "skipped": True, "lands_at": at,
                        "message": ("Your dislike counts double. Skipping!" if weight > 1 else "Enough dislikes. Skipping!")}
            skip_ctx["at"] = time.time() + SKIP_IN   # (play_file cuts there, see SYNC)
        skip_requested = True          # the play loop fades it out and moves on
        skip_who[:] = list(skip_votes)  # (each counted once a day against the song)
        skip_votes.clear()
        fut = skip_turn["fut"] = asyncio.get_running_loop().create_future()
        lands_at = None
        try:                           # (the play loop answers within a fade's length)
            lands_at = await asyncio.wait_for(asyncio.shield(fut), 1.5)
        except Exception:
            pass
        return {"lands_at": lands_at, "status": "success", "skipped": True,
                "message": ("Your dislike counts double. Skipping!" if weight > 1 else "Enough dislikes. Skipping!")}

    return {"status": "success", "skipped": False,
            "message": f"Dislike counted ({votes_in()}/{needed}). "
                       f"Waiting for one more listener."}


@app.get("/now-playing")
async def now_playing(request: Request):
    """What's on air. The web player uses `id` to notice track changes; it adds ?on=1
    while its audio is playing, which is how the studio counts listeners per country.
    ?v=<the reply's v>&wait=1: the answer waits (up to 20 s) until something in it changes, so
    a cut reaches every player in time to jump with the rest (SYNC)."""
    AUDIENCE.seen(get_client_ip(request), request.query_params.get("on") == "1")
    if request.query_params.get("wait") == "1" and request.query_params.get("v") == str(_np["v"]):
        if _np["ev"] is None:
            _np["ev"] = asyncio.Event()
        try:
            await asyncio.wait_for(_np["ev"].wait(), 20)
        except (TimeoutError, asyncio.TimeoutError):
            pass
    nxt = next_up()
    later = heard_next() if SYNC else None
    if later is not None and not later["show"] and later["title"]:
        nxt = {"id": later["id"], "title": later["title"], "artist": later["artist"]}
    return {
        "id": current_track_id,
        "title": current_track_title,
        "artist": current_track_artist,
        "started_at": current_track_started,
        # songs ending on their own blend into the next over this many seconds (no gap to wait in)
        "blend": BLEND_FADE if BLEND else 0,
        "votes": votes_in(),
        "needed": await votes_needed(),
        "show": current_is_show,
        # the song's cover is at /api/track/{id}/cover (the phone's notification)
        "cover": bool(not current_is_show and current_track_id in covers.COVERS),
        "wave": current_wave_key,      # fetch /api/wave/{wave} for the waveform
        # the song lined up next (once it's downloaded), for the flamingo's "next up" message
        "next": ({"title": nxt["title"], "artist": nxt["artist"]}
                 if nxt and nxt["title"] and nxt["id"] != current_track_id else None),
        "now": time.time(),            # server clock, so the player can line the waveform up
        # How far each stream's newest audio runs ahead of its due time (started_at is a due
        # time), and when the encoder's first sample was due: with these a player works out
        # exactly which moment it's hearing (the title, the waveform, where a skip lands).
        "edge": stream_edge(),
        "clock": broadcaster.clock0() if broadcaster else None,
        # SYNC: everyone plays the moment due now, `lead` s behind the newest audio; and the
        # cuts (stream seconds `from` -> `to` at `at`; `shift` taken off the clock each),
        # with what older ones took off together (`before`)
        "sync": ({"lead": broadcaster.lead,
                  "cuts": [k for k in broadcaster.cuts if k["at"] > time.time() - 600],
                  "before": round(sum(k["shift"] for k in broadcaster.cuts if k["at"] <= time.time() - 600), 3)}
                 if SYNC and broadcaster else None),
        "v": _np["v"],
        "delay": max(0.0, -stream_edge()["mp3"]),   # (the same for players from before "edge")
        "sky": NOTES.sky_now(),        # a flamingo skywriting a listener's note, for everyone
        "notes_open": NOTES.has_room(),  # room for another note: flamingos come round to be caught
        "live": LIVE.state(),          # a host live from the studio: {title, host, room, since}; the chat is open
        "recent": recent_aired,        # the 5 songs before this one, newest first (the guide's history)
        "likes": len(song_likes),
    }


@app.get("/api/track/{track_id}/cover")
async def track_cover(track_id: int):
    """A song's cover (covers.py), while it's one of the last few."""
    jpeg = covers.COVERS.get(track_id)
    if not jpeg:
        raise HTTPException(404, "No cover")
    return Response(jpeg, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=3600"})


@app.get("/api/wave/{key}")
async def wave(key: str):
    """Bass / mid / high levels, 10 a second, for the waveform (see vibe.py)."""
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", key):
        raise HTTPException(404, "Unknown")
    data = await VIBE.get(key)
    if not data:
        raise HTTPException(404, "Not ready")
    return JSONResponse(data, headers={"Cache-Control": "public, max-age=86400"})


# =====================================================================
# TRACK QUEUE
# =====================================================================
# The channel's songs, kept between rounds. A round used to re-read the whole channel
# history from Telegram (one request per 100 posts); now only posts newer than the last
# one seen are fetched, and the full list is re-read every CHANNEL_RESCAN_S (to notice
# deleted or edited posts).
CHANNEL_RESCAN_S = 6 * 3600
_channel = {"tracks": {}, "dates": {}, "meta": {}, "pins": {}, "full_at": 0.0, "max_id": 0}

# Summer songs: posts tagged #SummerBaby play about three times as often in June, July
# and August. Pinned songs get the new-upload priority for two weeks after being pinned.
SUMMER_TAG = env("SUMMER_TAG", "SummerBaby").lstrip("#").lower()
SUMMER_MONTHS = {6, 7, 8}
SUMMER_TIMES = max(1, int(env("SUMMER_TIMES", "3")))
PIN_DAYS = float(env("PIN_DAYS", "14"))
_HASHTAG = re.compile(r"#(\w+)", re.UNICODE)


def _tags_of(message):
    return {t.lower() for t in _HASHTAG.findall((message.caption or "") + " " + (message.text or ""))}


def _meta_of(message):
    return {"by": (getattr(message, "author_signature", None) or "").strip() or None,
            "at": message.date.timestamp() if message.date else 0.0,
            "tags": _tags_of(message)}


def _pin_of(message):
    """(pinned post id, when) for the channel's "pinned a message" notice, else None."""
    pinned = getattr(message, "pinned_message", None)
    if pinned is None or not getattr(message, "service", None):
        return None
    return pinned.id, (message.date.timestamp() if message.date else time.time())


def is_summer(now=None):
    return datetime.fromtimestamp(now or time.time(), UTC).month in SUMMER_MONTHS


_DASH = re.compile(r"\s+[-–—|]\s+")
_EXT = re.compile(r"\.(mp3|m4a|aac|ogg|opus|flac|wav)$", re.I)


def split_title(title, artist):
    """(title, artist), with the artist taken out of the title when a file only has
    "Artist - Song" in its title (or file name) and no artist of its own."""
    title = (title or "").strip()
    artist = (artist or "").strip()
    if not artist and title:
        parts = _DASH.split(title, maxsplit=1)
        if len(parts) == 2 and parts[0].strip() and parts[1].strip():
            artist, title = parts[0].strip(), parts[1].strip()
    return title, artist


def _track_of(message):
    audio = message.audio
    if not audio:
        return None
    title = audio.title
    if not title and audio.file_name:                       # e.g. "Artist_-_Song_Name.mp3"
        title = _EXT.sub("", audio.file_name).replace("_", " ")
    title, artist = split_title(title, audio.performer)
    return (message.id, title or "Unnamed Track", artist)


async def channel_tracks():
    """[(msg_id, title, artist)] for every song in the channel, newest first."""
    full = not _channel["tracks"] or time.time() - _channel["full_at"] > CHANNEL_RESCAN_S
    if full:
        tracks, dates, meta, pins = {}, {}, {}, {}
        async for message in TG_APP.get_chat_history(CHANNEL_ID):
            pin = _pin_of(message)
            if pin:
                pins[pin[0]] = max(pins.get(pin[0], 0), pin[1])
            t = _track_of(message)
            if t:
                tracks[t[0]] = t
                dates[t[0]] = message.date.timestamp() if message.date else 0.0
                meta[t[0]] = _meta_of(message)
        _channel.update(tracks=tracks, dates=dates, meta=meta, pins=pins, full_at=time.time(),
                        max_id=max(tracks, default=0))
        summer = sum(1 for m in meta.values() if SUMMER_TAG in m["tags"])
        print(f"Channel scanned: {len(tracks)} songs ({summer} tagged #{SUMMER_TAG}, "
              f"{len({m['by'] for m in meta.values() if m['by']})} people signed posts)")
        await asyncio.to_thread(save_track_meta, meta)
    else:
        new = {}
        async for message in TG_APP.get_chat_history(CHANNEL_ID, limit=200):
            if message.id <= _channel["max_id"]:
                break                  # newest first: the rest is already known
            pin = _pin_of(message)
            if pin:
                _channel["pins"][pin[0]] = max(_channel["pins"].get(pin[0], 0), pin[1])
            t = _track_of(message)
            if t:
                _channel["tracks"][t[0]] = t
                _channel["dates"][t[0]] = message.date.timestamp() if message.date else time.time()
                new[t[0]] = _channel["meta"][t[0]] = _meta_of(message)
                print(f"New in the channel: {t[1]}")
        _channel["max_id"] = max(_channel["tracks"], default=0)
        if new:
            await asyncio.to_thread(save_track_meta, new)
    return sorted(_channel["tracks"].values(), key=lambda t: -t[0])


def is_summer_song(msg_id):
    return SUMMER_TAG in (_channel["meta"].get(msg_id) or {}).get("tags", ())


async def pinned_songs():
    """Songs pinned in the channel within the last PIN_DAYS, longest-pinned last."""
    if PIN_DAYS <= 0:
        return []
    ids = []
    try:
        async for m in TG_APP.search_messages(CHANNEL_ID, filter=enums.MessagesFilter.PINNED, limit=50):
            ids.append(m.id)
    except Exception as e:
        print(f"Couldn't read the channel's pinned posts: {e}")
        return []
    since = await asyncio.to_thread(remember_pins, ids, _channel["pins"])
    cutoff = time.time() - PIN_DAYS * 86400
    return [_channel["tracks"][i] for i in sorted(since, key=lambda i: -since[i])
            if i in _channel["tracks"] and since[i] >= cutoff]


def forget_track(msg_id):
    """A post that's gone (or lost its audio): stop handing it out until the next full scan."""
    _channel["tracks"].pop(msg_id, None)
    _channel["dates"].pop(msg_id, None)
    _channel["meta"].pop(msg_id, None)


async def build_track_pool():
    """Build one shuffled round from the channel's songs: each tier's chance of being in it
    (rank.CHANCE; a star gets an extra turn, blocked none)."""
    banned, ranks, _ = await asyncio.to_thread(load_track_info)
    playable = [t for t in await channel_tracks() if t[0] not in banned]

    def turns_of(tid):
        r = ranks.get(tid, 0)
        rate = rank.CHANCE.get(r, 0.6) * (1 + rank.EXTRA_TURNS.get(r, 0))
        return int(rate) + (random.random() < rate - int(rate))
    turns = {t[0]: turns_of(t[0]) for t in playable}
    pool = [t for t in playable if turns[t[0]] > 0] or playable   # never an empty round by chance
    random.shuffle(pool)
    for t in list(pool):                       # (a star's extra turn, later in the round)
        for k in range(1, turns.get(t[0], 1)):
            pool.insert(random.randint(len(pool) * k // turns[t[0]], len(pool)), t)
    # In summer, each #SummerBaby song comes round SUMMER_TIMES times a round instead of once,
    # its extra turns spread over the later parts of the round (the 90-minute rule in
    # TrackQueue.next still keeps any song from coming back too soon)
    if is_summer() and SUMMER_TIMES > 1:
        summer = [t for t in pool if is_summer_song(t[0])]
        for k in range(1, SUMMER_TIMES):
            for t in summer:
                lo = len(pool) * k // SUMMER_TIMES
                pool.insert(random.randint(lo, len(pool)), t)
        if summer:
            print(f"Summer: {len(summer)} #{SUMMER_TAG} songs, each {SUMMER_TIMES}x this round")
    return pool


# New uploads get extra airtime for their first two weeks: one slips in every few songs,
# but the same new song never comes back within FRESH_GAP_MIN minutes.
FRESH_DAYS = float(os.getenv("FRESH_DAYS", "14"))
FRESH_EVERY = max(1, int(os.getenv("FRESH_EVERY", "4")))       # normal songs between new ones
FRESH_GAP_MIN = float(os.getenv("FRESH_GAP_MIN", "90"))
FRESH_SCAN_S = 600                                               # look for new uploads every 10 min


async def scan_fresh_tracks():
    """Audio posted in the channel within the last FRESH_DAYS, newest first."""
    if FRESH_DAYS <= 0:
        return []
    cutoff = time.time() - FRESH_DAYS * 86400
    # the cached channel list (only posts newer than the last one seen are fetched)
    return [t for t in await channel_tracks() if _channel["dates"].get(t[0], 0) >= cutoff]


def recent_plays(seconds):
    """(track id -> when it last played, the last one played) from the play log, so the
    90-minute rule carries on across a restart."""
    with db() as conn:
        rows = conn.execute("SELECT telegram_msg_id, MAX(ts) FROM play_log WHERE ts >= ? "
                            "GROUP BY telegram_msg_id ORDER BY 2", (int(time.time() - seconds),)).fetchall()
    return {r[0]: float(r[1]) for r in rows}, (rows[-1][0] if rows else None)


def songs_since_priority(limit=50):
    """How many songs have played since the last pinned/new-upload slot (the play log), so a
    restart carries on the count instead of starting on a priority slot."""
    with db() as conn:
        rows = conn.execute("SELECT reason FROM play_log ORDER BY ts DESC LIMIT ?", (limit,)).fetchall()
    n = 0
    for (reason,) in rows:
        if reason in ("new", "pinned"):
            return n
        n += 1
    return n


class TrackQueue:
    """Hands out tracks one at a time, rebuilding the round when it runs out,
    and slipping a new upload in every FRESH_EVERY songs."""

    def __init__(self):
        self.pool = []
        self.last_id = None
        self.fresh = []
        self.fresh_scanned = 0.0
        self.last_played = {}          # track id -> when it was last handed out
        self.since_fresh = FRESH_EVERY # (until the play log says how many have played since the last priority slot)
        self.pinned = []
        self.round_seen = set()        # songs already played this round (summer songs come round more than once)
        self.recalled = False          # the play log read after a restart (see next)
        self.reasons = {}              # track id -> why it was last picked: pinned, new, summer, rotation

    async def _pick_fresh(self):
        """A song for the priority slot: a pinned one (first), or a new upload."""
        now = time.time()
        if now - self.fresh_scanned > FRESH_SCAN_S:
            try:
                self.fresh = await scan_fresh_tracks()
                if self.fresh:
                    print(f"New uploads in their first {FRESH_DAYS:g} days: {len(self.fresh)}")
            except Exception as e:
                print(f"Couldn't scan for new uploads: {e}")
            try:
                self.pinned = await pinned_songs()
                if self.pinned:
                    print(f"Pinned in the channel (priority for {PIN_DAYS:g} days): {len(self.pinned)}")
            except Exception as e:
                print(f"Couldn't check pinned songs: {e}")
            self.fresh_scanned = now
            # pinned and new posts are stars: pinned for STAR_DAYS from now, a new post until
            # STAR_DAYS after it was posted
            stars = {t[0]: _channel["dates"].get(t[0], now) + rank.STAR_DAYS * 86400 for t in self.fresh}
            stars.update({t[0]: now + rank.STAR_DAYS * 86400 for t in self.pinned})
            try:
                await asyncio.to_thread(mark_stars, stars)
            except Exception as e:
                print(f"Couldn't mark stars: {e}")
        banned, ranks, rates = await asyncio.to_thread(load_track_info)
        # star songs (pinned, new, many likes) share the priority slot
        liked = [t for t in await channel_tracks() if ranks.get(t[0]) == rank.STAR
                 and not any(t[0] == f[0] for f in self.fresh) and not any(t[0] == p[0] for p in self.pinned)]
        if not self.fresh and not self.pinned and not liked:
            return None

        def due(t):
            return t[0] not in banned and t[0] != self.last_id and now - self.last_played.get(t[0], 0) > FRESH_GAP_MIN * 60
        # pinned by the channel: pushed even if listeners skip it (someone chose it)
        pinned = [t for t in self.pinned if due(t)]
        if pinned:
            return min(pinned, key=lambda t: self.last_played.get(t[0], 0))
        ok = [t for t in self.fresh
              if due(t) and rates.get(t[0], 0.0) < rank.DOWN_AT]   # listeners keep disliking it: stop pushing
        ok += [t for t in liked if due(t) and rates.get(t[0], 0.0) < rank.DOWN_AT and random.random() < 0.5]
        if not ok:
            return None
        # the one that's waited longest; the newest upload first among never-played ones
        return min(ok, key=lambda t: self.last_played.get(t[0], 0))

    async def next(self):
        if not self.recalled:
            self.recalled = True
            try:
                # (the whole fresh window, not just the last 90 min: pinned songs and new uploads
                # are taken longest-waited first, and with only 90 min recalled they all tied at
                # "never", so every restart opened with the same one: the first pinned or newest)
                self.last_played, self.last_id = await asyncio.to_thread(
                    recent_plays, max(FRESH_GAP_MIN * 60, FRESH_DAYS * 86400))
                self.since_fresh = await asyncio.to_thread(songs_since_priority)
            except Exception as e:
                print(f"Couldn't read the play log: {e}")
        track = None
        if self.since_fresh >= FRESH_EVERY:
            track = await self._pick_fresh()
        if track:
            self.since_fresh = 0
            self.reasons[track[0]] = "pinned" if any(p[0] == track[0] for p in self.pinned) else "new"
            self.pool = [t for t in self.pool if t[0] != track[0]]   # don't repeat it later this round
            self.round_seen.add(track[0])
            print(("Pinned song priority: " if any(p[0] == track[0] for p in self.pinned) else "New upload priority: ") + track[1])
        else:
            # (a summer song's extra turns: once everything left this round was heard in the
            # last FRESH_GAP_MIN, drop those repeats rather than play one again so soon)
            now = time.time()
            if self.pool and not any(now - self.last_played.get(t[0], 0) > FRESH_GAP_MIN * 60 for t in self.pool):
                self.pool = [t for t in self.pool if t[0] not in self.round_seen]
            while not self.pool:
                self.round_seen = set()
                self.pool = await build_track_pool()
                if not self.pool:
                    print("No playable tracks found (or all are banned). Retrying in 15 s")
                    await asyncio.sleep(15)
                elif len(self.pool) > 1 and self.pool[0][0] == self.last_id:
                    self.pool.append(self.pool.pop(0))   # no back-to-back repeat across rounds
            # skip past anything heard in the last FRESH_GAP_MIN (e.g. a new upload just pushed in)
            now = time.time()
            i = next((k for k, t in enumerate(self.pool)
                      if now - self.last_played.get(t[0], 0) > FRESH_GAP_MIN * 60), 0)
            track = self.pool.pop(i)
            self.round_seen.add(track[0])
            self.since_fresh += 1
            self.reasons[track[0]] = ("summer" if is_summer() and is_summer_song(track[0]) else "rotation")
        self.last_id = track[0]
        self.last_played[track[0]] = time.time()
        return track


_GAIN_CACHE = {}


# Each song's tone, evened out a little: its bass (below ~150 Hz) and treble (above ~6 kHz)
# against its middle, measured in the same pass as its loudness, are nudged half-way toward a
# well-balanced master's, at most MATCH_EQ_MAX dB, with gentle shelves. A dull, muddy upload
# gets some air; a harsh, thin one is calmed; one that's already balanced is left alone.
MATCH_EQ = STATION_SOUND and env_bool("MATCH_EQ", True)   # (only with SOUND=station)
MATCH_EQ_MAX = 3.0
EQ_TARGET = {"low": 3.0, "high": -5.0}     # dB against the 500 Hz-4 kHz band
_EQ_CACHE = {}


def track_eq(path):
    """The shelves for this song (FFmpeg filters, joined), or "" (call after track_gain)."""
    bands = _EQ_CACHE.get(path)
    if not MATCH_EQ or not bands:
        return ""
    low, mid, high = bands
    out = []
    for name, val, f, key in (("bass", low, 120, "low"), ("treble", high, 8000, "high")):
        if val < -70 or mid < -70:
            continue                   # (silent there: nothing to judge by)
        g = max(-MATCH_EQ_MAX, min(MATCH_EQ_MAX, 0.5 * (EQ_TARGET[key] - (val - mid))))
        if abs(g) >= 0.3:
            out.append(f"{name}=g={g:.1f}:f={f}:t=s:w=0.7")
    return ",".join(out)


# The peak limiter: the last thing before the encoders, and the first after a song is turned up
# (see song_filters). Peaks above -1.5 dBFS are brought down smoothly; nothing below is touched.
LIMITER = "alimiter=limit=0.84:attack=5:release=60:level=disabled"


def song_filters(path, gain):
    """The decoder's filters for a song: its loudness, then its tone (-af ... or nothing).

    A song turned up can go past full scale, and the decoder's 16-bit output cut those peaks
    off flat: a crackle on every drum hit of a quiet recording. The encoder's limiter came too
    late for that, so a song that's turned up (or brightened) goes through the limiter right
    here. latency=1: it doesn't delay the song. One turned down or left alone is untouched."""
    eq = track_eq(path)
    parts = ([f"volume={gain:.2f}dB"] if abs(gain) > 0.05 else []) + ([eq] if eq else [])
    if eq or gain > 0.05:
        parts.append(LIMITER + ":latency=1")
    return ["-af", ",".join(parts)] if parts else []


def known_gain(path):
    """track_gain's answer when nothing needs measuring, else None."""
    if not NORMALIZE or LOUDNESS_MODE == "stream":
        return 0.0
    return _GAIN_CACHE.get(path)


async def track_gain(path: str) -> float:
    """dB to turn this file up or down by to reach LOUDNESS_TARGET (EBU R128 integrated
    loudness, measured with one quick FFmpeg pass while the previous song is playing).
    The same pass measures its tone for track_eq."""
    if not NORMALIZE or LOUDNESS_MODE == "stream":
        return 0.0
    if path in _GAIN_CACHE:
        return _GAIN_CACHE[path]
    gain = 0.0
    try:
        # Low priority and one thread: the live encoder must never wait for this. (Run at
        # normal priority it competed with the stream for the CPU and caused drop-outs.)
        # Long studio items are judged on their first 10 minutes, so a show starts on time.
        bands = ("[b]lowpass=f=150,lowpass=f=150,astats=measure_overall=RMS_level:measure_perchannel=none[o1];"
                 "[c]highpass=f=500,lowpass=f=4000,astats=measure_overall=RMS_level:measure_perchannel=none[o2];"
                 "[d]highpass=f=6000,highpass=f=6000,astats=measure_overall=RMS_level:measure_perchannel=none[o3]")
        proc = await asyncio.create_subprocess_exec(
            "nice", "-n", "15", "ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-threads", "1",
            "-t", "600", "-i", path, "-vn",
            "-filter_complex", "[0:a]aformat=channel_layouts=stereo,asplit=2[a][m];[a]ebur128=framelog=quiet[o0];"
            # (loudness in stereo, as the decoder sends it on (-ac 2): a mono mix-down read wide
            # songs up to 3 dB quieter than they sound, so they came out too loud)
            "[m]aformat=channel_layouts=mono,asplit=3[b][c][d];" + bands,
            *[x for k in range(4) for x in ("-map", f"[o{k}]", "-f", "null", "-")],
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        _out, err = await asyncio.wait_for(proc.communicate(), 90)
        text = err.decode("utf-8", "replace")
        found = re.findall(r"I:\s*(-?[0-9.]+)\s*LUFS", text)
        if found:
            measured = float(found[-1])
            if measured > -70:
                gain = max(-12.0, min(12.0, float(LOUDNESS_TARGET) - measured))
        # (the three bands, in the order the filters were made: low, middle, high)
        rms = sorted((int(n), float(v)) for n, v in re.findall(r"Parsed_astats_(\d+) @ [^\]]*\] RMS level dB: (-?[0-9.]+|-inf)", text.replace("-inf", "-999")))
        if len(rms) == 3:
            _EQ_CACHE[path] = tuple(v for _n, v in rms)
            if len(_EQ_CACHE) > 200:
                _EQ_CACHE.clear()
    except asyncio.CancelledError:
        raise
    except Exception as e:
        print(f"Loudness: couldn't measure {os.path.basename(path)} ({e}); playing it as is")
    if len(_GAIN_CACHE) > 200:
        _GAIN_CACHE.clear()
    _GAIN_CACHE[path] = gain
    return gain


from better_copy import BetterCopy            # noqa: E402
import covers                                  # noqa: E402


async def cover_thumbnail(audio):
    """Telegram's small picture of a song, or None."""
    thumbs = getattr(audio, "thumbs", None)
    if not thumbs:
        return None
    best = max(thumbs, key=lambda t: t.width or 0)
    got = await TG_APP.download_media(best.file_id, in_memory=True)
    return bytes(got.getbuffer()) if got else None


BETTER = BetterCopy(TG_APP, BETTER_COPY_CHAT, DOWNLOAD_DIR, lambda m: _track_of(m), DB_FILE)


async def library_loop():
    """Finds the better copies of the whole channel in the background (better_copy.py)."""
    while not _channel["tracks"]:
        await asyncio.sleep(30)        # (the station is starting)
    await asyncio.sleep(60)

    async def posts(ids):
        return await TG_APP.get_messages(CHANNEL_ID, ids)
    await BETTER.library(lambda: sorted(_channel["tracks"].values(), key=lambda t: -t[0]), posts,
                         lambda: not COMING or not COMING[0].done())


HURRY_BEFORE = 30              # seconds before a song ends: the next one had better be ready now
REQUEST_WAIT = 0               # seconds the music waits for a song that isn't, with another one ready: never
_lengths = {}                  # path -> its length in seconds, as Telegram says


async def _hurry_near_end(path):
    """While a song plays: shortly before its end, if the next one is still being readied (a
    request made late), no more looking for a better copy of it."""
    length = _lengths.pop(path, 0)
    if length:
        await asyncio.sleep(max(0, length - HURRY_BEFORE))
        if COMING and not COMING[0].done():
            BETTER.hurry()


async def fetch_next(queue: TrackQueue):
    """Pick the next track and download it. Runs in the background while music plays."""
    msg_id, title, artist = await queue.next()
    message = await TG_APP.get_messages(CHANNEL_ID, msg_id)
    if not message or not message.audio:
        forget_track(msg_id)
        raise RuntimeError(f"Message {msg_id} has no audio any more")
    want = getattr(message.audio, "file_size", 0) or 0
    known = await BETTER.known(msg_id, title, message.audio)   # (its better copy, found before: straight away)
    for _attempt in range(3):
        if known:
            path, got = known, os.path.getsize(known)
            break
        # (its own name, by message: two uploads called the same, say "01.mp3", shared one path,
        # so the second played at the first's loudness, or overwrote it while it waited in line)
        name = os.path.basename(getattr(message.audio, "file_name", None) or "") or "song"
        path = await TG_APP.download_media(message.audio.file_id, file_name=str(DOWNLOAD_DIR / f"{msg_id}-{name}"))
        # a download cut short plays as a song that suddenly stops: check it's all there
        got = os.path.getsize(path) if path and os.path.exists(path) else 0
        if not want or got >= want:
            break
        print(f"Download of {msg_id} came in short ({got} of {want} bytes); trying again")
        try:
            os.remove(path)
        except OSError:
            pass
    else:
        raise RuntimeError(f"Track {msg_id} wouldn't download completely")
    await covers.get(msg_id, [path], lambda: cover_thumbnail(message.audio))
    better = path if known else await BETTER.of(msg_id, title, artist, message.audio, path)
    if better != path:                 # (the same song in better quality: that file plays)
        try:
            os.remove(path)
        except OSError:
            pass
        path = better
        await covers.get(msg_id, [path])
    await track_gain(path)             # its loudness, measured before it plays
    VIBE.start(str(msg_id), path)      # the waveform's data (one heavy job at a time, not both at once)
    _lengths[path] = getattr(message.audio, "duration", 0) or 0
    while len(_lengths) > 20:
        _lengths.pop(next(iter(_lengths)))
    return msg_id, title, artist, path


_fetching = {"failed": 0}             # fetches that failed in a row


async def fetch_after(prev, queue: TrackQueue):
    """fetch_next, once the song before it in line is ready: one download at a time, and
    the songs picked in the order they'll play. One broken song is passed over at once;
    after several in a row it waits a moment each time, so a Telegram outage isn't
    hammered (nor the log flooded)."""
    if prev is not None:
        await asyncio.wait({prev})
    if _fetching["failed"] > 1:
        await asyncio.sleep(3)
    try:
        got = await fetch_next(queue)
    except Exception:
        _fetching["failed"] += 1
        raise
    _fetching["failed"] = 0
    return got


def top_up(queue: TrackQueue):
    """Keep PREFETCH songs coming."""
    while len(COMING) < PREFETCH:
        COMING.append(asyncio.create_task(fetch_after(COMING[-1] if COMING else None, queue)))


# =====================================================================
# PLAY LOOP
# =====================================================================
async def stop_decoder(dec, ended=False):
    """Stop an FFmpeg decoder and reap it, without ever hanging.

    ended: it gave all its audio, so it's exiting by itself and gets a moment to. (Killed right
    then, its exit code was lost or became the kill's: a song played to its end counted as
    failed, and a show set to repeat stopped after its first time.)

    On Python 3.12, Process.wait() only returns once the stdout pipe has closed.
    We read the decoder at real-time speed, so asyncio has paused that pipe with
    audio still in it; after a skip or a cut-in it would never close and wait()
    hung forever, silencing the station. So: kill, read off what's left, then wait
    with a time limit."""
    if ended and dec.returncode is None:
        try:
            await asyncio.wait_for(dec.wait(), 2)
        except TimeoutError:
            pass
    if dec.returncode is None:
        try:
            dec.kill()
        except ProcessLookupError:
            pass

    async def drain():
        while await dec.stdout.read(1 << 16):
            pass

    try:
        await asyncio.wait_for(drain(), 3)
    except (TimeoutError, Exception):
        pass
    try:
        await asyncio.wait_for(dec.wait(), 3)
    except TimeoutError:
        print(f"Decoder {dec.pid} didn't exit in time; moving on")


# A song that ends on its own blends into the next: the last BLEND_CUT seconds of the one
# ending and the first BLEND_CUT of the next are cut off (fade-outs, intros, silence), and the
# two overlap for BLEND_FADE seconds, one fading out as the other fades in. A skip, a studio
# item or a host going live cut in as before (a short fade); songs shorter than BLEND_MIN
# play whole.
BLEND = env_bool("BLEND", True)
BLEND_CUT, BLEND_FADE, BLEND_MIN = 5.0, 5.0, 30.0
_blend = {"tail": None}            # the ending song's fade-out part, waiting for the next song


def _gained(chunk, g):
    return chunk if g >= 0.999 else (bytes(len(chunk)) if g <= 0.001 else audioop.mul(chunk, 2, g))


async def flush_blend(bc):
    """The next thing on air isn't a song (a show, a host, a wait): the ending song's
    waiting part just fades out."""
    tail, _blend["tail"] = _blend["tail"], None
    if not tail:
        return
    n = len(tail)
    for i in range(0, n, CHUNK):
        await bc.write(_gained(tail[i:i + CHUNK], 1 - i / n))


async def play_file(bc: Broadcaster, path: str, interruptible=True, blend=False):
    """Decode one file into the broadcaster.

    Returns 'finished', 'skipped' (listener vote), 'interrupted' (a scheduled
    studio item is due) or 'failed'. Studio items play with interruptible=False.
    blend: a song in rotation, which fades in over the last song's waiting part (if any) and,
    ending on its own, leaves its own for the next one (see BLEND).
    """
    global current_decoder, skip_requested

    # (songs were measured while downloading, so they start at once; a studio item is
    # measured now, with the stream kept going on silence meanwhile)
    gain = known_gain(path)
    if gain is None:
        measuring = asyncio.ensure_future(track_gain(path))
        await bc.pump_until(measuring)
        gain = measuring.result()
    level = song_filters(path, gain)
    blend = blend and BLEND
    mix = _blend["tail"] if blend else None
    _blend["tail"] = None
    dec = await asyncio.create_subprocess_exec(
        "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
        *(["-ss", f"{BLEND_CUT:g}"] if mix else []),    # (blending in: its first seconds are cut)
        "-i", path, "-vn",                      # -vn: ignore embedded cover art
        *level,
        "-f", "s16le", "-ar", str(SAMPLE_RATE), "-ac", str(CHANNELS), "pipe:1",
        stdout=asyncio.subprocess.PIPE,
    )
    current_decoder = dec
    rest = b""
    outcome = "finished"
    ended = False                      # (the decoder gave all its audio)
    # decoded but not sent yet: with blend, the last BLEND_CUT + BLEND_FADE seconds are kept in
    # hand, so where the song ends is known before it's reached
    look = int((BLEND_CUT + BLEND_FADE) * BYTES_PER_SEC) // FRAME * FRAME if blend else 0
    buf = bytearray()
    decoded = 0
    mixed, mix_n = 0, len(mix) if mix else 0

    def mixed_in(out):
        nonlocal mixed
        if not mix or mixed >= mix_n:
            return out
        # fading in over the old song's fading out, equal power (a straight line dips ~3 dB
        # half-way: the two songs don't add up like one)
        q = mixed / mix_n * math.pi / 2
        old = mix[mixed:mixed + len(out)]
        mixed += len(out)
        if len(old) < len(out):
            old += bytes(len(out) - len(old))
        return audioop.add(_gained(out, math.sin(q)), _gained(old, math.cos(q)), 2)

    try:
        while True:
            cut_in = interruptible and (STUDIO.has_due() or LIVE.on_air() is not None)
            if skip_requested or cut_in:
                if skip_requested and not cut_in and SYNC and "at" in skip_ctx:
                    # (everyone jumps here, to this song fading out and what comes after it)
                    station_cut(skip_ctx.pop("at"), bc.pos())
                # a little more, faded out, then stop this track (what's in hand first)
                want = int(SKIP_FADE_SECONDS * BYTES_PER_SEC) // FRAME * FRAME
                tail = bytes(buf[:want]) + rest
                while len(tail) < want:
                    more = await dec.stdout.read(want - len(tail))
                    if not more:
                        break
                    tail += more
                tail = tail[:len(tail) // FRAME * FRAME]
                if tail:
                    await bc.write(fade(mixed_in(tail), 1.0, 0.0))
                outcome = "interrupted" if cut_in else "skipped"
                break

            try:
                data = await asyncio.wait_for(dec.stdout.read(CHUNK), DECODER_STALL)
            except TimeoutError:
                print(f"Decoder gave no audio for {DECODER_STALL} s on {path}; moving on")
                outcome = "failed"
                break
            if not data:
                ended = True
                # the end: blend (a long enough song, played on its own to here), else send the rest
                if blend and decoded >= BLEND_MIN * BYTES_PER_SEC and len(buf) >= look:
                    keep = len(buf) - look
                    for i in range(0, keep, CHUNK):
                        await bc.write(mixed_in(bytes(buf[i:min(i + CHUNK, keep)])))
                    _blend["tail"] = bytes(buf[keep:keep + int(BLEND_FADE * BYTES_PER_SEC) // FRAME * FRAME])
                else:
                    for i in range(0, len(buf), CHUNK):
                        await bc.write(mixed_in(bytes(buf[i:i + CHUNK])))
                buf.clear()
                break
            data = rest + data
            cut = len(data) // FRAME * FRAME      # never split a sample frame
            rest = data[cut:]
            buf += data[:cut]
            decoded += cut
            while len(buf) - look >= CHUNK:
                out = bytes(buf[:CHUNK])
                del buf[:CHUNK]
                await bc.write(mixed_in(out))
    finally:
        await stop_decoder(dec, ended)
        current_decoder = None
        skip_requested = False

    if outcome == "finished" and dec.returncode != 0:
        print(f"Decoder exited with code {dec.returncode} on {path}")
        outcome = "failed"
    return outcome


COMING = []                    # the songs being readied to go on next, in order (fetch_after tasks)


def _ready(task):
    """A fetch's (id, title, artist, path) once it has worked, else None."""
    if task.done() and not task.cancelled() and task.exception() is None:
        return task.result()
    return None


def next_up():
    """The song going on next, once it's downloaded ({id, title, artist}), else None (the
    wandering flamingo tells listeners)."""
    got = _ready(COMING[0]) if COMING else None
    return {"id": got[0], "title": got[1], "artist": got[2]} if got else None


# What's heard and what's being written (SYNC): the station writes up to SYNC_LEAD ahead, so the
# item it's writing may be the one after the one everybody hears. current_track_* (the title,
# votes, likes) always follow what's heard: each item waits in _timeline, with where
# it starts in the stream, until that moment is heard (heard_tick).
_timeline = []                 # items written but not heard yet, in stream order
_writing = {"id": None}        # the item being written now
_skipped = set()               # heard items a vote skipped (not counted as heard to the end)
_np = {"v": 0, "ev": None}     # now-playing's version: a reply waiting on it (?v=) goes when it changes


def np_bump():
    """Something players show changed: wake the now-playing replies waiting for it."""
    _np["v"] += 1
    ev, _np["ev"] = _np["ev"], None
    if ev is not None:
        ev.set()


def _item_due(it):
    bc = broadcaster
    if bc is not None and it.get("gen") == bc.gen:
        d = bc.due_of(it["s"])
        if d is not None:
            return d
    return it["due0"]


def set_now_playing(track_id, title, artist, show, wave_key=None, lead=0.0, path=None):
    """lead: audio of the previous item still queued ahead of real time (Broadcaster.ahead()),
    so started_at is when this item's first sound is actually due, not when it was chosen.
    Players use it to switch the title, the waveform and the skip's tuning sound exactly
    when the new song reaches them. (SYNC: it becomes what's on air when it's heard.)"""
    it = {"id": track_id, "title": title, "artist": artist, "show": show, "wave": wave_key,
          "path": path, "due0": time.time() + max(0.0, lead)}
    _writing["id"] = track_id
    bc = broadcaster
    if not SYNC or bc is None:
        _apply_item(it, it["due0"])
        return
    it["s"], it["gen"] = bc.pos(), bc.gen
    _timeline.append(it)
    heard_tick()


def station_cut(at, to=None):
    """A cut (Broadcaster.cut), and whatever was written in the part it jumps over goes unheard."""
    bc = broadcaster
    k = bc.cut(at, to) if bc is not None else None
    if k:
        for it in _timeline:
            if it.get("gen") == bc.gen and k["from"] <= it["s"] < k["to"]:
                it["cut"] = True
        print(f"Cut: everyone jumps {k['shift']:.1f} s ahead in {at - time.time():.1f} s")
        np_bump()
    return k


def heard_tick():
    """Puts on air the items whose first moment is being heard now (SYNC)."""
    now = time.time()
    while _timeline:
        it = _timeline[0]
        due = _item_due(it)
        if due > now:
            break
        _timeline.pop(0)
        if not it.get("cut"):
            _apply_item(it, due)


async def heard_loop():
    while True:
        try:
            heard_tick()
        except Exception:
            print("heard_tick failed:\n" + traceback.format_exc())
        await asyncio.sleep(0.1)


def heard_next():
    """The next item already written, heard after the one on air (SYNC), or None."""
    return next((it for it in _timeline if not it.get("cut")), None)


def _apply_item(it, due):
    global current_track_id, current_track_title, current_track_artist
    global current_track_started, current_is_show, current_wave_key, current_heard_path
    track_id, title, artist, show, wave_key = it["id"], it["title"], it["artist"], it["show"], it["wave"]
    prev = current_track_id
    # (SYNC: a song heard to its end counts as heard here, not when it was written: a vote may
    # still skip it after that)
    if SYNC and prev is not None and prev != track_id and not current_is_show:
        if prev in _skipped:
            _skipped.discard(prev)
        elif isinstance(prev, int):
            asyncio.ensure_future(_record_finished(prev))
    # the one ending goes on the "recently played" list (songs and shows, not the gaps)
    if current_track_id is not None and current_track_id != track_id and current_track_title \
            and current_track_title != "Unknown Track":
        recent_aired.insert(0, {"title": current_track_title, "artist": current_track_artist,
                                "started": current_track_started, "show": current_is_show})
        del recent_aired[5:]
    song_likes.clear()
    likes_made.clear()
    current_wave_key = wave_key
    current_track_id = track_id
    current_track_title = title
    current_track_artist = artist
    current_track_started = due
    current_heard_path = it["path"]
    current_is_show = show
    skip_votes.clear()
    np_bump()


async def play_show(bc: Broadcaster, airing):
    """Play one scheduled studio item, `repeat` times in a row. Nothing interrupts it."""
    path = airing["path"]
    if not os.path.exists(path):
        print(f"Studio: file for '{airing['name']}' is missing, skipping it")
        return
    late = time.time() - airing["at"]
    print(f"On air (studio): {airing['name']} x{airing['repeat']}"
          + (f", {late:.0f} s late" if late > 5 else ""))
    wave_key = f"show-{airing['schedule_id']}"
    VIBE.start(wave_key, path)          # ready a few seconds in; the player waits for it
    for i in range(airing["repeat"]):
        set_now_playing(f"show-{airing['schedule_id']}-{int(airing['at'])}-{i}",
                        airing["name"], "Raadio Studio", show=True, wave_key=wave_key, lead=bc.ahead())
        try:
            outcome = await play_file(bc, path, interruptible=False)
        except asyncio.CancelledError:
            raise
        except Exception as e:
            print(f"Studio: streaming error on '{airing['name']}': {e}")
            break
        if outcome == "failed":
            print(f"Studio: FFmpeg couldn't decode '{airing['name']}' ({path})")
            break
    set_now_playing(None, "Unknown Track", "", show=False)


async def play_live(bc: Broadcaster):
    """A show live from the studio: the hosts' microphones, mixed, instead of music.

    Each host's audio waits in its own small buffer (live.py), and this loop takes the next
    20 ms of each in time with the broadcaster's clock: a host whose line stalls is silent for
    a moment, and nobody else waits for them.

    The host running the show can also play songs: then the song goes out instead of the
    microphones (faded in, and out when they stop or skip it), unless they press Talk, and
    the hosts are heard over it with the song turned down. Each song is measured for loudness
    while it waits."""
    s = LIVE.on_air()
    if not s:
        return
    show_id = f"live-{s['id']}"
    label = LIVE.host_label()
    set_now_playing(show_id, s["title"], label, show=True, lead=bc.ahead())
    m = s["music"]
    song = None                        # {item, dec, rest, t}
    duck = 1.0
    fade_in = 0.3
    check_at = 0.0

    async def end_song(fade_out):
        nonlocal song
        if fade_out:
            want = int(SKIP_FADE_SECONDS * BYTES_PER_SEC) // FRAME * FRAME
            tail = song["rest"]
            while len(tail) < want:
                more = await song["dec"].stdout.read(want - len(tail))
                if not more:
                    break
                tail += more
            tail = tail[:len(tail) // FRAME * FRAME]
            if tail:
                tail = fade(tail, duck if m["talk"] else 1.0, 0.0)
                LIVE.tape(tail, music=tail, voices=False)
                await bc.write(tail)
        await stop_decoder(song["dec"])
        LIVE.song_done(song["item"])
        song = None
        if LIVE.on_air() is s:
            set_now_playing(show_id, s["title"], LIVE.host_label(), show=True, lead=bc.ahead())

    try:
        while LIVE.on_air() is s:
            if time.time() >= check_at:    # (about once a second)
                check_at = time.time() + 1
                await LIVE.reap()
                if LIVE.should_end():
                    await LIVE.stop("no sound from any host's browser for a while" if time.time() - s["last"] > 5
                                    else "it reached the time limit")
                    break
                if song is None and LIVE.host_label() != label:
                    label = LIVE.host_label()
                    set_now_playing(show_id, s["title"], label, show=True, lead=bc.ahead())
            for q in m["queue"]:       # each waiting song is measured for loudness meanwhile
                if "gain" not in q:
                    q["gain"] = asyncio.ensure_future(track_gain(q["path"]))
            if song is None:
                item = LIVE.next_song()
                if item:
                    g = item.get("gain")
                    gain = g.result() if g is not None and g.done() and not g.exception() else 0.0
                    level = song_filters(item["path"], gain)
                    dec = await asyncio.create_subprocess_exec(
                        "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-i", item["path"], "-vn",
                        *level, "-f", "s16le", "-ar", str(SAMPLE_RATE), "-ac", str(CHANNELS), "pipe:1",
                        stdout=asyncio.subprocess.PIPE)
                    song = {"item": item, "dec": dec, "rest": b"", "t": 0.0}
                    await LIVE.song_starting()
                    print(f"Live: '{s['title']}' plays '{item['name']}'")
                    set_now_playing(f"{show_id}-{item['qid']}", item["name"], LIVE.host_label(), show=True, lead=bc.ahead())

            if song is not None:
                if m["cmd"]:                       # Stop or Skip: a short fade, then the next thing
                    m["cmd"] = None
                    await end_song(True)
                    continue
                try:
                    data = await asyncio.wait_for(song["dec"].stdout.read(CHUNK), DECODER_STALL)
                except TimeoutError:
                    data = b""
                if not data:                       # the song ended
                    await end_song(False)
                    continue
                data = song["rest"] + data
                cut = len(data) // FRAME * FRAME
                song["rest"] = data[cut:]
                chunk = data[:cut]
                if not chunk:
                    continue
                secs = cut / BYTES_PER_SEC
                if song["t"] < fade_in:
                    chunk = fade(chunk, song["t"] / fade_in, min(1.0, (song["t"] + secs) / fade_in))
                song["t"] += secs
                # the microphones: the hosts always hear each other, the listeners only with Talk on
                voices = LIVE.take_voices(cut)
                LIVE.send_returns(voices, cut, music=chunk)
                target = 0.3 if m["talk"] else 1.0
                duck += max(-0.06, min(0.06, target - duck))      # (turned down and up over ~0.25 s)
                music = fade(chunk, duck, duck) if duck < 0.999 else chunk
                out = add_pcm(list(voices.values()) + [music], cut) if m["talk"] else music
                LIVE.tape(out, music=music, voices=m["talk"])
                await bc.write(out)
                continue

            voices = LIVE.take_voices(CHUNK)
            LIVE.send_returns(voices, CHUNK)
            out = add_pcm(voices.values(), CHUNK)
            LIVE.tape(out)
            await bc.write(out)
    finally:
        if song is not None:
            await stop_decoder(song["dec"])
            LIVE.song_done(song["item"])
        for q in m["queue"]:
            g = q.get("gain")
            if g is not None and not g.done():
                g.cancel()
    set_now_playing(None, "Unknown Track", "", show=False)


async def live_radio_loop():
    global broadcaster

    broadcaster = bc = Broadcaster()
    queue = TrackQueue()
    st = {"last_cleanup": 0.0}

    async with TG_APP:
        await bc.start()
        asyncio.ensure_future(heard_loop())
        top_up(queue)
        while True:
            try:
                await radio_step(bc, queue, st)
            except asyncio.CancelledError:
                raise
            except Exception:
                # Never let one bad step kill the station: log it, keep the stream alive, go on
                print("Radio loop error (continuing):\n" + traceback.format_exc())
                await bc.pump_until(asyncio.create_task(asyncio.sleep(2)))


async def _record_finished(msg_id):
    try:
        await asyncio.to_thread(record_result, msg_id, False)
    except Exception as e:
        print(f"Couldn't count track {msg_id} as heard: {e}")


async def radio_step(bc: Broadcaster, queue: TrackQueue, st):
    """One pass of the play loop: a due studio item, or the next song."""
    global current_track_path
    if time.time() - st["last_cleanup"] > CLEANUP_EVERY:
        st["last_cleanup"] = time.time()
        try:
            STUDIO.cleanup()
            await asyncio.to_thread(LIVE.recordings.sweep)
        except Exception as e:
            print(f"Studio cleanup failed: {e}")

    # 0. A host live from the studio comes before everything (a scheduled item that falls
    #    due meanwhile plays when they're done)
    if LIVE.on_air():
        if SYNC and bc.lead > LIVE_LEAD:
            # (the hosts and their chat must hear the show as it goes out: everyone jumps to it)
            bc.lead = LIVE_LEAD
            station_cut(time.time() + 1.0)
        await flush_blend(bc)
        try:
            await play_live(bc)
        finally:
            if SYNC:
                bc.lead = SYNC_LEAD    # (and runs ahead again after it)
        return

    # 1. Scheduled studio items always go first
    if STUDIO.has_due():
        await flush_blend(bc)
        airings = STUDIO.take_due()
        if not airings:
            # Shouldn't happen; never spin without yielding (that would freeze the stream)
            STUDIO.invalidate()
            await bc.write(SILENCE)
            return
        for airing in airings:
            await play_show(bc, airing)
        try:
            STUDIO.cleanup()        # deletes items (and files) after their last airing
        except Exception as e:
            print(f"Studio cleanup failed: {e}")
        return

    # 2. Music: the first song in line (waiting for it if it isn't ready, unless a show
    #    falls due meanwhile)
    top_up(queue)
    pending = COMING[0]
    if not pending.done():
        await flush_blend(bc)          # (no next song to blend into yet: the last one fades out)
    if not pending.done():
        BETTER.hurry()                 # (it's needed now: the channel's own file)
    give_up = time.monotonic() + REQUEST_WAIT
    try:
        await bc.pump_until(pending, stop=lambda: STUDIO.has_due() or LIVE.on_air() is not None
                            or (time.monotonic() > give_up and any(map(_ready, COMING))))
    finally:
        BETTER.calm()
    if not pending.done():
        if STUDIO.has_due() or LIVE.on_air() is not None:
            return
        pending = next((t for t in COMING if _ready(t)), None)   # (rather than silence: the one that is ready)
        if pending is None:
            return
    COMING.remove(pending)
    top_up(queue)                      # the next one starts coming while this one plays
    try:
        msg_id, title, artist, path = pending.result()
    except asyncio.CancelledError:
        raise
    except Exception as e:
        print(f"Could not prepare the next track: {e}")
        return                         # (on to the next in line, ready or coming)

    # (banned by a curator while it waited in line: it doesn't play)
    banned, _, _ = await asyncio.to_thread(load_track_info)
    if msg_id in banned:
        print(f"Passing over banned track {msg_id}")
        try:
            os.remove(path)
        except OSError:
            pass
        return

    set_now_playing(msg_id, title, artist, show=False, wave_key=str(msg_id), lead=bc.ahead(), path=path)
    current_track_path = path
    print(f"Streaming: {artist + ' - ' if artist else ''}{title}")
    await asyncio.to_thread(log_track_start, msg_id, title, queue.reasons.get(msg_id, "rotation"))

    try:
        near_end = asyncio.create_task(_hurry_near_end(path))
        try:
            outcome = await play_file(bc, path, blend=True)
        finally:
            near_end.cancel()
        fut = skip_turn["fut"]
        if fut is not None and not fut.done():
            skip_turn["at"] = time.time() + bc.ahead() if outcome == "skipped" else 0.0
            fut.set_result(skip_turn["at"] or None)
        if outcome == "skipped":
            who, skip_who[:] = list(skip_who), []
            await asyncio.to_thread(record_result, msg_id, True, 1.0, who)
        elif outcome == "finished":
            # (counted on the side, so the next song starts without waiting on the database)
            # (SYNC: when it's been heard to its end, see _apply_item: a vote may skip it yet)
            if not SYNC:
                asyncio.create_task(_record_finished(msg_id))
        elif outcome == "interrupted":
            if SYNC:
                _skipped.add(msg_id)   # (cut short, so not counted as heard)
            print(f"Faded out track {msg_id} for " + ("a host going live" if LIVE.on_air() else "a scheduled studio item"))
        else:
            if SYNC:
                _skipped.add(msg_id)
            print(f"Decoder failed on track {msg_id}; not counted")
    finally:
        keep_recent(msg_id, path, title, artist)


async def start_servers():
    import uvicorn
    # Bound to 127.0.0.1 so only Nginx can reach the API
    config = uvicorn.Config(app, host=API_HOST, port=API_PORT)
    server = uvicorn.Server(config)
    await server.serve()


if __name__ == "__main__":
    asyncio.run(start_servers())
