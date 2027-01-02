"""The HTTP views that save, remove and serve the pictures of a pet.

Only an administrator can save or remove a picture. An ``<img>`` element cannot send a
login token, so the view that serves a picture has no login. Its address has a random
name of 32 characters, as the image upload of Home Assistant has.
"""

from __future__ import annotations

from http import HTTPStatus
from typing import Any

from aiohttp import web

from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant, callback

from . import pictures
from .const import DOMAIN

_REGISTERED = f"{DOMAIN}_pictures_views"


@callback
def async_register(hass: HomeAssistant) -> None:
    """Register the views once. A reload of the entry keeps them."""
    if hass.data.get(_REGISTERED):
        return
    hass.data[_REGISTERED] = True
    hass.http.register_view(PictureEditView())
    hass.http.register_view(PictureFileView())


def _coordinator(hass: HomeAssistant) -> Any | None:
    for entry in hass.config_entries.async_entries(DOMAIN):
        coord = getattr(entry, "runtime_data", None)
        if coord is not None:
            return coord
    return None


async def _read_file(request: web.Request) -> bytes:
    """Read the field ``file`` in parts, and stop when it is too large."""
    if not request.content_type.startswith("multipart/"):
        raise pictures.PictureError("type")
    async for part in await request.multipart():
        if getattr(part, "name", None) != "file":
            continue
        data = bytearray()
        while chunk := await part.read_chunk(65536):
            data += chunk
            if len(data) > pictures.MAX_BYTES:
                raise pictures.PictureError("size")
        return bytes(data)
    raise pictures.PictureError("type")


class PictureEditView(HomeAssistantView):
    """Save (POST) or remove (DELETE) the picture of 1 slot."""

    url = "/api/pawsistant/pictures/{dog_id}/{slot}"
    name = "api:pawsistant:pictures"

    def _check(self, request: web.Request, dog_id: str, slot: str) -> Any:
        """Return the coordinator, or the response that refuses the request."""
        if not request["hass_user"].is_admin:
            return self.json_message("Administrators only", HTTPStatus.FORBIDDEN, "admin")
        coord = _coordinator(request.app["hass"])
        if (
            coord is None
            or dog_id not in coord.store.get_dogs()
            or not pictures.valid_slot(slot, coord.store.get_event_types())
        ):
            return self.json_message("Unknown pet or slot", HTTPStatus.NOT_FOUND, "unknown")
        return coord

    async def post(self, request: web.Request, dog_id: str, slot: str) -> web.Response:
        """Save a file. With ``?check=1``, only say what the file is."""
        coord = self._check(request, dog_id, slot)
        if isinstance(coord, web.Response):
            return coord
        try:
            data = await _read_file(request)
            info = pictures.inspect(data)
        except pictures.PictureError as err:
            status = (
                HTTPStatus.REQUEST_ENTITY_TOO_LARGE
                if err.code == "size"
                else HTTPStatus.BAD_REQUEST
            )
            return self.json_message(f"The file is refused: {err.code}", status, err.code)
        if request.query.get("check") != "1":
            await coord.store.set_picture(dog_id, slot, data, info)
            coord.async_update_listeners()
        return self.json({"animated": info["animated"], "ms": info["ms"], "size": len(data)})

    async def delete(self, request: web.Request, dog_id: str, slot: str) -> web.Response:
        """Remove the picture of the slot and its file."""
        coord = self._check(request, dog_id, slot)
        if isinstance(coord, web.Response):
            return coord
        await coord.store.remove_picture(dog_id, slot)
        coord.async_update_listeners()
        return self.json({})


class PictureFileView(HomeAssistantView):
    """Serve 1 picture file."""

    url = pictures.PICTURE_URL
    name = "api:pawsistant:picture"
    requires_auth = False

    async def get(self, request: web.Request, file: str) -> web.StreamResponse:
        """Return the file. A new picture has a new name, so a browser can keep it."""
        hass: HomeAssistant = request.app["hass"]
        match = pictures.FILE_RE.match(file)
        if match is None:
            return web.Response(status=HTTPStatus.NOT_FOUND)
        path = hass.config.path(pictures.PICTURES_DIR, file)

        def _read() -> bytes | None:
            try:
                with open(path, "rb") as handle:
                    return handle.read()
            except FileNotFoundError:
                return None

        data = await hass.async_add_executor_job(_read)
        if data is None:
            return web.Response(status=HTTPStatus.NOT_FOUND)
        return web.Response(
            body=data,
            content_type=pictures.CONTENT_TYPES[match.group(1)],
            headers={
                "Cache-Control": "private, max-age=31536000, immutable",
                "X-Content-Type-Options": "nosniff",
            },
        )
