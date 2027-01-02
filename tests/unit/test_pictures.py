"""Tests of the picture rules (pictures.py). The files are made here, byte by byte."""

from __future__ import annotations

import importlib.util
import struct
import zlib
from pathlib import Path

import pytest

_PATH = Path(__file__).resolve().parents[2] / "custom_components" / "pawsistant" / "pictures.py"
_SPEC = importlib.util.spec_from_file_location("pawsistant_pictures_pure", _PATH)
pictures = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(pictures)


def gif(*delays: int) -> bytes:
    """A 1x1 GIF with 1 frame for each delay (hundredths of a second)."""
    out = b"GIF89a" + struct.pack("<HHBBB", 1, 1, 0x80, 0, 0) + b"\x00\x00\x00\xff\xff\xff"
    for delay in delays:
        out += b"\x21\xf9\x04\x00" + struct.pack("<H", delay) + b"\x00\x00"
        out += b"\x2c" + struct.pack("<HHHHB", 0, 0, 1, 1, 0) + b"\x02\x02\x44\x01\x00"
    return out + b"\x3b"


def webp(*delays: int) -> bytes:
    """A WebP container with 1 ANMF chunk for each delay (ms), or a still image."""
    def chunk(kind: bytes, body: bytes) -> bytes:
        return kind + struct.pack("<I", len(body)) + body + (b"\x00" if len(body) % 2 else b"")

    if delays:
        body = b"".join(
            chunk(b"ANMF", b"\x00" * 12 + d.to_bytes(3, "little") + b"\x00" * 5) for d in delays
        )
    else:
        body = chunk(b"VP8L", b"\x2f\x00\x00")
    return b"RIFF" + struct.pack("<I", len(body) + 4) + b"WEBP" + body


def png(*delays: int) -> bytes:
    """A PNG, with 1 fcTL chunk for each delay (ms)."""
    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    out = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", b"\x00" * 13)
    for d in delays:
        out += chunk(b"fcTL", b"\x00" * 20 + struct.pack(">HH", d, 1000) + b"\x00\x00")
    return out + chunk(b"IEND", b"")


JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 20 + b"\xff\xd9"


@pytest.mark.parametrize(
    ("data", "ext", "animated", "ms"),
    [
        (gif(50, 70), "gif", True, 1200),
        (gif(0, 1), "gif", True, 200),  # A browser shows 10 ms or less as 100 ms.
        (gif(50), "gif", False, 0),
        (webp(400, 600), "webp", True, 1000),
        (webp(), "webp", False, 0),
        (png(250, 250), "png", True, 500),
        (png(), "png", False, 0),
        (JPEG, "jpg", False, 0),
    ],
)
def test_inspect(data, ext, animated, ms):
    assert pictures.inspect(data) == {"ext": ext, "animated": animated, "ms": ms}


@pytest.mark.parametrize("data", [b"", b"<svg onload=x>", b"%PDF-1.7", b"RIFF\x00\x00\x00\x00WAVE"])
def test_other_types_are_refused(data):
    with pytest.raises(pictures.PictureError) as err:
        pictures.inspect(data)
    assert err.value.code == "type"


@pytest.mark.parametrize("data", [gif(50, 70), webp(400, 600), png(250, 250), JPEG])
def test_every_cut_file_is_refused(data):
    for end in range(len(data)):
        with pytest.raises(pictures.PictureError):
            pictures.inspect(data[:end])


def test_size_limit():
    with pytest.raises(pictures.PictureError) as err:
        pictures.inspect(gif(5) + b"\x00" * pictures.MAX_BYTES)
    assert err.value.code == "size"


def test_slots():
    types = {"pee": {}, "awake": {}}
    assert pictures.valid_slot("awake", types)
    assert pictures.valid_slot("action_pee", types)
    assert pictures.valid_slot("action_awake", types)
    for slot in ("pee", "action_", "action_nope", "../awake", ""):
        assert not pictures.valid_slot(slot, types)


def test_file_names_cannot_leave_the_folder():
    assert pictures.FILE_RE.match("0" * 32 + ".webp")
    for name in ("../secrets.yaml", "0" * 32 + ".svg", "0" * 31 + ".gif", "0" * 32 + ".gif/x"):
        assert not pictures.FILE_RE.match(name)
