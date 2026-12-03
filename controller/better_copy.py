"""A better copy of the song about to play, from a second Telegram chat (BETTER_COPY_CHAT).

The channel decides what plays. Once a song is picked and downloaded, the same song is looked
for in that chat, and its file is played instead when it's the same recording in better
quality. The song stays the channel's in every other way: its id, name, likes and tier.

A copy has to pass all of these:
  1. the same name, give or take a letter or a guest singer (a remix, live or slowed version isn't)
  2. the same length, within 3 s (measured on the files as well)
  3. clearly more data: a fifth more bitrate (counting what each format does with it)
  4. the same recording: the loudness of both files rises and falls together
  5. real detail the channel's file lost: more at the very top of the treble, and no less of
     it lower down (a small file saved again as 320k is bigger but has nothing more up there). For old, dull recordings: no silent holes
     a small MP3 leaves in faint treble (see holes)

Whatever goes wrong, or takes too long, the channel's own file plays. Files are only kept as
long as the channel's are: they're deleted after they play. Where a better copy was found (the chat's
and the message's numbers, nothing else) is kept in a small table, so next time it's fetched
straight away.
"""
import array
import asyncio
import hashlib
import math
import os
import re
import sqlite3
import time
import unicodedata
from difflib import SequenceMatcher

from pyrogram import enums, utils

# (Pyrogram 2.0.106 refuses the ids Telegram gives newer groups)
utils.MIN_CHANNEL_ID = min(utils.MIN_CHANNEL_ID, -1007852516352)

TAKES_AT_MOST = 150                   # seconds for all of it (search, download, comparing): a small server needs
                                      # time, and it's cut short when the song is needed (hurry)
KNOWN_AT_MOST = 60                    # seconds to fetch one found before
CHECK_AGAIN = 365 * 86400             # every song is looked for again each year, copy found or not
LIBRARY_PAUSE = 8                     # seconds between songs of the whole-channel search (gentle on Telegram
LIBRARY_AT_MOST = 600                 # and the server), and for one song of it at most
LIBRARY_EVERY = 300                   # seconds between looks for newly posted songs
BIGGEST = 60_000_000                  # bytes
LENGTH_WITHIN = 3                     # seconds
BETTER_BY = 1.2
RULES = 2                              # the matching rules: raised when they change, so songs with no copy are searched again
BANDS = (8000, 12000, 16000, 18000, 19300, 20300)   # Hz: from 16000 up, how far each MP3 rate (and lossless) reaches
TOP = 2                                # the first of those
MORE_DB = 3.0                          # that much more above one of them is real
NOTHING = -85.0                        # dB below the whole: as good as silence
RETRY_CHAT = 3600                     # seconds before a chat that couldn't be opened is tried again

_LETTERS = str.maketrans({"ي": "ی", "ى": "ی", "ك": "ک", "ة": "ه",
                          "‌": " ", "ـ": None})
_NOISE = re.compile(r"@\w+|https?://\S+|\b(?:www|t)\.\S+"
                    r"|\bofficial (?:music )?(?:audio|video|lyrics? video)\b|\b(?:lyrics?|audio) video\b"
                    r"|\b\d{2,4} ?kbps\b|\.(?:mp3|m4a|aac|ogg|opus|flac|wav)\b")
_JOINING = {"feat", "ft", "featuring", "and", "x", "with"}


def words(text):
    """A name's words, whichever way it's written: case, accents, fancy letters, punctuation
    and site tags don't count, every other word does ("remix", "live", "slowed")."""
    t = unicodedata.normalize("NFKD", unicodedata.normalize("NFKC", text or "").translate(_LETTERS).lower())
    t = "".join(c for c in t if unicodedata.category(c)[0] != "M")
    t = re.sub(r"['’`]", "", _NOISE.sub(" ", t))
    return [w for w in re.sub(r"[\W_]+", " ", t).split() if w not in _JOINING]


# (words that make it another version: they have to be the same on both sides)
_VERSION = {"remix", "mix", "live", "slowed", "reverb", "sped", "speed", "nightcore", "instrumental", "acoustic", "cover",
            "karaoke", "demo", "edit", "extended", "version", "mashup", "rework", "bootleg", "unplugged", "acapella", "8d",
            "orchestral", "remaster", "remastered", "dub", "guitar", "piano", "intro", "outro", "skit"}


def _close(a, b, by=0.85):
    return SequenceMatcher(None, a, b).ratio() >= by


def same_name(a, b):
    """Whether two (title, artist) may be one song: the same title give or take a letter, the
    same kind of version, and a singer in common (spelt a little differently, or others added;
    a missing one is let through). The sound decides for good (same_recording)."""
    ta, aa, tb, ab = (words(x) for x in (*a, *b))
    singers = set(aa) | set(ab)
    ca, cb = ([w for w in t if w not in singers] or t for t in (ta, tb))
    if not ca or not cb:
        return False
    for kind in (lambda w: w in _VERSION, str.isdigit):
        if {w for w in ca if kind(w)} != {w for w in cb if kind(w)}:
            return False
    x, y = " ".join(ca), " ".join(cb)
    if set(ca) != set(cb) and not (min(len(x), len(y)) >= 6 and _close(x, y, 0.88)):
        return False
    if not aa or not ab:
        return True
    return any(p == q or (min(len(p), len(q)) >= 4 and _close(p, q, 0.8)) for p in aa + ta for q in ab)\
        or any(p == q for p in aa for q in tb)


def rate(audio, seconds=None):
    """A Telegram audio's quality as MP3 kbit/s: newer formats do more with the same data."""
    seconds = getattr(audio, "duration", 0) or seconds or 0
    if not seconds:
        return 0.0
    kbps = (getattr(audio, "file_size", 0) or 0) * 8 / seconds / 1000
    kind = f"{getattr(audio, 'mime_type', '') or ''} {getattr(audio, 'file_name', '') or ''}".lower()
    if "flac" in kind or "wav" in kind:
        return kbps * 1.0
    if "opus" in kind or "ogg" in kind:
        return kbps * 1.5
    if "m4a" in kind or "mp4" in kind or "aac" in kind:
        return kbps * 1.25
    return min(kbps, 320.0)            # (more than an MP3 can hold is its cover picture)


async def _run(args):
    proc = await asyncio.create_subprocess_exec(*args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    try:
        return await proc.communicate()
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()


def _steps(pcm, rate_hz=4000, per_s=20):
    """The loudness, 20 times a second."""
    s = array.array("h")
    s.frombytes(pcm[:len(pcm) // 2 * 2])
    n = rate_hz // per_s
    return [math.sqrt(sum(x * x for x in s[i:i + n]) / n) for i in range(0, len(s) - n + 1, n)]


async def listen(path):
    """(loudness steps, dB below the whole above each of BANDS) of a file. One low-priority pass."""
    n = len(BANDS)
    stat = "astats=measure_overall=RMS_level:measure_perchannel=none"
    # (firequalizer: a steep cut, so what's just under a band doesn't count as in it)
    graph = (f"[0:a]aformat=channel_layouts=mono:sample_rates=44100,asplit={n + 2}[a][w]" + "".join(f"[b{k}]" for k in range(n))
             + f";[a]aresample=4000[e];[w]{stat}[o0]"
             + "".join(f";[b{k}]firequalizer=gain='if(gte(f,{hz}),0,-INF)',{stat}[o{k + 1}]" for k, hz in enumerate(BANDS)))
    out, err = await _run((
        "nice", "-n", "15", "ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-threads", "1", "-t", "600", "-i", path,
        "-vn", "-filter_complex", graph, "-map", "[e]", "-f", "s16le", "pipe:1",
        *[x for k in range(n + 1) for x in ("-map", f"[o{k}]", "-f", "null", "-")]))
    found = sorted((int(k), -120.0 if v == "-inf" else float(v)) for k, v in
                   re.findall(r"Parsed_astats_(\d+) @ [^\]]*\] RMS level dB: (-?[0-9.]+|-inf)", err.decode("utf-8", "replace")))
    if len(found) != n + 1 or not out:
        raise RuntimeError(f"couldn't read {os.path.basename(path)}")
    return await asyncio.to_thread(_steps, out), tuple(max(NOTHING, v - found[0][1]) for _k, v in found[1:])


def more_detail(ours, theirs):
    """Whether a file holds real treble ours doesn't, and lacks none that ours has."""
    return (none_less(ours, theirs)
            and any(t >= o + MORE_DB for o, t in zip(ours[TOP:], theirs[TOP:], strict=True)))


# Old and dull recordings have no treble at the top to show a real copy by. But a small MP3
# drops the faintest treble moment by moment, leaving silent holes; saved again, the holes are
# still there, and a real copy has them filled. So: how quiet each band gets in its quietest
# tenth and quarter. (Fainter than HOLE_FLOOR doesn't count: rounding to 16 bits is ~ -110.)
HOLE_BANDS = ((4000, 6000), (6000, 9000), (9000, 12000), (12000, 15000))
HOLE_FLOOR = -96.0


async def holes(path):
    """(the whole's level, the quiet moments' levels of each HOLE_BANDS), in dB."""
    out = []
    for lo, hi in ((0, 22050), *HOLE_BANDS):       # (75 s of it is enough, and quick on a small server)
        text, _err = await _run((
            "nice", "-n", "15", "ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-t", "75", "-i", path, "-vn", "-af",
            "aformat=channel_layouts=mono:sample_rates=44100:sample_fmts=fltp,"
            f"firequalizer=gain='if(between(f,{lo},{hi}),0,-INF)',asetnsamples=576,"
            "astats=metadata=1:reset=1,ametadata=mode=print:key=lavfi.astats.Overall.RMS_level:file=-", "-f", "null", "-"))
        v = sorted(HOLE_FLOOR if x in (b"-inf", b"nan") else max(HOLE_FLOOR, float(x))
                   for x in re.findall(rb"RMS_level=(\S+)", text))
        if len(v) < 100:
            raise RuntimeError(f"couldn't read {os.path.basename(path)}")
        out.append(v)
    whole = out[0][len(out[0]) // 2]
    return whole, [x for v in out[1:] for x in (v[len(v) // 10], v[len(v) // 4])]


def fewer_holes(ours, theirs):
    """Whether a file fills holes ours has, and has none that ours hasn't."""
    if abs(ours[0] - theirs[0]) > 12.0:
        return False
    # compared as if equally loud: each level below its own whole, and nothing fainter than the
    # floor is in the quieter of the two
    floor = HOLE_FLOOR - min(ours[0], theirs[0])
    d = [max(floor, t - theirs[0]) - max(floor, o - ours[0]) for o, t in zip(ours[1], theirs[1], strict=True)]
    # (a small MP3 keeps the lowest band: that one changing means another sound, squashed or
    # brightened, not more detail)
    return max(abs(d[0]), abs(d[1])) <= 1.5 and min(d) >= -1.5 and max(d) >= MORE_DB + 1


def none_less(ours, theirs):
    return all(t >= o - 1.0 for o, t in zip(ours, theirs, strict=True))


def _alike(a, b):
    n = len(a)
    ma, mb = sum(a) / n, sum(b) / n
    xy = sum((x - ma) * (y - mb) for x, y in zip(a, b, strict=True))
    xx, yy = sum((x - ma) ** 2 for x in a), sum((y - mb) ** 2 for y in b)
    return xy / math.sqrt(xx * yy) if xx > 0 and yy > 0 else 0.0


def same_recording(a, b, per_s=20, shift_s=3):
    """Whether two files' loudness moves together from beginning to end (one may start up to
    3 s later). Each third has to match, so neither another take nor another speed passes."""
    if min(len(a), len(b)) < 20 * per_s:
        return False
    best, at = -1.0, 0
    for shift in range(-shift_s * per_s, shift_s * per_s + 1):
        x, y = (a[shift:], b) if shift >= 0 else (a, b[-shift:])
        n = min(len(x), len(y))
        c = _alike(x[:n], y[:n])
        if c > best:
            best, at = c, shift
    x, y = (a[at:], b) if at >= 0 else (a, b[-at:])
    n = min(len(x), len(y))
    for k in range(3):
        p, q = x[n * k // 3:n * (k + 1) // 3], y[n * k // 3:n * (k + 1) // 3]
        if _alike(p, q) < 0.9:
            return False
        # (the changes from step to step as well: a slow swell alone makes different songs look alike)
        if _alike([v - u for u, v in zip(p, p[1:])], [v - u for u, v in zip(q, q[1:])]) < 0.7:
            return False
    return True


class BetterCopy:
    """chat: an invite link, @name or id of a chat the station's Telegram account is in."""

    def __init__(self, app, chat, folder, track_of, db=None):
        self.db = db
        self.app, self.chat, self.folder, self.track_of = app, chat.strip(), folder, track_of
        self.id, self.again_at = None, 0.0
        self.waiting = False           # the station is waiting for the next song: no time for this
        self.tasks = set()

    def hurry(self):
        """The station needs the next song now: the channel's file will do."""
        self.waiting = True
        for t in self.tasks:
            t.cancel()

    def calm(self):
        self.waiting = False

    async def of(self, msg_id, title, artist, audio, path):
        """The file to play: a better copy's if there is one, else `path`."""
        if not self.chat or self.waiting:
            return path
        if await asyncio.to_thread(self._none_lately, msg_id, getattr(audio, "file_size", 0) or 0):
            return path                # (looked for already)
        task = asyncio.create_task(self._look(msg_id, title, artist, audio, path))
        self.tasks.add(task)
        try:
            await asyncio.wait({task}, timeout=TAKES_AT_MOST)
            if not task.done():
                print(f"Better copy: no time for {title}")
                task.cancel()
                await asyncio.wait({task})
            if task.cancelled():
                return path
            if task.exception() is not None:
                print(f"Better copy: {title}: {type(task.exception()).__name__}: {task.exception()}")
                return path
            return task.result() or path
        finally:
            task.cancel()
            self.tasks.discard(task)

    # ---- where better copies were found: (song, its file's size) -> (chat, message, its size) ----
    def _sql(self, sql, *args):
        if not self.db:
            return None
        try:
            with sqlite3.connect(self.db, timeout=10) as c:
                c.execute("CREATE TABLE IF NOT EXISTS better_copies (msg_id INTEGER, size INTEGER, chat INTEGER, "
                          "copy_id INTEGER, copy_size INTEGER, found_at REAL, PRIMARY KEY (msg_id, size))")
                c.execute("CREATE TABLE IF NOT EXISTS better_checked (msg_id INTEGER, size INTEGER, chat TEXT, at REAL, "
                          "PRIMARY KEY (msg_id, size))")
                return c.execute(sql, args).fetchone()
        except sqlite3.Error as e:
            print(f"Better copy: {e}")
            return None

    def _chat_key(self):
        return hashlib.sha256(f"{RULES} {self.chat}".encode()).hexdigest()[:12]      # (another chat: everything is looked for again)

    def _none_lately(self, msg_id, size):
        return bool(self._sql("SELECT 1 FROM better_checked WHERE msg_id = ? AND size = ? AND chat = ? AND at > ?",
                              msg_id, size, self._chat_key(), time.time() - CHECK_AGAIN))

    def settled(self, msg_id, size):
        """Whether this song has been looked for already: a copy is known, or there's none (within a year)."""
        return bool(self._sql(
            "SELECT 1 FROM better_copies WHERE msg_id = ? AND size = ? AND found_at > ?", msg_id, size, time.time() - CHECK_AGAIN)) or self._none_lately(msg_id, size)

    async def library(self, tracks, messages, busy=lambda: False):
        """Looks for every song of the channel (newest first), then for each newly posted one.
        tracks(): [(msg_id, title, artist)]; messages(ids): their posts. Only while nothing else
        needs Telegram or the CPU: the music comes first."""
        if not self.chat or not self.db:
            return
        tried, better, looked = {}, 0, 0
        while True:
            try:
                todo = [t for t in tracks() if time.time() - tried.get(t[0], 0) > 86400]
                for i in range(0, len(todo), 100):
                    part = todo[i:i + 100]
                    posts = {m.id: m for m in await messages([t[0] for t in part]) if getattr(m, "audio", None)}
                    for msg_id, title, artist in part:
                        m = posts.get(msg_id)
                        tried[msg_id] = time.time()
                        if m is None or await asyncio.to_thread(self.settled, msg_id, m.audio.file_size or 0):
                            continue
                        while self.waiting or self.tasks or busy():
                            await asyncio.sleep(2)
                        better += await self._shelve(msg_id, title, artist, m.audio)
                        looked += 1
                        if looked % 50 == 0:
                            print(f"Better copy library: {looked} songs looked for, {better} better copies found")
                        await asyncio.sleep(LIBRARY_PAUSE)
                if looked and todo:
                    print(f"Better copy library: up to date ({looked} looked for, {better} found since the start)")
            except Exception as e:
                print(f"Better copy library: {type(e).__name__}; going on in a while")
                await asyncio.sleep(max(60, getattr(e, "value", 0) if isinstance(getattr(e, "value", 0), int) else 0))
            await asyncio.sleep(LIBRARY_EVERY)

    async def _shelve(self, msg_id, title, artist, audio):
        """One song for the library: whether a better copy was found (its place is kept, no file)."""
        mine = os.path.join(str(self.folder), f"lib-{msg_id}.audio")
        got = None

        async def own():
            return await self.app.download_media(audio.file_id, file_name=mine)
        try:
            async with asyncio.timeout(LIBRARY_AT_MOST):
                got = await self._look(msg_id, title, artist, audio, own, "lib-")
        except Exception as e:
            print(f"Better copy library: {title}: {type(e).__name__}")
            wait = getattr(e, "value", 0)          # (Telegram asking for a pause)
            if isinstance(wait, int) and wait:
                await asyncio.sleep(wait)
        finally:
            self._drop(mine)
            self._drop(got)
        return bool(got)

    async def known(self, msg_id, title, audio):
        """The better copy found before, downloaded, or None (then: the channel's file, and of)."""
        size = getattr(audio, "file_size", 0) or 0
        if not self.chat or not self.db or not size:
            return None
        row = await asyncio.to_thread(self._sql, "SELECT chat, copy_id, copy_size FROM better_copies WHERE msg_id = ? AND size = ?", msg_id, size)
        if not row:
            return None
        want = None
        try:
            async with asyncio.timeout(KNOWN_AT_MOST):
                if await self._open() != row[0]:
                    return None                    # (another chat now, or not reachable)
                m = await self.app.get_messages(row[0], row[1])
                a = getattr(m, "audio", None)
                if not a or (a.file_size or 0) != row[2]:
                    await asyncio.to_thread(self._sql, "DELETE FROM better_copies WHERE msg_id = ? AND size = ?", msg_id, size)
                    print(f"Better copy: {title}: the one found before has gone")
                    return None
                want = self._path(msg_id, m)
                got = await self.app.download_media(a.file_id, file_name=want)
                if got and os.path.getsize(got) >= row[2]:
                    print(f"Better copy: {title}: the one found before, {rate(a):.0f} kbit/s")
                    want = None
                    return got
        except Exception as e:
            print(f"Better copy: {title}: the one found before: {type(e).__name__}")
        finally:
            self._drop(want)
        return None

    def _path(self, msg_id, m, prefix=""):
        ext = os.path.splitext(os.path.basename(m.audio.file_name or ""))[1] or ".audio"
        return os.path.join(str(self.folder), f"{prefix}{msg_id}-better-{m.id}{ext}")

    @staticmethod
    def _drop(path):
        for f in (path, path + ".temp") if path else ():
            try:
                os.remove(f)
            except OSError:
                pass

    async def _open(self):
        if self.id is None and time.time() >= self.again_at:
            self.again_at = time.time() + RETRY_CHAT
            ref = self.chat
            chat = await self.app.get_chat(int(ref) if re.fullmatch(r"-?\d+", ref) else ref)
            self.id = getattr(chat, "id", None)      # (a link to a chat it isn't in gives a preview, with no id)
            # (never the link itself: whoever reads the log could join with it)
            print("Better copy: chat opened" if self.id is not None
                  else "Better copy: the station's Telegram account isn't in that chat; join it from the account")
        return self.id

    @staticmethod
    def _why_not(song, length, have, theirs, audio):
        """Why a copy isn't worth downloading (None: it is)."""
        if not same_name(song, (theirs[1], theirs[2])):
            return "another name"
        if not length or (audio.duration and abs(audio.duration - length) > LENGTH_WITHIN):   # (none given: measured later)
            return f"another length ({audio.duration or 0} s, not {length} s)"
        if not 0 < (audio.file_size or 0) <= BIGGEST:
            return "too big"
        if rate(audio, length) < have * BETTER_BY:
            return f"not better ({have:.0f} and {rate(audio, length):.0f} kbit/s)"
        return None

    @staticmethod
    def _reason(seen):
        """Of all the copies looked at, the one that came closest."""
        for start in ("not better", "too big", "another length"):
            for why in seen.values():
                if why.startswith(start):
                    return why
        return f"not in the chat ({len(seen)} others found by its name)" if seen else "not in the chat"

    async def _look(self, msg_id, title, artist, audio, path, prefix=""):
        """path: the channel's file, or a function that fetches it (only if there's one to compare)."""
        chat = await self._open()
        if chat is None:
            return None
        have, length = rate(audio), getattr(audio, "duration", 0) or 0
        found, seen = {}, {}
        tw, aw = words(title), words(artist)
        for q in dict.fromkeys((" ".join(aw[:4] + tw), " ".join(tw))):
            if not q:
                continue
            async for m in self.app.search_messages(chat, query=q, filter=enums.MessagesFilter.AUDIO, limit=100):
                t = self.track_of(m)
                if not t or not m.audio:
                    continue
                seen[m.id] = why = self._why_not((title, artist), length, have, t, m.audio)
                if why is None:
                    found[m.id] = m
            if found:
                break
        if not found:
            print(f"Better copy: {title}: kept the channel's: {self._reason(seen)}")
        # (the best three: the first may turn out to be another recording, or blown up)
        ours, whole = None, True
        for m in sorted(found.values(), key=lambda m: -rate(m.audio, length))[:3]:
            want, kept = self._path(msg_id, m, prefix), False
            try:
                got = await self.app.download_media(m.audio.file_id, file_name=want)
                if not got or os.path.getsize(got) < (m.audio.file_size or 0):
                    print(f"Better copy: {title}: didn't download whole")
                    whole = False
                    continue
                if callable(path):
                    path = await path()
                    if not path or os.path.getsize(path) < (audio.file_size or 0):
                        return None
                ours = ours or await listen(path)
                try:
                    theirs = await listen(got)
                except RuntimeError as e:
                    print(f"Better copy: {title}: {e}")
                    continue
                if abs(len(theirs[0]) - len(ours[0])) > (LENGTH_WITHIN + 1) * 20:
                    print(f"Better copy: {title}: same name, really another length")
                    continue
                if not await asyncio.to_thread(same_recording, ours[0], theirs[0]):
                    print(f"Better copy: {title}: same name, another recording")
                    continue
                if not more_detail(ours[1], theirs[1]) and not (
                        none_less(ours[1], theirs[1]) and fewer_holes(await holes(path), await holes(got))):
                    print(f"Better copy: {title}: bigger, but no more detail in it")
                    continue
                kept = True
                await asyncio.to_thread(self._sql, "INSERT OR REPLACE INTO better_copies VALUES (?, ?, ?, ?, ?, ?)",
                                        msg_id, getattr(audio, "file_size", 0) or 0, chat, m.id, m.audio.file_size, time.time())
                print(f"Better copy: {title}: {have:.0f} -> {rate(m.audio, length):.0f} kbit/s")
                return got
            finally:
                if not kept:
                    self._drop(want)
        if whole:
            await asyncio.to_thread(self._sql, "INSERT OR REPLACE INTO better_checked VALUES (?, ?, ?, ?)",
                                    msg_id, getattr(audio, "file_size", 0) or 0, self._chat_key(), time.time())
        return None
