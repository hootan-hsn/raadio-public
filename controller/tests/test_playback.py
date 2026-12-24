"""What goes on air: a song turned up is limited, not cut off; loudness is what's heard; a
file played to its end counts as finished; two uploads with one name don't share a file."""
import array
import asyncio
import os
import shutil
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

for k, v in (("TG_API_ID", "1"), ("TG_API_HASH", "x"), ("TG_CHANNEL_ID", "1"), ("ICECAST_SOURCE_PASSWORD", "x")):
    os.environ.setdefault(k, v)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import radio_controller as rc                               # noqa: E402

needs_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="no FFmpeg here")


def make(path, source, *more):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", source, *more, str(path)], check=True)
    return str(path)


@needs_ffmpeg
def test_a_quiet_song_turned_up_is_limited_not_cut_off(tmp_path):
    """Loud peaks (-0.5 dBFS) in a quiet recording, turned up 8 dB, into the 16-bit output the
    decoder really sends."""
    song = make(tmp_path / "quiet.wav",
                "aevalsrc=0.06*sin(2*PI*220*t)+0.94*sin(2*PI*90*t)*lt(mod(t\\,1)\\,0.05):s=44100:d=6", "-ac", "2")
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", song, *rc.song_filters(song, 8.0),
                          "-f", "s16le", "-ar", "44100", "-ac", "2", "-"], check=True, capture_output=True).stdout
    s = array.array("h", out)
    assert len(s) > 44100 * 2 * 5                             # (all of it: not delayed, not cut short)
    assert max(abs(v) for v in s) <= 0.86 * 32768


def test_a_song_turned_down_or_left_alone_is_not_limited():
    assert rc.song_filters("song", 0.0) == []
    assert rc.song_filters("song", -3.0) == ["-af", "volume=-3.00dB"]


@needs_ffmpeg
@pytest.mark.parametrize("wide", [False, True])
def test_a_song_comes_out_at_the_loudness_target(tmp_path, monkeypatch, wide):
    """The same noise in both channels, or a different one in each: equally loud on air."""
    monkeypatch.setattr(rc, "NORMALIZE", True)
    monkeypatch.setattr(rc, "LOUDNESS_MODE", "track")
    noise = "anoisesrc=c=pink:a=0.5:d=8:seed="
    other = noise + ("2" if wide else "1")
    song = make(tmp_path / "noise.wav", noise + "1", "-f", "lavfi", "-i", other, "-filter_complex", "[0][1]amerge=inputs=2")
    gain = asyncio.run(rc.track_gain(song))
    said = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-i", song, "-af",
                           f"volume={gain}dB,ebur128=framelog=quiet", "-f", "null", "-"], capture_output=True, text=True).stderr
    heard = float(said.rsplit("I:", 1)[1].split("LUFS")[0])
    assert abs(heard - float(rc.LOUDNESS_TARGET)) < 0.5, (gain, heard)


class Out:
    def __init__(self):
        self.pcm = b""

    async def write(self, data):
        self.pcm += data


@pytest.mark.parametrize("code, outcome", [(0, "finished"), (1, "failed")])
def test_a_decoder_slow_to_exit_isnt_killed_at_the_end(tmp_path, monkeypatch, code, outcome):
    """All its audio given, it exits by itself: the file finished (or failed) as it says."""
    fake = tmp_path / "ffmpeg"
    fake.write_text(f"#!/bin/sh\nhead -c 400000 /dev/zero\nexec >&-\nsleep 0.3\nexit {code}\n")
    fake.chmod(0o755)
    monkeypatch.setenv("PATH", f"{tmp_path}{os.pathsep}{os.environ['PATH']}")
    monkeypatch.setitem(rc._GAIN_CACHE, "song", 0.0)
    monkeypatch.setattr(rc, "skip_requested", False)
    out = Out()
    assert asyncio.run(rc.play_file(out, "song")) == outcome
    assert len(out.pcm) == 400000


def test_two_uploads_with_the_same_name_get_a_file_each(tmp_path, monkeypatch):
    sizes = {1: 100, 2: 200}

    class Telegram:
        async def get_messages(self, _chat, i):
            return SimpleNamespace(audio=SimpleNamespace(file_id=i, file_name="01.mp3", file_size=sizes[i], duration=60))

        async def download_media(self, i, file_name):
            path = Path(file_name + "01.mp3" if file_name.endswith("/") else file_name)   # (as Pyrogram names it)
            path.write_bytes(bytes(sizes[i]))
            return str(path)

    async def nothing(*_a, **_k):
        return None

    async def same(_i, _t, _a, _audio, path):
        return path

    async def gain(path):
        return rc._GAIN_CACHE.setdefault(path, float(os.path.getsize(path)))

    ids = iter([(1, "One", "A"), (2, "Two", "B")])

    async def pick():
        return next(ids)

    monkeypatch.setattr(rc, "TG_APP", Telegram())
    monkeypatch.setattr(rc, "DOWNLOAD_DIR", tmp_path)
    monkeypatch.setattr(rc, "BETTER", SimpleNamespace(known=nothing, of=same))
    monkeypatch.setattr(rc.covers, "get", nothing)
    monkeypatch.setattr(rc, "track_gain", gain)
    monkeypatch.setattr(rc, "VIBE", SimpleNamespace(start=lambda *_a: None))

    async def both():
        queue = SimpleNamespace(next=pick)
        return [(await rc.fetch_next(queue))[3] for _ in range(2)]

    a, b = asyncio.run(both())
    assert a != b
    assert (os.path.getsize(a), os.path.getsize(b)) == (100, 200)
    assert (rc._GAIN_CACHE[a], rc._GAIN_CACHE[b]) == (100, 200)      # (each at its own loudness)
