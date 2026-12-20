"""Hard scenarios for the flamingos' notes and skywriting (notes.py): Persian at the length
limit, hidden and direction-changing characters, words spelled to dodge the list, everyday
words that must still fly, a sky that fills up, and one address sending note after note.

    python -m pytest -q controller/tests/test_notes_scenarios.py
"""
import sys
import time
from pathlib import Path
from urllib.parse import quote

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import notes as notes_mod                                   # noqa: E402
from notes import NOTE_MAX, NOTES_FULL, FlamingoNotes       # noqa: E402


@pytest.fixture
def sky(tmp_path):
    return FlamingoNotes(tmp_path / "studio.db")


def ip(i):
    return f"10.9.{i // 250}.{i % 250}"


# ---------------------------------------------------------------- length and text

def test_fifty_five_persian_letters_fly_and_fifty_six_dont(sky):
    assert sky.add("س" * NOTE_MAX, ip(1))
    with pytest.raises(ValueError, match="55"):
        sky.add("س" * (NOTE_MAX + 1), ip(2))


def test_spaces_and_line_breaks_are_tidied_before_counting(sky):
    nid = sky.add("  سلام\n\n\tبه   همه  ", ip(1))
    assert [n["text"] for n in sky.all() if n["id"] == nid] == ["سلام به همه"]
    with pytest.raises(ValueError):
        sky.add(" \n\t\x00 ", ip(2))                          # (nothing left)


def test_emoji_and_mixed_scripts_are_kept_as_written(sky):
    text = "عشق ❤️ Raadio 🇮🇷 ۱۴۰۵"
    nid = sky.add(text, ip(1))
    assert [n["text"] for n in sky.all() if n["id"] == nid] == [text]


def test_direction_overrides_dont_reach_the_sky(sky):
    nid = sky.add("abc‮dcba", ip(1))
    assert "‮" not in [n["text"] for n in sky.all() if n["id"] == nid][0]


# ---------------------------------------------------------------- the word list

@pytest.mark.parametrize("text", [
    "fuck", "FUUUUCK this", "f.u.c.k", "f u c k", "fu​ck", "f‌uck", "fu‮ck", "phuck you".replace("ph", "f"),
    "sh1t", "$hit", "b1tch", "kos nane", "koskesh", "jendeh",
    "کیر", "کیرم", "کص", "كص",                                  # (an Arabic kaf)
    "جـنـده",                                                    # (stretched with tatweel)
    "مادر جنده",
    "visit raadio.xyz", "www.example.org", "join @somechannel", "https://t.me/x",
])
def test_blocked_words_and_links_are_caught_however_theyre_spelled(sky, text):
    assert sky.problem(text), text


@pytest.mark.parametrize("text", [
    "سلام به همه کسایی که گوش میدن",                             # ("everyone who", starts with a listed word)
    "کسری جان تولدت مبارک",                                      # (Kasra, a name)
    "عنوان این آهنگ چیه؟",                                       # ("title")
    "کسب و کار",                                                 # ("business")
    "Scunthorpe United",
    "Arash & Helena - Pure Love",
    "ساعت ۳:۳۰ گوش بدید",
    "Top 10 songs of 1979",
])
def test_everyday_words_still_fly(sky, text):
    assert sky.problem(text) is None, text


@pytest.mark.parametrize("text", ["cocktail night", "Dickens fans", "a Shiite song", "Pussycat Dolls", "Cockburn"])
def test_english_words_that_start_with_a_listed_word_still_fly(sky, text):
    assert sky.problem(text) is None


def test_a_word_added_in_the_studio_applies_at_once_and_removing_it_frees_it(sky):
    assert sky.problem("bananas") is None
    sky.add_word("banana")
    assert sky.problem("bananas")
    sky.remove_word("banana")
    assert sky.problem("bananas") is None


# ---------------------------------------------------------------- floods and a full sky

@pytest.mark.parametrize("word", ["a/b", "/", "بد/تر", "plain"])
def test_any_word_the_studio_can_add_it_can_remove(sky, word):
    app = FastAPI()
    app.include_router(notes_mod.build_notes_router(sky, lambda: {"username": "host"}, lambda request: ip(1)))
    c = TestClient(app)
    assert word in c.post("/api/blocked-words", json={"word": word}).json()["words"]
    r = c.delete("/api/blocked-words/" + quote(word, safe=""))        # (as the studio's page sends it)
    assert r.status_code == 200 and word not in r.json()["words"]


def test_the_sky_fills_at_seven_and_the_eighth_waits(sky):
    for i in range(NOTES_FULL):
        sky.add(f"note {i}", ip(i))
    assert not sky.has_room()
    with pytest.raises(ValueError, match="full"):
        sky.add("one more", ip(99))
    # the studio can still add one by hand
    assert sky.add("from the studio", "-", source="studio")


def test_one_address_waits_between_notes(sky):
    sky.add("first", ip(1))
    with pytest.raises(ValueError, match="busy"):
        sky.add("second", ip(1))
    assert sky.add("someone else", ip(2))


def test_a_rejected_note_doesnt_use_up_the_senders_turn(sky):
    with pytest.raises(ValueError):
        sky.add("fuck", ip(1))
    assert sky.add("sorry, something nice", ip(1))


def test_a_flood_from_thousands_of_addresses_is_capped_by_the_sky_not_by_memory(sky, monkeypatch):
    sky.recent = {ip(i): [time.time() - 10] for i in range(6000)}
    sky._room = None
    sky.add("one", ip(7000))
    assert len(sky.recent) <= 6001


def test_skywriting_never_picks_a_flagged_note(sky):
    good = sky.add("a nice one", ip(1))
    bad = sky.add("now flagged", ip(2))
    sky.add_word("flagged")
    picks = {sky.pick()["id"] for _ in range(30)}
    assert picks == {good} and bad not in picks
    assert sky.sky_now()["id"] == good


def test_editing_the_note_in_the_air_changes_what_everyone_sees(sky):
    nid = sky.add("tpyo", ip(1))
    sky.pick()
    sky.edit(nid, "typo")
    assert sky.sky_now()["text"] == "typo"
    sky.remove(nid)
    assert sky.sky_now() is None


def test_a_flight_is_announced_for_a_minute_only(sky, monkeypatch):
    sky.add("hello", ip(1))
    sky.pick()
    later = time.time() + notes_mod.SKY_SHOW_FOR + 1
    monkeypatch.setattr(notes_mod.time, "time", lambda: later)
    assert sky.sky_now() is None
