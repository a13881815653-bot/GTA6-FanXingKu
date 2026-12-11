#!/usr/bin/env python3
"""Import independently authorized standard GLB models by explicit vehicle slug.

Input JSON: {"source":"provenance", "license":"redistribution terms",
 "entries":{"vehicle-slug":{"file":"relative/path.glb"}}}
Each entry can override source/license. Use --apply to perform the import;
without it, validates only. All assets must be self-contained GLB v2 files.
This does not obtain or decode models from external protected resources.
"""
import argparse
import json
import shutil
import tempfile
from pathlib import Path
from model3d_common import (
    catalog_vehicle, read_glb, read_json, read_manifest, require,
    valid_provenance, verify_manifest
)

ROOT = Path(__file__).resolve().parents[1]

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("export", type=Path, help="local authorization and model mapping JSON")
    p.add_argument("--root", type=Path, default=ROOT, help="project root (default: this repository)")
    p.add_argument("--apply", action="store_true", help="write validated assets and manifest")
    args = p.parse_args()
    root = args.root.resolve()
    manifest_path, manifest = read_manifest(root)
    verify_manifest(root)
    export_path = args.export.resolve(strict=True)
    export = read_json(export_path)
    require(isinstance(export, dict) and isinstance(export.get("entries"), dict), "invalid export entries")
    planned = {}
    for slug, row in export["entries"].items():
        vehicle = catalog_vehicle(root, slug)
        require(isinstance(row, dict), "each export entry must be an object")
        source = valid_provenance(row.get("source", export.get("source")), f"{slug} source")
        license_ = valid_provenance(row.get("license", export.get("license")), f"{slug} license")
        file = row.get("file")
        require(isinstance(file, str) and file and not Path(file).is_absolute(), f"{slug} requires a local relative file")
        path = (export_path.parent / file).resolve(strict=True)
        require(path.is_relative_to(export_path.parent), f"model path escapes export directory: {slug}")
        checked = read_glb(path)
        model_id = (vehicle.get("model3d") or {}).get("model")
        if "catalogModelId" in row:
            require(row["catalogModelId"] == model_id, f"catalog model ID mismatch for {slug}")
        dest = f"assets/model3d/models/{checked['sha256']}.glb"
        record = {
            "path": dest, "sha256": checked["sha256"], "bytes": checked["bytes"],
            "catalogModelId": model_id, "source": source, "license": license_
        }
        existing = manifest["entries"].get(slug)
        require(existing is None or existing == record,
                f"{slug} is already mapped to a different asset or provenance; review that entry explicitly")
        planned[slug] = (path, record)
    print(f"Validated {len(planned)} explicit vehicle bindings, {len({record['path'] for _, record in planned.values()})} distinct GLBs.")
    if not args.apply:
        print("Dry run only. No files changed.")
        return
    # Stage and validate all newly copied files before replacing the manifest.
    created = []
    try:
        for path, record in planned.values():
            target = root / record["path"]
            target.parent.mkdir(parents=True, exist_ok=True)
            if target.exists():
                checked = read_glb(target)
                require(checked["sha256"] == record["sha256"], "existing model content address is invalid")
                continue
            with tempfile.NamedTemporaryFile(suffix=".glb", dir=target.parent, delete=False) as f:
                temp = Path(f.name)
            try:
                shutil.copyfile(path, temp)
                checked = read_glb(temp)
                require(checked["sha256"] == record["sha256"] and checked["bytes"] == record["bytes"],
                        "model changed after validation")
                temp.replace(target)
                created.append(target)
            finally:
                temp.unlink(missing_ok=True)
        for slug, (_, record) in planned.items():
            manifest["entries"][slug] = record
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=manifest_path.parent, delete=False) as f:
            temp_manifest = Path(f.name)
            json.dump(manifest, f, ensure_ascii=False, indent=2)
            f.write("\n")
        try:
            temp_manifest.replace(manifest_path)
        finally:
            temp_manifest.unlink(missing_ok=True)
    except Exception:
        for target in created:
            target.unlink(missing_ok=True)
        raise
    bindings, models = verify_manifest(root)
    print(f"Imported manifest: {bindings} vehicle bindings, {models} distinct GLBs.")

if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, json.JSONDecodeError) as error:
        raise SystemExit(f"Import refused: {error}")
