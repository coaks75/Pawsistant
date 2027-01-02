"""Home Assistant tests of the picture views, through a real HTTP client."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest

pytestmark = pytest.mark.real_ha

from aiohttp import FormData  # noqa: E402
from homeassistant.setup import async_setup_component  # noqa: E402
from pytest_homeassistant_custom_component.common import MockConfigEntry  # noqa: E402

from custom_components.pawsistant import pictures_api  # noqa: E402
from custom_components.pawsistant.const import DOMAIN  # noqa: E402
from custom_components.pawsistant.pictures import MAX_BYTES  # noqa: E402

FRONTEND = "custom_components.pawsistant._ensure_frontend_registered"
SLEEP = "sensor.biscuit_sleep_state"
GIF = (
    b"GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff"
    + b"\x21\xf9\x04\x00\x32\x00\x00\x00\x2c\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02\x44\x01\x00" * 2
    + b"\x3b"
)


@pytest.fixture(scope="module", autouse=True)
def _dns_thread():
    """Start the thread that pycares keeps, before a test counts its threads."""
    manager = getattr(pytest.importorskip("pycares"), "_shutdown_manager", None)
    if manager is not None:
        manager.start()


@pytest.fixture
async def entry(hass, enable_custom_integrations, tmp_path, socket_enabled):
    old_dir = hass.config.config_dir
    assert await async_setup_component(hass, "http", {})
    hass.config.components.add("frontend")
    mock = MockConfigEntry(domain=DOMAIN, data={"initial_dog": {"name": "Biscuit"}})
    mock.add_to_hass(hass)
    with patch(FRONTEND, new=AsyncMock()):
        assert await hass.config_entries.async_setup(mock.entry_id)
        await hass.async_block_till_done()
        pictures_api.async_register(hass)
        pictures_api.async_register(hass)  # A reload registers again: no error.
        hass.config.config_dir = str(tmp_path)
        yield mock
        hass.config.config_dir = old_dir


def _url(entry, slot: str, query: str = "") -> str:
    dog_id = entry.runtime_data.store.get_dog_by_name("Biscuit")[0]
    return f"/api/pawsistant/pictures/{dog_id}/{slot}{query}"


def _form(data: bytes) -> FormData:
    form = FormData()
    form.add_field("file", data, filename="x.svg", content_type="image/svg+xml")
    return form


async def _files(hass) -> list[str]:
    folder = Path(hass.config.path("pawsistant_pictures"))
    return await hass.async_add_executor_job(
        lambda: sorted(p.name for p in folder.glob("*"))
    )


@pytest.mark.asyncio
async def test_save_serve_replace_remove(hass, entry, hass_client, hass_client_no_auth):
    admin = await hass_client()
    response = await admin.post(_url(entry, "awake"), data=_form(GIF))
    assert response.status == 200
    assert await response.json() == {"animated": True, "ms": 1000, "size": len(GIF)}
    await hass.async_block_till_done()
    first = hass.states.get(SLEEP).attributes["pictures"]["awake"]
    assert first["animated"] is True

    # The <img> of the card sends no login. The type comes from the bytes of the file.
    anyone = await hass_client_no_auth()
    served = await anyone.get(first["url"])
    assert served.status == 200 and await served.read() == GIF
    assert served.headers["Content-Type"] == "image/gif"

    assert (await admin.post(_url(entry, "awake"), data=_form(GIF))).status == 200
    await hass.async_block_till_done()
    second = hass.states.get(SLEEP).attributes["pictures"]["awake"]
    assert second["url"] != first["url"]
    assert len(await _files(hass)) == 1
    assert (await anyone.get(first["url"])).status == 404

    assert (await admin.delete(_url(entry, "awake"))).status == 200
    await hass.async_block_till_done()
    assert hass.states.get(SLEEP).attributes["pictures"] == {}
    assert await _files(hass) == []


@pytest.mark.asyncio
async def test_check_saves_nothing(hass, entry, hass_client):
    admin = await hass_client()
    response = await admin.post(_url(entry, "action_food", "?check=1"), data=_form(GIF))
    assert (await response.json())["animated"] is True
    assert entry.runtime_data.store.get_pictures(
        entry.runtime_data.store.get_dog_by_name("Biscuit")[0]
    ) == {}
    assert await _files(hass) == []


@pytest.mark.asyncio
async def test_refused_files_and_slots(hass, entry, hass_client):
    admin = await hass_client()
    for data, status, code in (
        (b"<svg/>", 400, "type"),
        (GIF[:-5], 400, "broken"),
        (GIF + b"\x00" * MAX_BYTES, 413, "size"),
    ):
        response = await admin.post(_url(entry, "awake"), data=_form(data))
        assert (response.status, (await response.json())["code"]) == (status, code)
    assert (await admin.post(_url(entry, "action_nope"), data=_form(GIF))).status == 404
    assert (await admin.post("/api/pawsistant/pictures/nope/awake", data=_form(GIF))).status == 404
    assert (await admin.get("/api/pawsistant/picture/secrets.yaml")).status == 404
    assert await _files(hass) == []


@pytest.mark.asyncio
async def test_only_an_admin_changes_pictures(
    hass, entry, hass_client, hass_client_no_auth, hass_read_only_access_token
):
    reader = await hass_client(hass_read_only_access_token)
    assert (await reader.post(_url(entry, "awake"), data=_form(GIF))).status == 403
    assert (await reader.delete(_url(entry, "awake"))).status == 403
    nobody = await hass_client_no_auth()
    assert (await nobody.post(_url(entry, "awake"), data=_form(GIF))).status == 401
    assert await _files(hass) == []


@pytest.mark.asyncio
async def test_remove_dog_deletes_its_pictures(hass, entry, hass_client):
    admin = await hass_client()
    await admin.post(_url(entry, "awake"), data=_form(GIF))
    await admin.post(_url(entry, "action_food"), data=_form(GIF))
    assert len(await _files(hass)) == 2
    store = entry.runtime_data.store
    await store.remove_dog(store.get_dog_by_name("Biscuit")[0])
    assert await _files(hass) == []
