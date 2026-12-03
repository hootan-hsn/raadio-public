"""Better copies (better_copy.py): only the same recording, in really better quality, and
never at the cost of the music waiting."""
import asyncio
import shutil
import subprocess
import sys
import time
from pathlib import Path
from types import SimpleNamespace as NS

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest                                               # noqa: E402

import better_copy as bc                                    # noqa: E402

needs_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs FFmpeg")


@pytest.mark.parametrize("a,b", [
    (("One Of The Girls", "The Weeknd"), ("𝑶𝒏𝒆 𝑶𝒇 𝑻𝒉𝒆 𝑮𝒊𝒓𝒍𝒔", "the weeknd")),
    (("Song (feat. Bob)", "Ann"), ("Song", "Ann ft. Bob")),
    (("Song", "Ann & Bob"), ("Song (Official Audio) @chan", "Ann, Bob")),
    (("كيميا", "ابي"), ("کیمیا", "ابی")),
    (("Beyoncé's Halo", "Beyoncé"), ("Beyonces Halo", "Beyonce")),
    (("Black Swan", "Thom York"), ("Black Swan", "Thom Yorke")),
    (("Mariella", "Khruangbin"), ("Mariella", "Khruangbin, Leon Bridges")),
    (("Mariella", "Khruangbin"), ("Mariella (with Leon Bridges)", "Khruangbin & Leon Bridges")),
    (("Coocooli Koo", "X"), ("Coocooly Koo", "X")),
    (("Song", "Ann"), ("Song", "")),
])
def test_one_song_written_two_ways(a, b):
    assert bc.same_name(a, b) and bc.same_name(b, a)


@pytest.mark.parametrize("b", [
    ("Song (Remix)", "Ann"), ("Song (Live)", "Ann"), ("Song slowed + reverb", "Ann"),
    ("Song", "Bob"), ("Song 2", "Ann"), ("", "Ann"), ("Tong", "Ann"), ("Song (Acoustic)", "Ann"), ("Another Song", "Ann"), ("Song Instrumental", "Ann"),
])
def test_another_version_or_singer_isnt_it(b):
    assert not bc.same_name(("Song", "Ann"), b)


def audio(kbps, seconds=40, ext="mp3", **k):
    return NS(duration=seconds, file_size=int(kbps * 125 * seconds), mime_type="", file_name=f"a.{ext}", file_id="f", **k)


def test_rates():
    assert bc.rate(audio(900, ext="flac")) > bc.rate(audio(320)) > bc.rate(audio(128))
    assert bc.rate(audio(500)) == 320 and bc.rate(audio(128, 0)) == 0


def ff(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *[str(a) for a in args]], check=True)


@pytest.fixture(scope="module")
def songs(tmp_path_factory):
    """Noise whose loudness jumps about (two 'songs'), and copies of the first."""
    d = tmp_path_factory.mktemp("songs")

    def make(name, seed):
        import random
        r, parts = random.Random(seed), []
        for _ in range(80):
            parts.append(r.choice([0.02, 0.1, 0.3, 0.6, 0.9]))
        vol = "+".join(f"between(t,{i * .5},{i * .5 + .4999})*{v}" for i, v in enumerate(parts))
        ff("-f", "lavfi", "-i", f"anoisesrc=c=pink:a=0.8:d=40:r=44100:seed={seed}", "-af", f"volume='{vol}':eval=frame",
           "-ac", "2", d / name)
    make("one.wav", 1)
    make("two.wav", 2)
    ff("-i", d / "one.wav", "-b:a", "96k", d / "low.mp3")
    ff("-i", d / "one.wav", "-b:a", "320k", d / "high.mp3")
    ff("-i", d / "one.wav", "-af", "adelay=1500:all=1,volume=0.6", d / "later.flac")
    ff("-i", d / "one.wav", "-af", "asetrate=43000,aresample=44100", "-t", "40", d / "slowed.wav")
    ff("-i", d / "one.wav", "-af", "lowpass=f=9000,lowpass=f=9000,lowpass=f=9000", "-b:a", "320k", d / "blown.mp3")
    ff("-i", d / "low.mp3", "-b:a", "320k", d / "again.mp3")
    ff("-i", d / "low.mp3", d / "again.flac")
    ff("-i", d / "one.wav", "-b:a", "192k", d / "mid.mp3")
    return d


@needs_ffmpeg
def test_same_recording_or_not(songs):
    async def go():
        return {f.name: await bc.listen(str(f)) for f in songs.iterdir()}
    L = asyncio.run(go())
    for same in ("high.mp3", "later.flac", "blown.mp3"):
        assert bc.same_recording(L["low.mp3"][0], L[same][0]), same
    for other in ("two.wav", "slowed.wav"):
        assert not bc.same_recording(L["low.mp3"][0], L[other][0]), other


class App:
    """Telegram, with these files in the chat."""

    def __init__(self, songs, files, member=True, slow=0.0):
        self.songs, self.files, self.member, self.slow, self.queries = songs, files, member, slow, []

    async def get_chat(self, ref):
        return NS(id=-100) if self.member else NS(title="preview")

    async def search_messages(self, chat, query="", filter=None, limit=0):
        self.queries.append(query)
        for i, (_f, a) in enumerate(self.files):
            yield NS(id=i, audio=NS(**{**vars(a), "file_id": i}))

    async def download_media(self, file_id, file_name):
        await asyncio.sleep(self.slow)
        shutil.copy(self.songs / self.files[file_id][0], file_name)
        return file_name


def run(app, songs, tmp_path, have=None, before=None, name=("Song", "Ann")):
    mine = tmp_path / "7-song.mp3"
    shutil.copy(songs / "low.mp3", mine)
    b = bc.BetterCopy(app, "https://t.me/+secret", tmp_path, lambda m: (m.id, "Song", "Ann"))

    async def go():
        if before:
            before(b)
        return await b.of(7, *name, have or audio(96), str(mine))
    got = asyncio.run(go())
    assert mine.exists()
    if got == str(mine):               # (nothing left behind)
        assert [p.name for p in tmp_path.iterdir()] == ["7-song.mp3"]
        return None
    return Path(got)


def entry(songs, f, kbps=320, ext="mp3", **k):
    a = audio(kbps, ext=ext, **k)
    a.file_size = (songs / f).stat().st_size if not k else a.file_size
    return f, a


@needs_ffmpeg
@pytest.mark.parametrize("f,ok", [("high.mp3", True), ("two.wav", False), ("slowed.wav", False), ("blown.mp3", False), ("again.mp3", False), ("again.flac", False), ("mid.mp3", True), ("later.flac", True)])
def test_only_a_better_copy_of_the_same_recording_plays(songs, tmp_path, f, ok):
    got = run(App(songs, [entry(songs, f, ext=f.rsplit(".")[-1])]), songs, tmp_path)
    assert (got is not None) == ok


@needs_ffmpeg
def test_the_second_best_when_the_best_is_another_recording(songs, tmp_path):
    got = run(App(songs, [entry(songs, "high.mp3"), entry(songs, "two.wav", ext="wav")]), songs, tmp_path)
    assert got and got.name.startswith("7-better-0")


def test_not_better_or_not_the_same_length_isnt_downloaded(tmp_path):
    (tmp_path / "s").mkdir()
    (tmp_path / "d").mkdir()
    (tmp_path / "s" / "low.mp3").write_bytes(b"x")
    for a in (audio(100), audio(320, 50)):
        app = App(tmp_path / "s", [("missing.mp3", a)])
        assert run(app, tmp_path / "s", tmp_path / "d", have=audio(96)) is None


def test_not_in_the_chat_is_tried_again_later_not_every_song(tmp_path, capsys):
    (tmp_path / "s").mkdir()
    (tmp_path / "d").mkdir()
    (tmp_path / "s" / "low.mp3").write_bytes(b"x")
    assert run(App(tmp_path / "s", [], member=False), tmp_path / "s", tmp_path / "d") is None
    out = capsys.readouterr().out
    assert "isn't in that chat" in out and "secret" not in out


def test_errors_and_slow_chats_leave_the_channels_file(tmp_path, monkeypatch):
    monkeypatch.setattr(bc, "TAKES_AT_MOST", 0.3)
    (tmp_path / "s").mkdir()
    (tmp_path / "d").mkdir()
    (tmp_path / "s" / "low.mp3").write_bytes(b"x")
    s, d = tmp_path / "s", tmp_path / "d"
    t0 = time.time()
    assert run(App(s, [("low.mp3", audio(320))], slow=30), s, d) is None
    assert run(App(s, [("missing.mp3", audio(320))]), s, d) is None
    # the station needs the song now, before it starts and halfway
    assert run(App(s, [("low.mp3", audio(320))], slow=30), s, d, before=lambda b: b.hurry()) is None
    monkeypatch.setattr(bc, "TAKES_AT_MOST", 30)
    assert run(App(s, [("low.mp3", audio(320))], slow=30), s, d,
               before=lambda b: asyncio.get_running_loop().call_later(0.2, b.hurry)) is None
    assert time.time() - t0 < 12


@needs_ffmpeg
def test_each_step_up_in_quality_shows_and_saving_again_never_does(songs, tmp_path):
    steps = []
    for k in ("96", "128", "192", "320"):
        ff("-i", songs / "one.wav", "-b:a", k + "k", tmp_path / f"{k}.mp3")
        ff("-i", tmp_path / f"{k}.mp3", "-b:a", "320k", tmp_path / f"{k}again.mp3")
        ff("-i", tmp_path / f"{k}.mp3", tmp_path / f"{k}again.flac")

    async def go():
        for k in ("96", "128", "192", "320"):
            steps.append(await bc.listen(str(tmp_path / f"{k}.mp3")))
        steps.append(await bc.listen(str(songs / "one.wav")))
        for i, k in enumerate(("96", "128", "192", "320")):
            for again in ("mp3", "flac"):
                x = await bc.listen(str(tmp_path / f"{k}again.{again}"))
                assert not bc.more_detail(steps[i][1], x[1]), (k, again, steps[i][1], x[1])
    asyncio.run(go())
    for a, b in zip(steps, steps[1:]):
        assert bc.more_detail(a[1], b[1]), (a[1], b[1])


def test_the_log_says_why_a_song_kept_the_channels_file(tmp_path, capsys):
    (tmp_path / "s").mkdir()
    (tmp_path / "d").mkdir()
    (tmp_path / "s" / "low.mp3").write_bytes(b"x")

    def said(files, name=("Song", "Ann")):
        assert run(App(tmp_path / "s", [("no.mp3", a) for a in files]), tmp_path / "s", tmp_path / "d", have=audio(96), name=name) is None
        return capsys.readouterr().out
    assert "kept the channel's: not in the chat\n" in said([])
    assert "not in the chat (1 others" in said([audio(320)], name=("Other", "Bob"))
    assert "another length (50 s, not 40 s)" in said([audio(320, 50)])
    assert "not better (96 and 100 kbit/s)" in said([audio(320, 50), audio(100)])


@needs_ffmpeg
def test_a_copy_with_no_length_saved_is_measured(songs, tmp_path):
    f, a = entry(songs, "high.mp3")
    a.duration = 0
    assert run(App(songs, [(f, a)]), songs, tmp_path)
    ff("-i", songs / "one.wav", "-t", "30", "-b:a", "320k", songs / "short.mp3")
    d = tmp_path / "b"
    d.mkdir()
    f, a = entry(songs, "short.mp3")
    a.duration = 0
    assert run(App(songs, [(f, a)]), songs, d) is None


@needs_ffmpeg
@pytest.mark.parametrize("hiss", ["0.004", "0.01"])
def test_old_recordings_real_copies_play_and_saved_again_ones_dont(songs, tmp_path, hiss):
    """A dull recording with tape hiss: nothing at the top of the treble in any copy."""
    async def both(f):
        return (await bc.listen(str(tmp_path / f)))[1], await bc.holes(str(tmp_path / f))

    def take(a, b):
        return bc.more_detail(a[0], b[0]) or (bc.none_less(a[0], b[0]) and bc.fewer_holes(a[1], b[1]))
    ff("-i", songs / "one.wav", "-f", "lavfi", "-i", f"anoisesrc=c=pink:a={hiss}:r=44100:d=40:seed=3", "-filter_complex",
       "[0:a]lowpass=f=4500,lowpass=f=5000[m];[1:a]lowpass=f=12000[h];[m][h]amix=inputs=2:normalize=0", "-ac", "2", tmp_path / "old.wav")
    for k in ("96", "128", "320"):
        ff("-i", tmp_path / "old.wav", "-b:a", k + "k", tmp_path / f"{k}.mp3")
        ff("-i", tmp_path / f"{k}.mp3", "-b:a", "320k", tmp_path / f"{k}again.mp3")
        ff("-i", tmp_path / f"{k}.mp3", tmp_path / f"{k}again.flac")
    ff("-i", tmp_path / "old.wav", tmp_path / "real.flac")

    async def go():
        return {f.name: await both(f.name) for f in tmp_path.iterdir()}
    L = asyncio.run(go())
    got = {(a, b): take(L[a + ".mp3"], L[b]) for a in ("96", "128", "320") for b in L if not b.startswith(a + ".")}
    print(got)
    for k in ("96", "128", "320"):
        for again in ("mp3", "flac"):
            assert not got[k, f"{k}again.{again}"], (k, again, L[k + ".mp3"], L[f"{k}again.{again}"])
    assert got["96", "320.mp3"] and got["96", "real.flac"], (L["96.mp3"], L["320.mp3"])
    assert not got["128", "96again.mp3"] and not got["320", "128again.flac"]


@needs_ffmpeg
def test_old_recordings_at_another_loudness(songs, tmp_path):
    async def both(f):
        return (await bc.listen(str(tmp_path / f)))[1], await bc.holes(str(tmp_path / f))

    def take(a, b):
        return bc.more_detail(a[0], b[0]) or (bc.none_less(a[0], b[0]) and bc.fewer_holes(a[1], b[1]))
    ff("-i", songs / "one.wav", "-f", "lavfi", "-i", "anoisesrc=c=pink:a=0.01:r=44100:d=40:seed=3", "-filter_complex",
       "[0:a]lowpass=f=4500,lowpass=f=5000[m];[1:a]lowpass=f=12000[h];[m][h]amix=inputs=2:normalize=0,volume=0.7", "-ac", "2",
       tmp_path / "old.wav")
    ff("-i", tmp_path / "old.wav", "-b:a", "96k", tmp_path / "96.mp3")
    for name, f in (("louder", "volume=4dB"), ("quieter", "volume=-6dB"), ("squashed", "acompressor=threshold=0.05:ratio=8:makeup=4")):
        ff("-i", tmp_path / "old.wav", "-af", f, "-b:a", "320k", tmp_path / f"{name}.mp3")
        ff("-i", tmp_path / "96.mp3", "-af", f, "-b:a", "320k", tmp_path / f"{name}again.mp3")

    async def go():
        return {f.name: await both(f.name) for f in tmp_path.iterdir()}
    L = asyncio.run(go())
    got = {b: take(L["96.mp3"], L[b]) for b in L if b.endswith(".mp3") and b != "96.mp3"}
    print(got)
    assert got["louder.mp3"] and got["quieter.mp3"]
    for k in ("louder", "quieter", "squashed"):
        assert not got[f"{k}again.mp3"], (k, L["96.mp3"], L[f"{k}again.mp3"])


@needs_ffmpeg
def test_a_better_copy_found_once_is_fetched_straight_away_next_time(songs, tmp_path, capsys):
    import sqlite3
    app = App(songs, [entry(songs, "high.mp3")])
    d = tmp_path / "d"
    d.mkdir()
    db = str(tmp_path / "x.db")
    mine = d / "7-song.mp3"
    shutil.copy(songs / "low.mp3", mine)

    async def get_messages(chat, i):
        return NS(id=i, audio=NS(**{**vars(app.files[i][1]), "file_id": i})) if i < len(app.files) else NS(audio=None)
    app.get_messages = get_messages

    def new():
        return bc.BetterCopy(app, "https://t.me/+secret", d, lambda m: (m.id, "Song", "Ann"), db)
    assert asyncio.run(new().known(7, "Song", audio(96))) is None
    assert asyncio.run(new().of(7, "Song", "Ann", audio(96), str(mine))).endswith("7-better-0.mp3")
    n = len(app.queries)
    (d / "7-better-0.mp3").unlink()
    got = asyncio.run(new().known(7, "Song", audio(96)))          # (a restart later: no search)
    assert got.endswith("7-better-0.mp3") and len(app.queries) == n
    assert asyncio.run(new().known(7, "Song", audio(97))) is None       # (another file in the channel now)
    assert asyncio.run(new().known(8, "Song", audio(96))) is None
    with sqlite3.connect(db) as c:                                # (numbers only)
        assert all(isinstance(v, (int, float)) for v in c.execute("SELECT * FROM better_copies").fetchone())
    Path(got).unlink()
    good = app.download_media

    async def broken(file_id, file_name):
        Path(file_name).write_bytes(b"half")
        raise OSError("line down")
    app.download_media = broken
    assert asyncio.run(new().known(7, "Song", audio(96))) is None and [p.name for p in d.iterdir()] == ["7-song.mp3"]
    app.download_media = good
    app.files.clear()                                             # (deleted from the chat: forgotten)
    assert asyncio.run(new().known(7, "Song", audio(96))) is None
    with sqlite3.connect(db) as c:
        assert c.execute("SELECT count(*) FROM better_copies").fetchone()[0] == 0
    assert "secret" not in capsys.readouterr().out


@needs_ffmpeg
def test_the_library_looks_for_every_song_once_and_for_new_ones(songs, tmp_path, monkeypatch):
    import sqlite3
    monkeypatch.setattr(bc, "LIBRARY_PAUSE", 0)
    monkeypatch.setattr(bc, "LIBRARY_EVERY", 0.1)
    d, db = tmp_path / "d", str(tmp_path / "x.db")
    d.mkdir()
    a96 = NS(**{**vars(audio(96)), "file_id": "own"})
    a96.file_size = (songs / "low.mp3").stat().st_size
    app = App(songs, [entry(songs, "high.mp3")])
    get, fetched = app.download_media, []

    async def download(file_id, file_name):
        fetched.append(file_id)
        if file_id == "own":
            shutil.copy(songs / "low.mp3", file_name)
            return file_name
        return await get(file_id, file_name)
    app.download_media = download
    channel = [(1, "Song", "Ann"), (2, "Not There", "Bob")]

    async def posts(ids):
        return [NS(id=i, audio=a96) for i in ids]

    def new():
        return bc.BetterCopy(app, "https://t.me/+secret", d, lambda m: (m.id, "Song", "Ann"), db)

    async def go():
        b = new()
        t = asyncio.create_task(b.library(lambda: list(channel), posts))

        async def until(i):
            for _ in range(600):
                if b.settled(i, a96.file_size):
                    return True
                await asyncio.sleep(0.05)
        assert await until(1) and await until(2)
        assert fetched.count("own") == 1              # (only fetched when there's something to compare)
        channel.append((3, "Song", "Ann"))            # (newly posted)
        assert await until(3)
        n = len(app.queries)
        await asyncio.sleep(0.4)
        assert len(app.queries) == n                  # (nothing twice)
        t.cancel()
        # a year later: everything again, the copies found too; until then they go on playing
        with sqlite3.connect(db) as c:
            c.execute("UPDATE better_copies SET found_at = found_at - 366 * 86400")
            c.execute("UPDATE better_checked SET at = at - 366 * 86400")
        assert not b.settled(1, a96.file_size) and not b.settled(2, a96.file_size)
        assert b._sql("SELECT 1 FROM better_copies WHERE msg_id = 1")
        t = asyncio.create_task(new().library(lambda: list(channel), posts))
        assert await until(1) and await until(2) and await until(3)
        t.cancel()
        n = len(app.queries)
        with sqlite3.connect(db) as c:                # (364 days on: not yet)
            c.execute("UPDATE better_copies SET found_at = found_at - 364 * 86400")
            c.execute("UPDATE better_checked SET at = at - 364 * 86400")
        assert b.settled(1, a96.file_size) and b.settled(2, a96.file_size)
        # a song with none isn't searched for again when it plays
        assert await new().of(2, "Not There", "Bob", a96, "mine") == "mine" and len(app.queries) == n
        # the music first: nothing while it's busy
        b = new()
        channel.append((4, "Song", "Ann"))
        t = asyncio.create_task(b.library(lambda: list(channel), posts, lambda: True))
        await asyncio.sleep(0.4)
        assert not b.settled(4, a96.file_size)
        t.cancel()
    asyncio.run(go())
    with sqlite3.connect(db) as c:
        assert [r[0] for r in c.execute("SELECT msg_id FROM better_copies ORDER BY 1")] == [1, 3]
        assert "secret" not in str(c.execute("SELECT * FROM better_checked").fetchall())
    assert not list(d.iterdir())                      # (no files kept)
