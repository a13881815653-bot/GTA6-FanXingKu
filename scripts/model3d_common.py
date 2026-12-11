"""Validation for self-contained, explicitly authorized glTF Binary v2 assets.

This parser accepts a bounded subset of standard GLB 2.0 files. It never
decodes a publisher's proprietary resource format or retrieves remote data.
"""
from __future__ import annotations

import base64
import hashlib
import json
import re
import struct
from pathlib import Path

FORMAT = "fanxing-model3d-v1"
MAX_BYTES = 45 * 1024 * 1024
MAX_ACCESSORS = 8000000
PATH_PATTERN = re.compile(r"assets/model3d/models/([a-f0-9]{64})\.glb")
SLUG_PATTERN = re.compile(r"[a-z0-9][a-z0-9-]*")
COMPONENTS = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
SHAPES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}
# Supported standard material/geometry features, with no decoder or network dependencies.
EXTENSIONS = {
    "KHR_materials_unlit", "KHR_materials_clearcoat", "KHR_materials_transmission",
    "KHR_materials_ior", "KHR_materials_specular", "KHR_materials_sheen",
    "KHR_materials_volume", "KHR_materials_emissive_strength",
    "KHR_materials_iridescence", "KHR_materials_anisotropy",
    "KHR_materials_variants", "KHR_texture_transform", "KHR_mesh_quantization",
    "KHR_lights_punctual", "EXT_texture_webp"
}
DATA_IMAGE = re.compile(r"data:(image/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)")
SHARED_IMAGE = re.compile(r"\.\./\.\./shared/textures/([a-f0-9]{16}(?:_lit)?\.webp)")

def require(condition, message):
    if not condition:
        raise ValueError(message)

def integer(x):
    return isinstance(x, int) and not isinstance(x, bool)

def sequence(obj, key):
    value = obj.get(key, [])
    require(isinstance(value, list), f"{key} must be an array")
    return value

def index(x, items, label):
    require(integer(x) and 0 <= x < len(items), f"invalid {label} reference")
    return items[x]

def digest(data):
    return hashlib.sha256(data).hexdigest()

def image_signature(data, mime):
    if mime == "image/png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if mime == "image/jpeg":
        return data.startswith(b"\xff\xd8\xff")
    if mime == "image/webp":
        return data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return False

def read_glb(path: Path):
    require(path.is_file() and path.suffix.lower() == ".glb", "expected a local .glb file")
    size = path.stat().st_size
    require(20 < size <= MAX_BYTES, f"GLB must be between 21 bytes and {MAX_BYTES} bytes")
    data = path.read_bytes()
    require(len(data) == size, "file changed during validation")
    return validate_glb_bytes(data)

def validate_glb_bytes(data: bytes, shared_textures: set[str] | None = None, shared_pattern=SHARED_IMAGE):
    """Validate standard GLB bytes. Optional dependencies are restricted to
    the explicitly provided shared WebP filename set, never arbitrary URLs.
    The existing self-contained importer retains its strict default.
    """
    size = len(data)
    require(20 < size <= MAX_BYTES, f"GLB must be between 21 bytes and {MAX_BYTES} bytes")
    magic, version, total = struct.unpack_from("<4sII", data)
    require(magic == b"glTF" and version == 2 and total == len(data),
            "not a complete, standard GLB v2 container")
    offset, chunks = 12, []
    while offset < len(data):
        require(offset + 8 <= len(data), "truncated GLB chunk header")
        length, kind = struct.unpack_from("<I4s", data, offset)
        offset += 8
        require(length % 4 == 0 and offset + length <= len(data), "invalid GLB chunk length")
        chunks.append((kind, data[offset:offset + length]))
        offset += length
    require(len(chunks) == 2 and chunks[0][0] == b"JSON" and chunks[1][0] == b"BIN\x00",
            "only a self-contained JSON + BIN GLB is supported")
    try:
        doc = json.loads(chunks[0][1].decode("utf-8").rstrip(" \t\r\n"))
    except (UnicodeError, json.JSONDecodeError) as error:
        raise ValueError("invalid GLB JSON") from error
    require(isinstance(doc, dict), "invalid glTF document")
    asset = doc.get("asset")
    require(isinstance(asset, dict) and asset.get("version") == "2.0", "glTF asset.version must be 2.0")
    required = sequence(doc, "extensionsRequired")
    used = sequence(doc, "extensionsUsed")
    for name in required + used:
        require(isinstance(name, str) and name in EXTENSIONS, f"unsupported extension: {name}; export without optional decoders")
    require(set(required) <= set(used), "extensionsRequired must be declared in extensionsUsed")

    # Shared references are permitted only in the top-level images array
    # and only for an explicitly enumerated, safe filename. No other URI
    # fields can resolve outside an authorized delivery directory.
    images = sequence(doc, "images")
    image_objects = {id(i) for i in images if isinstance(i, dict)}
    dependencies = set()
    def shared_name(value):
        match = shared_pattern.fullmatch(value) if isinstance(value, str) else None
        return match[1] if match and shared_textures is not None and match[1] in shared_textures else None
    def no_external_uris(value):
        if isinstance(value, dict):
            for k, v in value.items():
                if k == "uri":
                    name = shared_name(v) if id(value) in image_objects else None
                    require(isinstance(v, str) and (DATA_IMAGE.fullmatch(v) or name), "external or unsupported URI in GLB")
                    if name:dependencies.add(name)
                elif k == "extensions":
                    require(isinstance(v, dict) and set(v) <= set(used), "undeclared extension in GLB")
                    for child in v.values():
                        no_external_uris(child)
                elif k != "extras":
                    no_external_uris(v)
        elif isinstance(value, list):
            for v in value:
                no_external_uris(v)
    no_external_uris(doc)
    bin_data = chunks[1][1]
    buffers = sequence(doc, "buffers")
    require(len(buffers) == 1 and isinstance(buffers[0], dict) and "uri" not in buffers[0],
            "expected one embedded binary buffer")
    byte_length = buffers[0].get("byteLength")
    require(integer(byte_length) and 0 < byte_length <= len(bin_data) <= byte_length + 3,
            "binary buffer length is inconsistent")
    views = sequence(doc, "bufferViews")
    for v in views:
        require(isinstance(v, dict), "invalid bufferView")
        off, length = v.get("byteOffset", 0), v.get("byteLength")
        require(v.get("buffer") == 0 and integer(off) and integer(length) and off >= 0 and length > 0
                and off + length <= byte_length, "bufferView exceeds embedded buffer")
        stride = v.get("byteStride")
        require(stride is None or (integer(stride) and 4 <= stride <= 252 and stride % 4 == 0),
                "invalid bufferView stride")

    for img in sequence(doc, "images"):
        require(isinstance(img, dict), "invalid embedded image")
        if "uri" in img:
            if shared_name(img["uri"]):
                require("bufferView" not in img and img.get("mimeType","image/webp")=="image/webp", "invalid shared image URI")
                continue
            match = DATA_IMAGE.fullmatch(img["uri"])
            require(match is not None and "bufferView" not in img, "unsupported embedded image URI")
            mime = match[1]
            try:
                content = base64.b64decode(match[2], validate=True)
            except Exception as error:
                raise ValueError("invalid embedded image base64") from error
        else:
            v = index(img.get("bufferView"), views, "image bufferView")
            off = v.get("byteOffset", 0)
            content = bin_data[off:off + v["byteLength"]]
            mime = img.get("mimeType", "")
        require(image_signature(content, mime), f"unsupported embedded image type: {mime}")

    accessors = sequence(doc, "accessors")
    accessor_count = 0
    for a in accessors:
        require(isinstance(a, dict), "invalid accessor")
        require("sparse" not in a, "sparse accessors are unsupported; export a standard dense GLB")
        count, component, typ = a.get("count"), a.get("componentType"), a.get("type")
        require(integer(count) and 0 < count <= MAX_ACCESSORS and integer(component) and component in COMPONENTS and isinstance(typ, str) and typ in SHAPES,
                "invalid or oversized accessor")
        accessor_count += count
        v = index(a.get("bufferView"), views, "accessor bufferView")
        off = a.get("byteOffset", 0)
        element = COMPONENTS[component] * SHAPES[typ]
        # Matrix columns are padded to a multiple of four bytes.
        if typ in ("MAT2", "MAT3", "MAT4"):
            dimension = int(typ[-1])
            element = ((dimension * COMPONENTS[component] + 3) // 4) * 4 * dimension
        stride = v.get("byteStride", element)
        require(integer(off) and off >= 0 and stride >= element and
                off + (count - 1) * stride + element <= v["byteLength"], "accessor exceeds bufferView bounds")
    require(accessor_count <= MAX_ACCESSORS, "combined glTF accessor counts exceed viewer safety limit")

    meshes = sequence(doc, "meshes")
    require(bool(meshes), "GLB contains no mesh")
    for mesh in meshes:
        require(isinstance(mesh, dict), "invalid mesh")
        primitives = sequence(mesh, "primitives")
        require(bool(primitives), "empty mesh")
        for primitive in primitives:
            require(isinstance(primitive, dict), "invalid mesh primitive")
            attrs = primitive.get("attributes")
            require(isinstance(attrs, dict) and "POSITION" in attrs, "mesh has no position accessor")
            position = index(attrs["POSITION"], accessors, "POSITION accessor")
            require(position["type"] == "VEC3", "POSITION accessor must have VEC3 values")
            for ref in attrs.values():
                index(ref, accessors, "mesh attribute accessor")
            if "indices" in primitive:
                a = index(primitive["indices"], accessors, "index accessor")
                require(a["type"] == "SCALAR" and a["componentType"] in (5121, 5123, 5125),
                        "invalid mesh index accessor")
    scenes, nodes = sequence(doc, "scenes"), sequence(doc, "nodes")
    require(bool(scenes) and bool(nodes), "GLB must contain a scene and nodes")
    scene = index(doc.get("scene", 0), scenes, "default scene")
    require(isinstance(scene, dict), "invalid scene")
    roots = sequence(scene, "nodes")
    require(bool(roots), "default scene has no objects")
    # A GLB scene graph is a forest; reject cycles or repeated children rather
    # than handing recursive or multiply-parented trees to the GPU loader.
    incoming = set()
    for parent in nodes:
        require(isinstance(parent, dict), "invalid node")
        for child in sequence(parent, "children"):
            index(child, nodes, "child node")
            require(child not in incoming, "scene node has multiple parents")
            incoming.add(child)
    found, seen, visiting = False, set(), set()
    stack = [(ref, False) for ref in roots]
    while stack:
        ref, exiting = stack.pop()
        item = index(ref, nodes, "scene node")
        if exiting:
            visiting.remove(ref)
            seen.add(ref)
            continue
        require(ref not in visiting, "cyclic scene graph")
        require(ref not in seen, "scene node appears more than once")
        visiting.add(ref)
        if "mesh" in item:
            index(item["mesh"], meshes, "node mesh")
            found = True
        stack.append((ref, True))
        stack.extend((child, False) for child in sequence(item, "children"))
    require(found, "default scene has no renderable mesh")
    return {"sha256": digest(data), "bytes": size, "meshCount": len(meshes), "sharedTextures": sorted(dependencies)}

def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))

def catalog_vehicle(root: Path, slug: str):
    require(isinstance(slug, str) and SLUG_PATTERN.fullmatch(slug), "invalid vehicle slug")
    path = root / "data" / "vehicles" / (slug + ".json")
    require(path.is_file(), f"unknown vehicle slug: {slug}")
    row = read_json(path)
    require(row.get("vehicle", {}).get("slug") == slug, f"vehicle metadata mismatch for {slug}")
    return row

def valid_provenance(value, label):
    require(isinstance(value, str) and 0 < len(value.strip()) <= 2000, f"missing/invalid {label}")
    return value.strip()

def read_manifest(root: Path):
    path = root / "data" / "model3d" / "manifest.json"
    data = read_json(path)
    require(data.get("format") == FORMAT and isinstance(data.get("entries"), dict), "invalid 3D manifest")
    return path, data

REMOTE_ROOT = re.compile(r"https://raw\.githubusercontent\.com/a13881815653-bot/GTA6-FanXingKu/([a-f0-9]{40})/")
MODEL_ID = re.compile(r"[a-z0-9_][a-z0-9_-]*")
TEXTURE_NAME = re.compile(r"[a-f0-9]{16}(?:_lit)?\.webp")

def verify_remote_manifest(root: Path, remote):
    """Verify an immutable model-assets branch registry without downloading
    every asset during each website build. Initial publication independently
    checks the Git tree/blob identities against audited original bytes.
    """
    require(isinstance(remote, dict), "invalid remote model registry")
    require(isinstance(remote.get("assetRoot"),str) and REMOTE_ROOT.fullmatch(remote["assetRoot"]),
            "model registry must point to an immutable commit in the project's own repository")
    valid_provenance(remote.get("source"), "remote model source")
    valid_provenance(remote.get("license"), "remote model license")
    models, textures, bindings = (remote.get(k) for k in ("models", "textures", "bindings"))
    require(all(isinstance(x,dict) for x in (models,textures,bindings)) and bool(models), "invalid remote model registry maps")
    def verify_asset(item, path, limit):
        require(isinstance(item,dict) and item.get("path")==path, "invalid model asset path")
        require(isinstance(item.get("sha256"),str) and re.fullmatch(r"[a-f0-9]{64}",item["sha256"]), "invalid asset hash")
        require(isinstance(item.get("gitBlob"),str) and re.fullmatch(r"[a-f0-9]{40}",item["gitBlob"]), "invalid Git blob identity")
        require(integer(item.get("bytes")) and 0<item["bytes"]<=limit, "asset is outside the supported size limit")
    for name,item in textures.items():
        require(TEXTURE_NAME.fullmatch(name), "invalid shared texture filename")
        verify_asset(item, "shared/textures/"+name, 32*1024*1024)
    for model_id,qualities in models.items():
        require(MODEL_ID.fullmatch(model_id) and isinstance(qualities,dict) and set(qualities)=={"lod","hi"},
                "every delivered model must provide both LOD and HI")
        for quality,item in qualities.items():
            verify_asset(item, f"models/{quality}/{model_id}.glb", MAX_BYTES)
            refs=item.get("textures")
            require(isinstance(refs,list) and all(isinstance(n,str) and n in textures for n in refs) and len(refs)==len(set(refs)),
                    f"missing or invalid shared texture dependencies: {model_id} {quality}")
    wheels=remote.get("wheels")
    if wheels is not None:
        import math
        components, mounts = wheels.get("components"), wheels.get("mounts")
        require(isinstance(components,dict) and isinstance(mounts,dict) and set(mounts)==set(models),"invalid wheel catalogue")
        for mid,row in components.items():
            require(re.fullmatch(r"(?:rim|tyre)_[a-z0-9_]+",mid),"invalid component ID")
            folder="rims" if mid.startswith("rim_") else "tyres"
            verify_asset(row,f"shared/{folder}/{mid}.glb",MAX_BYTES)
            require(all(n in textures for n in row["textures"]),"missing wheel texture")
            lo,hi=row["bounds"]
            require(len(lo)==len(hi)==3 and all(math.isfinite(x) and math.isfinite(y) and x<y for x,y in zip(lo,hi)),"invalid wheel mesh bounds")
        for mid,row in mounts.items():
            require(row["status"] in ("mounted","none","unconfigured"),"invalid wheel configuration")
            require(all(not row[k] or row[k] in components for k in ("rim","tyre")),"unknown wheel component")
            require(row["rim"]=="" or row["rim"].startswith("rim_"),"incorrect rim")
            require(row["tyre"]=="" or row["tyre"].startswith("tyre_"),"incorrect tyre")
            require((row["status"]=="mounted")==bool(row["mounts"] and (row["rim"] or row["tyre"])),"invalid assembly status")
            require(row["ratio"] is None or 0<row["ratio"]<=1.5,"invalid rim ratio")
            require(0<=row["wheelScale"]<10,"invalid wheel scale")
            for m in row["mounts"]:
                require(len(m["centre"])==3 and all(math.isfinite(x) for x in m["centre"]) and 0<m["radius"]<10 and 0<m["halfWidth"]<5 and m["side"] in ("L","R"),"invalid wheel mount")
    expected={}
    for fp in sorted((root/"data"/"vehicles").glob("*.json")):
        v=read_json(fp)
        model_id=(v.get("model3d") or {}).get("model")
        if model_id in models:expected[fp.stem]=model_id
    require(bindings==expected,"remote model bindings must match exact catalog model IDs")
    return len(bindings), sum(len(q) for q in models.values())

def verify_manifest(root: Path):
    _, manifest = read_manifest(root)
    unique = set()
    files = {}
    for slug, item in manifest["entries"].items():
        vehicle = catalog_vehicle(root, slug)
        require(isinstance(item, dict), "invalid manifest entry")
        path = item.get("path", "")
        match = PATH_PATTERN.fullmatch(path) if isinstance(path, str) else None
        require(match is not None and item.get("sha256") == match[1], f"invalid content address for {slug}")
        valid_provenance(item.get("source"), f"{slug} source")
        valid_provenance(item.get("license"), f"{slug} license")
        model_id = vehicle.get("model3d") or {}
        model_id = model_id.get("model")
        require(item.get("catalogModelId") == model_id, f"catalog model ID changed for {slug}")
        model_file = (root / path).resolve()
        require(model_file.is_relative_to(root.resolve()), f"model path escapes project for {slug}")
        if path not in files:
            files[path] = read_glb(model_file)
        actual = files[path]
        require(actual["sha256"] == item["sha256"] and actual["bytes"] == item.get("bytes"),
                f"model integrity mismatch for {slug}")
        unique.add(path)
    model_dir = root / "assets" / "model3d" / "models"
    if model_dir.exists():
        files_present = {f.relative_to(root).as_posix() for f in model_dir.glob("*.glb")}
        require(files_present == unique, "model directory contains unmapped or missing GLBs")
    remote=manifest.get("remote")
    remote_bindings,remote_assets=(0,0)
    if remote is not None:
        remote_bindings,remote_assets=verify_remote_manifest(root,remote)
        require(not (set(manifest["entries"]) & set(remote["bindings"])), "local and remote model bindings overlap")
    return len(manifest["entries"])+remote_bindings, len(unique)+remote_assets
