"""Runs without a GPU: the models are replaced, everything around them is real."""
import io
import os

os.environ["AI_SERVER_TOKEN"] = "test-token"

from fastapi.testclient import TestClient  # noqa: E402
from PIL import Image  # noqa: E402

import server  # noqa: E402

client = TestClient(server.app)
AUTH = {"Authorization": "Bearer test-token"}


def png(size=(64, 48)):
    buffer = io.BytesIO()
    Image.new("RGB", size, "white").save(buffer, "PNG")
    return buffer.getvalue()


def test_needs_token():
    files = {"image": ("a.png", png(), "image/png")}
    assert client.post("/restyle", files=files, data={"prompt": "oak"}).status_code == 401
    bad = {"Authorization": "Bearer nope"}
    assert client.post("/restyle", files=files, data={"prompt": "oak"}, headers=bad).status_code == 401


def test_restyle(monkeypatch):
    seen = {}

    def fake(image, prompt):
        seen.update(size=image.size, prompt=prompt)
        return Image.new("RGB", image.size, "green")

    monkeypatch.setattr(server, "run_edit", fake)
    files = {"image": ("a.png", png((3000, 1500)), "image/png")}
    answer = client.post("/restyle", files=files, data={"prompt": "oak"}, headers=AUTH)
    assert answer.status_code == 200 and answer.headers["content-type"] == "image/png"
    assert Image.open(io.BytesIO(answer.content)).size == (1536, 768)
    assert seen["prompt"] == "oak"


def test_to_3d(monkeypatch):
    monkeypatch.setattr(server, "run_mesh", lambda image: b"glTF")
    answer = client.post("/to-3d", files={"image": ("a.png", png(), "image/png")}, headers=AUTH)
    assert answer.status_code == 200 and answer.content == b"glTF"


def test_rejects_bad_input():
    files = {"image": ("a.png", b"not a picture", "image/png")}
    assert client.post("/restyle", files=files, data={"prompt": "x"}, headers=AUTH).status_code == 400
    files = {"image": ("a.png", png(), "image/png")}
    assert client.post("/restyle", files=files, data={"prompt": ""}, headers=AUTH).status_code == 422
