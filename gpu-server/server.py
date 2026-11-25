"""Kitchen Studio AI server.

POST /restyle   image=<png> prompt=<text>  -> image/png   (Qwen-Image-Edit, Apache-2.0)
POST /to-3d     image=<png>                -> model/gltf-binary (TRELLIS.2, MIT)
GET  /health

Needs an NVIDIA GPU. Models are loaded on first use. Every request is answered
one at a time: one kitchen picture fills the card.
"""

from __future__ import annotations

import hmac
import io
import os
import tempfile
import threading
from pathlib import Path

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import Response
from PIL import Image, UnidentifiedImageError

TOKEN = os.environ.get("AI_SERVER_TOKEN", "")
EDIT_MODEL = os.environ.get("EDIT_MODEL", "Qwen/Qwen-Image-Edit-2511")
MESH_MODEL = os.environ.get("MESH_MODEL", "microsoft/TRELLIS.2-4B")
STEPS = int(os.environ.get("EDIT_STEPS", "30"))
MAX_BYTES = 12 * 1024 * 1024
MAX_SIDE = 1536
KEEP_LAYOUT = (
    "Restyle this kitchen photo. Keep the camera, the room, every cabinet, appliance, "
    "handle and worktop exactly where they are and the same size. Change only materials, "
    "colours, lighting and small decoration: "
)

Image.MAX_IMAGE_PIXELS = 40_000_000
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
gpu = threading.Lock()
_editor = None
_mesher = None


def authorized(authorization: str = Header(default="")) -> None:
    if not TOKEN:
        raise HTTPException(503, "AI_SERVER_TOKEN is not set")
    if not hmac.compare_digest(authorization.encode(), f"Bearer {TOKEN}".encode()):
        raise HTTPException(401, "unauthorized")


def read_image(upload: UploadFile) -> Image.Image:
    data = upload.file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "too large")
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise HTTPException(400, "not an image") from error
    image = image.convert("RGB")
    image.thumbnail((MAX_SIDE, MAX_SIDE))
    return image


def editor():
    global _editor
    if _editor is None:
        import torch
        from diffusers import QwenImageEditPlusPipeline

        _editor = QwenImageEditPlusPipeline.from_pretrained(EDIT_MODEL, torch_dtype=torch.bfloat16)
        _editor.enable_model_cpu_offload()
    return _editor


def mesher():
    global _mesher
    if _mesher is None:
        from trellis2.pipelines import Trellis2ImageTo3DPipeline

        _mesher = Trellis2ImageTo3DPipeline.from_pretrained(MESH_MODEL)
        _mesher.cuda()
    return _mesher


def run_edit(image: Image.Image, prompt: str) -> Image.Image:
    import torch

    with torch.inference_mode():
        return editor()(
            image=[image],
            prompt=KEEP_LAYOUT + prompt,
            negative_prompt=" ",
            num_inference_steps=STEPS,
            true_cfg_scale=4.0,
            generator=torch.manual_seed(0),
        ).images[0]


def run_mesh(image: Image.Image) -> bytes:
    import o_voxel

    mesh = mesher().run(image)[0]
    glb = o_voxel.postprocess.to_glb(
        vertices=mesh.vertices,
        faces=mesh.faces,
        attr_volume=mesh.attrs,
        coords=mesh.coords,
        attr_layout=mesh.layout,
        voxel_size=mesh.voxel_size,
        aabb=[[-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]],
        decimation_target=60_000,
        texture_size=1024,
    )
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "model.glb"
        glb.export(str(path))
        return path.read_bytes()


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}


@app.post("/restyle", dependencies=[Depends(authorized)])
def restyle(image: UploadFile = File(), prompt: str = Form(min_length=1, max_length=600)) -> Response:
    source = read_image(image)
    with gpu:
        result = run_edit(source, prompt)
    buffer = io.BytesIO()
    result.convert("RGB").save(buffer, "PNG")
    return Response(buffer.getvalue(), media_type="image/png")


@app.post("/to-3d", dependencies=[Depends(authorized)])
def to_3d(image: UploadFile = File()) -> Response:
    source = read_image(image)
    with gpu:
        data = run_mesh(source)
    return Response(data, media_type="model/gltf-binary")
