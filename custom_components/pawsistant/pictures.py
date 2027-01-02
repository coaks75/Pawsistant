"""The pictures of a pet: the slots, and the check of an uploaded file.

Each pet has optional pictures. The slot ``awake`` or ``asleep`` shows at the top of the
card. A slot ``action_<event type>`` is an animation that the card plays after a log.

The type of a file comes from its bytes, never from its name or from the browser. The
check also finds if the file is animated and how long 1 loop takes, so the card knows how
long to play it.

This module is pure. It imports no Home Assistant code, so the unit tests can load it
alone.
"""

from __future__ import annotations

import re
from collections.abc import Collection
from typing import Any

PICTURES_KEY = "pictures"
PICTURES_DIR = "pawsistant_pictures"
PICTURE_URL = "/api/pawsistant/picture/{file}"
MAX_BYTES = 5 * 1024 * 1024
BASE_SLOTS = ("awake", "asleep")
ACTION_PREFIX = "action_"

CONTENT_TYPES = {
    "webp": "image/webp",
    "gif": "image/gif",
    "png": "image/png",
    "jpg": "image/jpeg",
}
# A random name, so nobody can guess the address of a picture.
FILE_RE = re.compile(r"^[0-9a-f]{32}\.(webp|gif|png|jpg)$")


class PictureError(ValueError):
    """A file that the rules refuse. ``code`` is ``type``, ``size`` or ``broken``."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def valid_slot(slot: str, event_types: Collection[str]) -> bool:
    """Return True for a base slot, or the action slot of a known event type."""
    if slot in BASE_SLOTS:
        return True
    return slot.startswith(ACTION_PREFIX) and slot[len(ACTION_PREFIX):] in event_types


def inspect(data: bytes) -> dict[str, Any]:
    """Return ``{ext, animated, ms}`` of a picture, or raise :class:`PictureError`.

    ``ms`` is the length of 1 loop, and 0 for a still image.
    """
    if len(data) > MAX_BYTES:
        raise PictureError("size")
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        ext, reader = "webp", _webp_frames
    elif data[:6] in (b"GIF87a", b"GIF89a"):
        ext, reader = "gif", _gif_frames
    elif data[:8] == b"\x89PNG\r\n\x1a\n":
        ext, reader = "png", _png_frames
    elif data[:3] == b"\xff\xd8\xff":
        ext, reader = "jpg", _jpeg_frames
    else:
        raise PictureError("type")
    try:
        delays = reader(data)
    except IndexError as err:
        raise PictureError("broken") from err
    animated = len(delays) > 1
    return {"ext": ext, "animated": animated, "ms": sum(delays) if animated else 0}


def _shown_ms(delay: int) -> int:
    """Return the time a browser shows a frame: 10 ms or less counts as 100 ms."""
    return 100 if delay <= 10 else delay


def _webp_frames(data: bytes) -> list[int]:
    end = int.from_bytes(data[4:8], "little") + 8
    if end > len(data):
        raise PictureError("broken")
    delays: list[int] = []
    image = False
    pos = 12
    while pos + 8 <= end:
        kind = data[pos : pos + 4]
        size = int.from_bytes(data[pos + 4 : pos + 8], "little")
        if kind == b"ANMF":
            delays.append(_shown_ms(int.from_bytes(data[pos + 20 : pos + 23], "little")))
        elif kind in (b"VP8 ", b"VP8L"):
            image = True
        pos += 8 + size + (size & 1)
    if not delays and not image:
        raise PictureError("broken")
    return delays or [0]


def _gif_frames(data: bytes) -> list[int]:
    def skip_blocks(at: int) -> int:
        while data[at]:
            at += data[at] + 1
        return at + 1

    def table_size(flags: int) -> int:
        return 3 * 2 ** ((flags & 7) + 1) if flags & 0x80 else 0

    pos = 13 + table_size(data[10])
    delay = 0
    delays: list[int] = []
    while data[pos] != 0x3B:
        if data[pos] == 0x21:
            if data[pos + 1] == 0xF9:
                delay = int.from_bytes(data[pos + 4 : pos + 6], "little") * 10
            pos = skip_blocks(pos + 2)
        elif data[pos] == 0x2C:
            delays.append(_shown_ms(delay))
            pos = skip_blocks(pos + 11 + table_size(data[pos + 9]))
        else:
            raise PictureError("broken")
    if not delays:
        raise PictureError("broken")
    return delays


def _png_frames(data: bytes) -> list[int]:
    delays: list[int] = []
    pos = 8
    while True:
        size = int.from_bytes(data[pos : pos + 4], "big")
        kind = data[pos + 4 : pos + 8]
        if len(kind) < 4 or pos + 12 + size > len(data):
            raise PictureError("broken")
        if kind == b"fcTL":
            num = int.from_bytes(data[pos + 28 : pos + 30], "big")
            den = int.from_bytes(data[pos + 30 : pos + 32], "big") or 100
            delays.append(_shown_ms(num * 1000 // den))
        elif kind == b"IEND":
            return delays or [0]
        pos += 12 + size


def _jpeg_frames(data: bytes) -> list[int]:
    # The end marker can have padding after it.
    if b"\xff\xd9" not in data[-1024:]:
        raise PictureError("broken")
    return [0]
