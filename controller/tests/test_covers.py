"""Song covers (covers.py): from the file, else the thumbnail, else none; never in the way."""
import asyncio
import os
import shutil
import subprocess
import sys
from pathlib import Path

for k, v in (("TG_API_ID", "1"), ("TG_API_HASH", "x"), ("TG_CHANNEL_ID", "1"), ("ICECAST_SOURCE_PASSWORD", "x")):
    os.environ.setdefault(k, v)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pytest                                               # noqa: E402

import covers                                               # noqa: E402
import radio_controller as rc                               # noqa: E402

pytestmark = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs FFmpeg")


def ff(*a):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *map(str, a)], check=True)


@pytest.fixture
def files(tmp_path):
    covers.COVERS.clear()
    ff("-f", "lavfi", "-i", "sine=d=2", tmp_path / "plain.mp3")
    ff("-f", "lavfi", "-i", "color=red:s=900x600", "-frames:v", "1", tmp_path / "c.png")
    ff("-i", tmp_path / "plain.mp3", "-i", tmp_path / "c.png", "-map", "0:a", "-map", "1:v", "-c", "copy", "-id3v2_version", "3",
       "-disposition:v", "attached_pic", tmp_path / "with.mp3")
    (tmp_path / "broken.mp3").write_bytes(b"nothing")
    return tmp_path


def test_cover_from_the_file_is_a_square_jpeg(files):
    asyncio.run(covers.get(1, [files / "with.mp3"]))
    (files / "o.jpg").write_bytes(covers.COVERS[1])
    err = subprocess.run(["ffmpeg", "-i", str(files / "o.jpg")], capture_output=True, text=True).stderr
    assert "512x512" in err


def test_none_thumbnail_and_trouble(files):
    async def thumb():
        return b"\xff\xd8thumb"

    async def bad():
        raise OSError("down")
    asyncio.run(covers.get(1, [files / "plain.mp3", files / "broken.mp3", files / "missing.mp3"]))
    assert 1 not in covers.COVERS
    asyncio.run(covers.get(2, [files / "plain.mp3"], thumb))
    assert covers.COVERS[2] == b"\xff\xd8thumb"
    asyncio.run(covers.get(3, [files / "plain.mp3"], bad))
    assert 3 not in covers.COVERS


def test_only_the_last_few_are_kept():
    covers.COVERS.clear()
    for i in range(40):
        covers.remember(i, b"x")
    assert list(covers.COVERS) == list(range(40 - covers.KEEP, 40))


def test_the_cover_is_served_and_a_missing_one_is_404():
    covers.COVERS.clear()
    covers.remember(5, b"\xff\xd8x")
    r = asyncio.run(rc.track_cover(5))
    assert r.body == b"\xff\xd8x" and r.media_type == "image/jpeg"
    with pytest.raises(rc.HTTPException):
        asyncio.run(rc.track_cover(6))
