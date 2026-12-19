"""A dislike after a like takes the like back: neither counts (register_skip_vote)."""
import os
import sys
from pathlib import Path

import pytest

for k, v in (("TG_API_ID", "1"), ("TG_API_HASH", "x"), ("TG_CHANNEL_ID", "1"), ("ICECAST_SOURCE_PASSWORD", "x")):
    os.environ.setdefault(k, v)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import curator                                              # noqa: E402
import radio_controller as rc                               # noqa: E402
from fastapi.testclient import TestClient                   # noqa: E402

ME, OTHER = "&d=abcdefgh1", "&d=abcdefgh2"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(rc, "DB_FILE", str(tmp_path / "radio.db"))
    rc.init_db()
    with rc.db() as c:
        c.execute("INSERT INTO track_stats (telegram_msg_id, title) VALUES (1, 'Song')")
    gone = []

    class Numbers:
        def event(self, *a):
            pass

        def take_back(self, *a):
            gone.append(a[:2])

    async def two():
        return 2
    for k, v in (("AUDIENCE", Numbers()), ("current_track_id", 1), ("current_track_title", "Song"),
                 ("current_is_show", False), ("votes_needed", two), ("np_bump", lambda *a: None),
                 ("track_is_playing", lambda: True), ("skip_pending", lambda: False)):
        monkeypatch.setattr(rc, k, v)
    for d in (rc.skip_votes, rc.song_likes, rc.likes_made):
        d.clear()
    c = TestClient(rc.app, headers={"x-real-ip": "203.0.113.7"})
    c.gone = gone
    yield c
    for d in (rc.skip_votes, rc.song_likes, rc.likes_made):
        d.clear()


def song():
    with rc.db() as c:
        row = c.execute(f"SELECT {rc._STATE}, love, love_at FROM track_stats WHERE telegram_msg_id = 1").fetchone()
        votes = c.execute("SELECT COUNT(*) FROM song_votes").fetchone()[0]
    s = rc._state(row)
    return s["rank"], round(s["net"] or 0, 3), round(row[6] or 0, 3), votes


def test_a_dislike_after_a_like_takes_it_back_and_counts_nothing(client):
    was = song()
    client.post("/skip?id=1" + OTHER)                        # someone else dislikes it
    assert client.post("/skip?up=1&id=1" + ME).json()["rescued"] and not rc.skip_votes
    assert song() != was
    r = client.post("/skip?undo=1&id=1" + ME).json()
    assert r["undone"] and not r["skipped"]
    assert song() == was and not rc.song_likes and client.gone == [("like", 1)]
    assert list(rc.skip_votes) == ["203.0.113.7|abcdefgh2"]  # (theirs waits again)
    # an older page, without undo=1: the same; then a dislike is a dislike again
    assert client.post("/skip?up=1&id=1" + ME).json()["liked"]
    assert client.post("/skip?id=1" + ME).json()["undone"] and song() == was
    rc.skip_votes.clear()
    assert client.post("/skip?id=1" + ME).json()["status"] == "success" and len(rc.skip_votes) == 1


def test_a_like_the_controller_forgot_still_gives_no_dislike(client):
    was = song()
    assert client.post("/skip?undo=1&id=1" + ME).json()["undone"]
    assert not rc.skip_votes and song() == was


def test_a_tier_moved_since_stays(client):
    did = rc.like_result(1, "203.0.113.7|abcdefgh1")
    with rc.db() as c:
        c.execute("UPDATE track_stats SET rank = -1 WHERE telegram_msg_id = 1")
    rc.unlike(did)
    assert song()[0] == -1


def test_the_like_leaves_the_studios_numbers_too(tmp_path):
    a = curator.Audience(tmp_path / "radio.db", None)
    for kind, tid in (("like", 1), ("like", 2), ("like", 1), ("vote", 1)):
        a.event(kind, tid, None)
    a.take_back("like", 1, None)
    with a._conn() as c:
        assert sorted(map(tuple, c.execute("SELECT kind, track_id FROM audience_events"))) == [("like", 1), ("like", 2), ("vote", 1)]
