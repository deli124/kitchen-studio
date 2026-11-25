"""Draws Kitchen Studio's own furniture as GLB files: what Poly Haven has no CC0 model of.

    pip install numpy && python3 scripts/make-furniture.py

Every model stands on the floor at the origin and faces +z. Material names become the parts a user
can repaint. UVs are in metres, so the finish library's textures come out at their real size.
"""
import json
import math
import struct
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent.parent / "apps/editor/public/items/ks"
CATALOG = Path(__file__).resolve().parent.parent / "packages/editor/src/components/ui/item-catalog/ks-items.json"

# name: colour (sRGB hex), roughness, metallic, opacity
MATERIALS = {
    "fabric": ("#b9b2a6", 0.95, 0, 1), "fabric-dark": ("#5d6470", 0.95, 0, 1), "accent": ("#b7794f", 0.95, 0, 1),
    "linen": ("#efebe3", 0.95, 0, 1), "wood": ("#a98058", 0.6, 0, 1), "wood-dark": ("#5b4130", 0.55, 0, 1),
    "paint": ("#f1efea", 0.5, 0, 1), "metal": ("#2b2c2e", 0.4, 0.85, 1), "chrome": ("#d5d8da", 0.18, 1, 1),
    "ceramic": ("#fafaf8", 0.12, 0, 1), "screen": ("#0b0c0e", 0.15, 0.1, 1), "plastic": ("#e9eaea", 0.4, 0, 1),
    "glass": ("#dfeaec", 0.05, 0, 0.25), "lamp": ("#fff3dc", 0.8, 0, 1), "rug": ("#cfc3ae", 1, 0, 1), "rug-edge": ("#8d7f6a", 1, 0, 1),
    "curtain": ("#e2dccf", 0.95, 0, 1), "mirror": ("#c9d6da", 0.06, 0.1, 1), "rubber": ("#1f2022", 0.8, 0, 1), "art": ("#c9a98a", 0.9, 0, 1),
}


class Model:
    def __init__(self):
        self.parts = {}

    def add(self, material, positions, normals, faces):
        entry = self.parts.setdefault(material, ([], [], [], [0]))
        entry[0].append(np.asarray(positions, dtype=np.float32))
        entry[1].append(np.asarray(normals, dtype=np.float32))
        entry[2].append(np.asarray(faces, dtype=np.uint32) + entry[3][0])
        entry[3][0] += len(positions)

    def box(self, material, size, at, radius=0.0, turn=0.0, tilt=0.0):
        """A box with rounded edges; `at` is the middle of its underside."""
        w, h, d = size
        r = min(radius, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4)
        steps = 1 if r <= 0.0005 else 3 if r < 0.02 else 5
        points, normals, faces = [], [], []
        half = np.array([w, h, d]) / 2
        inner = half - max(r, 0)
        for axis in range(3):
            u, v = (axis + 1) % 3, (axis + 2) % 3
            for sign in (-1, 1):
                def ticks(i):
                    if r <= 0.0005:
                        return np.array([-half[i], half[i]])
                    arc = inner[i] + r * np.tan(np.linspace(0, math.pi / 4, steps + 1))
                    return np.concatenate([-arc[::-1], arc])
                tu, tv = ticks(u), ticks(v)
                base = len(points)
                for a in tu:
                    for b in tv:
                        p = np.zeros(3)
                        p[axis], p[u], p[v] = sign * half[axis], a, b
                        if r > 0.0005:
                            core = np.clip(p, -inner, inner)
                            n = p - core
                            n = n / np.linalg.norm(n)
                            p = core + n * r
                        else:
                            n = np.zeros(3)
                            n[axis] = sign
                        points.append(p)
                        normals.append(n)
                nv = len(tv)
                for i in range(len(tu) - 1):
                    for j in range(nv - 1):
                        q = [base + i * nv + j, base + (i + 1) * nv + j, base + (i + 1) * nv + j + 1, base + i * nv + j + 1]
                        if sign < 0:
                            q.reverse()
                        faces += [q[0], q[1], q[2], q[0], q[2], q[3]]
        P, N = np.array(points), np.array(normals)
        for angle, (i, j) in ((tilt, (1, 2)), (turn, (2, 0))):
            if angle:
                c, s = math.cos(angle), math.sin(angle)
                for A in (P, N):
                    a, b = A[:, i].copy(), A[:, j].copy()
                    A[:, i], A[:, j] = c * a - s * b, s * a + c * b
        self.add(material, P + np.array([at[0], at[1] + h / 2, at[2]]), N, faces)

    def lathe(self, material, profile, at=(0, 0, 0), scale=(1, 1), segments=32, smooth=True):
        """Turns (radius, height) points around the vertical; `scale` squashes it in x and z."""
        profile = np.array(profile, dtype=float)
        rings = len(profile)
        tangent = np.gradient(profile, axis=0)
        points, normals, faces = [], [], []
        for k in range(segments + 1):
            t = 2 * math.pi * k / segments
            c, s = math.cos(t), math.sin(t)
            for i in range(rings):
                r, y = profile[i]
                points.append([at[0] + r * c * scale[0], at[1] + y, at[2] + r * s * scale[1]])
                n = np.array([tangent[i][1] * c / scale[0], -tangent[i][0], tangent[i][1] * s / scale[1]])
                normals.append(n / (np.linalg.norm(n) or 1))
        for k in range(segments):
            for i in range(rings - 1):
                a, b = k * rings + i, (k + 1) * rings + i
                faces += [a, a + 1, b, b, a + 1, b + 1]
        self.add(material, points, normals, faces)

    def cylinder(self, material, radius, height, at, segments=20, axis="y", top=None):
        top = radius if top is None else top
        m = Model()
        e = 1e-4
        m.lathe(material, [(0, 0), (radius - e, 0)], segments=segments)
        m.lathe(material, [(radius, 0), (top, height)], segments=segments)
        m.lathe(material, [(top - e, height), (0, height)], segments=segments)
        for P, N, F, _ in m.parts.values():
            for p, n, f in zip(P, N, F):
                p, n = p.copy(), n.copy()
                if axis == "x":
                    p, n = p[:, [1, 0, 2]] * [1, -1, 1], n[:, [1, 0, 2]] * [1, -1, 1]
                elif axis == "z":
                    p, n = p[:, [0, 2, 1]] * [1, -1, 1], n[:, [0, 2, 1]] * [1, -1, 1]
                self.add(material, p + np.array(at), n, f - f.min())

    def sheet(self, material, fn, nu, nv, both=True):
        """A surface from fn(u, v) with u, v in 0..1, drawn from both sides."""
        grid = np.array([[fn(i / nu, j / nv) for j in range(nv + 1)] for i in range(nu + 1)], dtype=float)
        du, dv = np.gradient(grid, axis=0), np.gradient(grid, axis=1)
        n = np.cross(dv, du)
        n /= np.linalg.norm(n, axis=2, keepdims=True) + 1e-9
        faces = []
        for i in range(nu):
            for j in range(nv):
                a = i * (nv + 1) + j
                faces += [a, a + 1, a + nv + 1, a + nv + 1, a + 1, a + nv + 2]
        P, N = grid.reshape(-1, 3), n.reshape(-1, 3)
        self.add(material, P, N, faces)
        if both:
            self.add(material, P, -N, np.array(faces).reshape(-1, 3)[:, ::-1].ravel())

    def bounds(self):
        all_points = np.concatenate([p for part in self.parts.values() for p in part[0]])
        return all_points.min(0), all_points.max(0)

    def save(self, path):
        binary, views, accessors, primitives, materials = bytearray(), [], [], [], []

        def push(array, target, kind, component, bounds=False):
            while len(binary) % 4:
                binary.append(0)
            views.append({"buffer": 0, "byteOffset": len(binary), "byteLength": array.nbytes, "target": target})
            binary.extend(array.tobytes())
            entry = {"bufferView": len(views) - 1, "componentType": component, "count": len(array) if array.ndim > 1 else array.size, "type": kind}
            if bounds:
                entry["min"], entry["max"] = array.min(0).tolist(), array.max(0).tolist()
            accessors.append(entry)
            return len(accessors) - 1

        for name, (P, N, F, _) in self.parts.items():
            p, n, f = np.concatenate(P).astype(np.float32), np.concatenate(N).astype(np.float32), np.concatenate(F)
            axis = np.abs(n).argmax(1)
            uv = np.where((axis == 0)[:, None], p[:, [2, 1]], np.where((axis == 1)[:, None], p[:, [0, 2]], p[:, [0, 1]])).astype(np.float32)
            color, rough, metal, alpha = MATERIALS[name]
            rgb = [int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
            linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
            material = {"name": name, "pbrMetallicRoughness": {"baseColorFactor": [*linear, alpha], "roughnessFactor": rough, "metallicFactor": metal}}
            if alpha < 1:
                material["alphaMode"] = "BLEND"
            if name == "lamp":
                material["emissiveFactor"] = [0.9, 0.78, 0.55]
            materials.append(material)
            index = f.astype(np.uint16) if len(p) < 65536 else f.astype(np.uint32)
            primitives.append({
                "attributes": {"POSITION": push(p, 34962, "VEC3", 5126, True), "NORMAL": push(n, 34962, "VEC3", 5126), "TEXCOORD_0": push(uv, 34962, "VEC2", 5126)},
                "indices": push(index, 34963, "SCALAR", 5123 if index.dtype == np.uint16 else 5125),
                "material": len(materials) - 1,
            })
        gltf = {
            "asset": {"version": "2.0", "generator": "Kitchen Studio"}, "scene": 0, "scenes": [{"nodes": list(range(len(primitives)))}],
            "nodes": [{"mesh": i, "name": materials[i]["name"]} for i in range(len(primitives))],
            "meshes": [{"primitives": [p]} for p in primitives],
            "materials": materials, "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(binary)}],
        }
        text = json.dumps(gltf, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        binary += b"\0" * (-len(binary) % 4)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(binary)) + struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(binary), 0x004E4942) + bytes(binary))


def legs(m, material, w, d, height, inset=0.06, radius=0.018, z=0.0):
    for x in (-1, 1):
        for s in (-1, 1):
            m.cylinder(material, radius * 0.7, height, (x * (w / 2 - inset), 0, z + s * (d / 2 - inset)), top=radius)


def bed(width):
    m = Model()
    L, w = 2.02, width
    m.box("fabric", (w + 0.12, 0.26, L + 0.06), (0, 0.06, 0.03), 0.03)
    m.box("fabric", (w + 0.16, 1.02, 0.11), (0, 0.06, -L / 2 - 0.02), 0.045)
    for x in (-1, 1):
        m.box("metal", (0.06, 0.06, 0.06), (x * (w / 2 - 0.1), 0, L / 2 - 0.1), 0.005)
        m.box("metal", (0.06, 0.06, 0.06), (x * (w / 2 - 0.1), 0, -L / 2 + 0.1), 0.005)
    m.box("linen", (w - 0.02, 0.2, L - 0.06), (0, 0.3, 0.04), 0.06)
    m.box("linen", (w + 0.1, 0.16, 1.36), (0, 0.395, 0.36), 0.07)
    m.box("accent", (w + 0.12, 0.175, 0.5), (0, 0.39, 0.72), 0.07)
    count = 2 if width >= 1.2 else 1
    pw = min(0.68, (w - 0.1) / count)
    for i in range(count):
        x = (i - (count - 1) / 2) * (pw + 0.04)
        m.box("linen", (pw, 0.15, 0.44), (x, 0.47, -L / 2 + 0.3), 0.07, tilt=0.28)
        m.box("accent", (pw * 0.62, 0.12, 0.3), (x, 0.52, -L / 2 + 0.46), 0.055, tilt=0.5)
    return m


def sofa(width, seats, chaise=0.0):
    m = Model()
    d = 0.95
    arm = 0.2
    m.box("fabric", (width, 0.24, d - 0.04), (0, 0.09, 0), 0.04)
    m.box("fabric", (width, 0.5, 0.24), (0, 0.2, -d / 2 + 0.12), 0.07)
    for x in (-1, 1):
        if not (chaise and x > 0):
            m.box("fabric", (arm, 0.5, d), (x * (width / 2 - arm / 2), 0.1, 0), 0.07)
    inner = width - arm * (1 if chaise else 2)
    left = -width / 2 + arm
    cushion = inner / seats
    for i in range(seats):
        x = left + cushion * (i + 0.5)
        long = chaise and i == seats - 1
        depth = 0.68 + (chaise if long else 0)
        m.box("fabric", (cushion - 0.012, 0.18, depth), (x, 0.31, 0.13 + (chaise / 2 if long else 0)), 0.06)
        if long:
            m.box("fabric", (cushion, 0.24, chaise + 0.1), (x, 0.09, d / 2 + chaise / 2 - 0.06), 0.04)
        m.box("fabric", (cushion - 0.03, 0.42, 0.2), (x, 0.45, -0.19), 0.09, tilt=-0.2)
    m.box("accent", (0.44, 0.4, 0.14), (left + 0.26, 0.5, 0.0), 0.065, turn=0.25, tilt=-0.35)
    m.box("linen", (0.44, 0.4, 0.14), (left + inner - 0.3, 0.5, 0.0), 0.065, turn=-0.2, tilt=-0.35)
    for x in (-1, 1):
        for z in (-d / 2 + 0.08, d / 2 - 0.08 + (chaise if x > 0 else 0)):
            m.box("wood-dark", (0.05, 0.1, 0.05), (x * (width / 2 - 0.1), 0, z), 0.004)
    return m


def armchair():
    m = Model()
    m.box("fabric-dark", (0.8, 0.2, 0.78), (0, 0.18, 0), 0.05)
    m.box("fabric-dark", (0.8, 0.5, 0.2), (0, 0.3, -0.3), 0.08, tilt=-0.12)
    for x in (-1, 1):
        m.box("fabric-dark", (0.14, 0.4, 0.74), (x * 0.36, 0.2, 0.02), 0.06)
    m.box("fabric-dark", (0.56, 0.15, 0.6), (0, 0.34, 0.06), 0.06)
    legs(m, "wood", 0.74, 0.74, 0.2)
    return m


def table(w, d, h=0.75, top="wood", leg="metal"):
    m = Model()
    m.box(top, (w, 0.032, d), (0, h - 0.032, 0), 0.008)
    for x in (-1, 1):
        for z in (-1, 1):
            m.box(leg, (0.05, h - 0.032, 0.05), (x * (w / 2 - 0.07), 0, z * (d / 2 - 0.07)), 0.004)
    for z in (-1, 1):
        m.box(leg, (w - 0.2, 0.05, 0.02), (0, h - 0.085, z * (d / 2 - 0.08)), 0.003)
    return m


def chair():
    m = Model()
    m.box("fabric-dark", (0.45, 0.07, 0.44), (0, 0.43, 0.01), 0.03)
    m.box("fabric-dark", (0.43, 0.36, 0.05), (0, 0.52, -0.21), 0.024, tilt=-0.12)
    for x in (-1, 1):
        m.box("metal", (0.022, 0.46, 0.022), (x * 0.19, 0, 0.19), 0.003)
        m.box("metal", (0.022, 0.86, 0.022), (x * 0.19, 0, -0.2), 0.003)
    return m


def office_chair():
    m = Model()
    for k in range(5):
        t = 2 * math.pi * k / 5
        m.box("metal", (0.05, 0.035, 0.3), (0.15 * math.sin(t), 0.06, 0.15 * math.cos(t)), 0.012, turn=t)
        m.cylinder("rubber", 0.028, 0.04, (0.29 * math.sin(t) - 0.02, 0.028, 0.29 * math.cos(t)), axis="x", segments=14)
    m.cylinder("chrome", 0.025, 0.36, (0, 0.08, 0))
    m.box("fabric-dark", (0.5, 0.09, 0.5), (0, 0.44, 0.02), 0.04)
    m.box("fabric-dark", (0.46, 0.6, 0.07), (0, 0.56, -0.25), 0.03, tilt=-0.1)
    for x in (-1, 1):
        m.box("rubber", (0.06, 0.03, 0.26), (x * 0.29, 0.66, 0.0), 0.012)
        m.box("metal", (0.02, 0.2, 0.04), (x * 0.29, 0.47, 0.0), 0.004)
    return m


def nightstand():
    m = Model()
    m.box("wood", (0.46, 0.36, 0.4), (0, 0.12, 0), 0.006)
    for y in (0.135, 0.31):
        m.box("paint", (0.43, 0.15 if y < 0.2 else 0.15, 0.016), (0, y, 0.2), 0.004)
        m.box("metal", (0.12, 0.012, 0.016), (0, y + 0.11, 0.21), 0.003)
    legs(m, "wood-dark", 0.46, 0.4, 0.12)
    return m


def tv():
    m = Model()
    m.box("screen", (1.45, 0.83, 0.035), (0, 0.62, 0), 0.006)
    m.box("metal", (0.4, 0.3, 0.03), (0, 0.88, -0.03), 0.003)
    return m


def rug(w, d):
    m = Model()
    m.box("rug-edge", (w, 0.01, d), (0, 0, 0), 0.004)
    m.box("rug", (w - 0.16, 0.013, d - 0.16), (0, 0, 0), 0.004)
    return m


def curtains(width, height=2.5):
    m = Model()
    for side in (-1, 1):
        panel = width * 0.26
        center = side * (width / 2 - panel / 2)
        m.sheet("curtain", lambda u, v: (center + (u - 0.5) * panel * (1 - 0.12 * math.sin(math.pi * v)), v * height, 0.035 * math.sin(u * 2 * math.pi * 6) * (0.6 + 0.4 * (1 - v))), 72, 10)
    m.cylinder("metal", 0.012, width + 0.1, (-width / 2 - 0.05, height + 0.01, 0), axis="x")
    return m


def floor_lamp():
    m = Model()
    m.cylinder("metal", 0.15, 0.02, (0, 0, 0), segments=32)
    m.cylinder("metal", 0.012, 1.36, (0, 0.02, 0))
    m.lathe("lamp", [(0.2, 1.3), (0.14, 1.6), (0.135, 1.6), (0.195, 1.3)], segments=40)
    return m


def table_lamp():
    m = Model()
    m.lathe("ceramic", [(0.0, 0.0), (0.07, 0.0), (0.09, 0.06), (0.075, 0.14), (0.03, 0.2), (0.015, 0.24)])
    m.lathe("lamp", [(0.15, 0.22), (0.1, 0.42), (0.097, 0.42), (0.147, 0.22)], segments=32)
    return m


def toilet():
    m = Model()
    m.box("ceramic", (0.38, 0.4, 0.17), (0, 0.4, -0.24), 0.03)
    m.box("ceramic", (0.39, 0.03, 0.18), (0, 0.79, -0.24), 0.012)
    m.box("ceramic", (0.24, 0.4, 0.36), (0, 0, -0.1), 0.06)
    m.lathe("ceramic", [(0.0, 0.02), (0.1, 0.02), (0.13, 0.12), (0.17, 0.28), (0.185, 0.37), (0.185, 0.4), (0.15, 0.4), (0.12, 0.33), (0.0, 0.24)], (0, 0, 0.1), (1, 1.32))
    m.lathe("plastic", [(0.0, 0.43), (0.16, 0.43), (0.19, 0.422), (0.19, 0.405), (0.14, 0.405)], (0, 0, 0.1), (1, 1.32))
    m.cylinder("chrome", 0.025, 0.008, (0, 0.82, -0.24))
    return m


def bathtub():
    m = Model()
    L, W, H = 1.7, 0.75, 0.58
    m.box("ceramic", (L, H - 0.04, 0.06), (0, 0, W / 2 - 0.03), 0.02)
    m.box("ceramic", (L, H - 0.04, 0.06), (0, 0, -W / 2 + 0.03), 0.02)
    for x in (-1, 1):
        m.box("ceramic", (0.06, H - 0.04, W - 0.02), (x * (L / 2 - 0.03), 0, 0), 0.02)
    for z in (-1, 1):
        m.box("ceramic", (L, 0.05, 0.1), (0, H - 0.05, z * (W / 2 - 0.05)), 0.022)
    for x in (-1, 1):
        m.box("ceramic", (0.16, 0.05, W), (x * (L / 2 - 0.08), H - 0.05, 0), 0.022)

    def basin(u, v):
        t = u * 2 * math.pi
        k = 1 - v
        rx, rz = (L / 2 - 0.14) * (0.72 + 0.28 * v ** 0.5), (W / 2 - 0.09) * (0.66 + 0.34 * v ** 0.5)
        n = 4
        c, s = math.cos(t), math.sin(t)
        return (rx * math.copysign(abs(c) ** (2 / n), c), 0.14 + (H - 0.16) * v, rz * math.copysign(abs(s) ** (2 / n), s))

    m.sheet("ceramic", basin, 64, 12)
    m.box("ceramic", (1.02, 0.02, 0.4), (0, 0.125, 0), 0.008)
    m.cylinder("chrome", 0.016, 0.16, (0.0, H, -W / 2 + 0.06))
    m.box("chrome", (0.03, 0.02, 0.14), (0, H + 0.13, -W / 2 + 0.13), 0.008)
    m.cylinder("chrome", 0.03, 0.006, (0.4, 0.145, 0))
    return m


def shower():
    m = Model()
    W = 0.9
    m.box("ceramic", (W, 0.06, W), (0, 0, 0), 0.02)
    m.cylinder("chrome", 0.045, 0.004, (0, 0.06, 0))
    m.box("glass", (W - 0.02, 1.9, 0.008), (0, 0.06, W / 2 - 0.012), 0)
    m.box("glass", (0.008, 1.9, W - 0.02), (W / 2 - 0.012, 0.06, 0), 0)
    for x, z in ((W / 2 - 0.012, W / 2 - 0.012), (-W / 2 + 0.012, W / 2 - 0.012), (W / 2 - 0.012, -W / 2 + 0.012)):
        m.box("chrome", (0.02, 1.92, 0.02), (x, 0.06, z), 0.002)
    m.box("chrome", (W, 0.02, 0.02), (0, 1.96, W / 2 - 0.012), 0.002)
    m.box("chrome", (0.02, 0.02, W), (W / 2 - 0.012, 1.96, 0), 0.002)
    m.box("chrome", (0.02, 0.25, 0.02), (0.12, 1.0, W / 2 + 0.01), 0.006)
    m.cylinder("chrome", 0.01, 1.2, (-W / 2 + 0.05, 0.9, -W / 2 + 0.2))
    m.cylinder("chrome", 0.01, 0.22, (-W / 2 + 0.05, 2.1, -W / 2 + 0.2), axis="x")
    m.cylinder("chrome", 0.11, 0.012, (-W / 2 + 0.27, 2.08, -W / 2 + 0.2), segments=32)
    m.box("chrome", (0.05, 0.1, 0.2), (-W / 2 + 0.03, 1.0, -W / 2 + 0.2), 0.01)
    return m


def washer():
    m = Model()
    m.box("paint", (0.6, 0.85, 0.55), (0, 0, 0), 0.012)
    m.box("plastic", (0.58, 0.11, 0.012), (0, 0.72, 0.278), 0.004)
    m.cylinder("chrome", 0.2, 0.02, (0, 0.4, 0.295), axis="z", segments=40)
    m.cylinder("screen", 0.155, 0.012, (0, 0.4, 0.3), axis="z", segments=40)
    m.cylinder("chrome", 0.03, 0.03, (0.14, 0.775, 0.31), axis="z")
    m.box("screen", (0.14, 0.05, 0.006), (-0.02, 0.75, 0.284), 0.002)
    return m


def mirror(w, h, low):
    m = Model()
    m.box("metal", (w, h, 0.02), (0, low, -0.005), 0.006)
    m.box("mirror", (w - 0.03, h - 0.03, 0.006), (0, low + 0.015, 0.008), 0.002)
    return m


def towel_rail():
    m = Model()
    for x in (-1, 1):
        m.cylinder("chrome", 0.016, 0.8, (x * 0.24, 0.8, 0))
    for k in range(9):
        m.cylinder("chrome", 0.01, 0.48, (-0.24, 0.84 + k * 0.09, 0.005), axis="x", segments=14)
    m.box("linen", (0.4, 0.42, 0.04), (0, 1.0, 0.02), 0.018)
    return m


def radiator(w):
    m = Model()
    m.box("paint", (w, 0.5, 0.06), (0, 0.12, 0), 0.012)
    count = int(w / 0.055)
    for k in range(count):
        m.box("paint", (0.03, 0.44, 0.012), (-w / 2 + 0.04 + k * (w - 0.08) / (count - 1), 0.15, 0.034), 0.005)
    for x in (-1, 1):
        m.box("paint", (0.03, 0.12, 0.04), (x * (w / 2 - 0.1), 0, 0), 0.004)
    return m


def air_conditioner():
    m = Model()
    m.box("plastic", (0.86, 0.29, 0.2), (0, 2.15, 0), 0.04)
    m.box("paint", (0.78, 0.03, 0.02), (0, 2.17, 0.095), 0.006)
    return m


def bench():
    m = Model()
    m.box("fabric", (1.0, 0.1, 0.38), (0, 0.38, 0), 0.04)
    m.box("wood", (1.0, 0.03, 0.38), (0, 0.35, 0), 0.004)
    m.box("wood", (0.94, 0.02, 0.34), (0, 0.16, 0), 0.004)
    for x in (-1, 1):
        m.box("wood", (0.03, 0.36, 0.38), (x * 0.485, 0, 0), 0.004)
    return m


def coat_rack():
    m = Model()
    m.box("wood", (0.9, 1.1, 0.02), (0, 0.85, -0.01), 0.004)
    for k in range(5):
        m.box("metal", (0.02, 0.03, 0.07), (-0.36 + k * 0.18, 1.62, 0.03), 0.006)
    m.box("wood-dark", (0.9, 0.025, 0.24), (0, 1.94, 0.11), 0.004)
    return m


def art(w, h):
    m = Model()
    m.box("wood-dark", (w, h, 0.025), (0, 1.15, 0), 0.004)
    m.box("linen", (w - 0.04, h - 0.04, 0.008), (0, 1.17, 0.012), 0.001)
    m.box("art", (w * 0.5, h * 0.42, 0.006), (-w * 0.08, 1.15 + h * 0.2, 0.017), 0.001)
    m.cylinder("accent", w * 0.14, 0.006, (w * 0.14, 1.15 + h * 0.68, 0.02), axis="z", segments=36)
    return m


def coffee_table():
    m = Model()
    m.lathe("wood", [(0.0, 0.36), (0.42, 0.36), (0.425, 0.365), (0.425, 0.385), (0.42, 0.39), (0.0, 0.39)], segments=56)
    for k in range(3):
        t = 2 * math.pi * k / 3 + 0.5
        m.cylinder("metal", 0.012, 0.36, (0.3 * math.cos(t), 0, 0.3 * math.sin(t)), top=0.016)
    m.lathe("wood-dark", [(0.0, 0.12), (0.28, 0.12), (0.28, 0.14), (0.0, 0.14)], segments=40)
    return m


def floor_plant():
    m = Model()
    m.lathe("paint", [(0.0, 0.0), (0.14, 0.0), (0.18, 0.3), (0.17, 0.32), (0.15, 0.3), (0.0, 0.29)])
    rng = np.random.default_rng(7)
    for k in range(22):
        t = k * 2.4
        tall = 0.55 + 0.75 * rng.random()
        spread = 0.16 + 0.26 * rng.random()
        width = 0.05 + 0.03 * rng.random()

        def leaf(u, v, t=t, tall=tall, spread=spread, width=width):
            across = (u - 0.5) * 2 * width * math.sin(math.pi * min(1, v * 0.96 + 0.02)) ** 0.7
            out = spread * v ** 1.6
            y = 0.28 + tall * v - 0.28 * v ** 4
            return (out * math.cos(t) - across * math.sin(t), y - abs(u - 0.5) * 0.03, out * math.sin(t) + across * math.cos(t))

        m.sheet("leaf", leaf, 4, 10)
    return m


MATERIALS["leaf"] = ("#4f7a46", 0.7, 0, 1)

# id: (model, category, surface height or None, names en/ru/kk/zh)
ITEMS = {
    "bed-160": (bed(1.6), "furniture", None, "Double bed 160", "Кровать 160", "Төсек 160", "双人床 160"),
    "bed-140": (bed(1.4), "furniture", None, "Bed 140", "Кровать 140", "Төсек 140", "双人床 140"),
    "bed-90": (bed(0.9), "furniture", None, "Single bed 90", "Кровать 90", "Төсек 90", "单人床 90"),
    "nightstand": (nightstand(), "furniture", 0.48, "Nightstand", "Тумба прикроватная", "Төсек тумбасы", "床头柜"),
    "sofa-3": (sofa(2.2, 2), "furniture", None, "Sofa 220", "Диван 220", "Диван 220", "沙发 220"),
    "sofa-2": (sofa(1.7, 2), "furniture", None, "Sofa 170", "Диван 170", "Диван 170", "沙发 170"),
    "sofa-corner": (sofa(2.7, 3, 0.75), "furniture", None, "Corner sofa 270", "Угловой диван 270", "Бұрыштық диван 270", "转角沙发 270"),
    "armchair": (armchair(), "furniture", None, "Armchair", "Кресло", "Кресло", "单人沙发"),
    "coffee-table": (coffee_table(), "furniture", 0.39, "Round coffee table", "Журнальный столик", "Журнал үстелі", "圆茶几"),
    "dining-table-140": (table(1.4, 0.8), "furniture", 0.75, "Dining table 140", "Обеденный стол 140", "Ас үстелі 140", "餐桌 140"),
    "dining-table-180": (table(1.8, 0.9), "furniture", 0.75, "Dining table 180", "Обеденный стол 180", "Ас үстелі 180", "餐桌 180"),
    "dining-table-90": (table(0.9, 0.7), "furniture", 0.75, "Dining table 90", "Обеденный стол 90", "Ас үстелі 90", "小餐桌 90"),
    "chair": (chair(), "furniture", None, "Dining chair", "Стул", "Орындық", "餐椅"),
    "desk-120": (table(1.2, 0.6), "furniture", 0.75, "Desk 120", "Письменный стол 120", "Жазу үстелі 120", "书桌 120"),
    "office-chair": (office_chair(), "furniture", None, "Office chair", "Рабочее кресло", "Кеңсе креслосы", "办公椅"),
    "bench": (bench(), "furniture", None, "Hallway bench", "Банкетка", "Дәліз орындығы", "换鞋凳"),
    "coat-rack": (coat_rack(), "furniture", None, "Coat rack", "Вешалка", "Ілгіш", "挂衣架"),
    "rug-300": (rug(3.0, 2.0), "furniture", None, "Rug 300×200", "Ковёр 300×200", "Кілем 300×200", "地毯 300×200"),
    "rug-200": (rug(2.0, 1.4), "furniture", None, "Rug 200×140", "Ковёр 200×140", "Кілем 200×140", "地毯 200×140"),
    "curtains-200": (curtains(2.0), "furniture", None, "Curtains 200", "Шторы 200", "Перде 200", "窗帘 200"),
    "curtains-260": (curtains(2.6), "furniture", None, "Curtains 260", "Шторы 260", "Перде 260", "窗帘 260"),
    "floor-plant": (floor_plant(), "furniture", None, "Floor plant", "Растение напольное", "Еден өсімдігі", "落地绿植"),
    "art-80": (art(0.8, 0.6), "furniture", None, "Picture 80×60", "Картина 80×60", "Сурет 80×60", "装饰画 80×60"),
    "mirror-full": (mirror(0.55, 1.6, 0.3), "furniture", None, "Full-length mirror", "Зеркало в рост", "Үлкен айна", "全身镜"),
    "tv-65": (tv(), "appliance", None, "Wall TV 65″", "Телевизор 65″", "Теледидар 65″", "壁挂电视 65 寸"),
    "floor-lamp": (floor_lamp(), "appliance", None, "Floor lamp", "Торшер", "Торшер", "落地灯"),
    "table-lamp": (table_lamp(), "appliance", None, "Table lamp", "Настольная лампа", "Үстел шамы", "台灯"),
    "air-conditioner": (air_conditioner(), "appliance", None, "Air conditioner", "Кондиционер", "Кондиционер", "空调"),
    "radiator-100": (radiator(1.0), "appliance", None, "Radiator 100", "Радиатор 100", "Радиатор 100", "暖气片 100"),
    "washer": (washer(), "bathroom", 0.85, "Washing machine", "Стиральная машина", "Кір жуғыш машина", "洗衣机"),
    "toilet": (toilet(), "bathroom", None, "Toilet", "Унитаз", "Унитаз", "马桶"),
    "bathtub-170": (bathtub(), "bathroom", None, "Bathtub 170", "Ванна 170", "Ванна 170", "浴缸 170"),
    "shower-90": (shower(), "bathroom", None, "Shower 90", "Душевая 90", "Душ 90", "淋浴房 90"),
    "mirror-bath": (mirror(0.8, 0.75, 1.1), "bathroom", None, "Bathroom mirror", "Зеркало для ванной", "Ванна айнасы", "浴室镜"),
    "towel-rail": (towel_rail(), "bathroom", None, "Towel rail", "Полотенцесушитель", "Сүлгі кептіргіш", "毛巾架"),
}


def main():
    catalog = []
    for slug, (model, category, surface, en, ru, kk, zh) in ITEMS.items():
        low, high = model.bounds()
        # Centred on the floor, whatever the parts were drawn around.
        shift = np.array([(low[0] + high[0]) / 2, 0, (low[2] + high[2]) / 2], dtype=np.float32)
        for P, _, _, _ in model.parts.values():
            for i in range(len(P)):
                P[i] = P[i] - shift
        path = OUT / slug / "model.glb"
        model.save(path)
        size = high - low
        entry = {
            "id": f"ks-{slug}", "category": category, "name": en, "names": {"ru": ru, "kk": kk, "zh": zh},
            "tags": slug.split("-"), "thumbnail": f"/items/ks/{slug}/thumbnail.webp", "src": f"/items/ks/{slug}/model.glb",
            "dimensions": [round(float(size[0]), 4), round(float(high[1]), 4), round(float(size[2]), 4)], "offset": [0, 0, 0],
        }
        if surface:
            entry["surface"] = {"height": surface}
        catalog.append(entry)
        print(f"{slug:18} {path.stat().st_size // 1000:4} KB  {entry['dimensions']}")
    CATALOG.write_text(json.dumps(catalog, ensure_ascii=False, indent=1) + "\n")


if __name__ == "__main__":
    main()
