#!/usr/bin/env python3
"""Verify manifest paths, explicit vehicle references, provenance and exact GLBs."""
import argparse
from pathlib import Path
from model3d_common import verify_manifest

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    args = p.parse_args()
    try:
        bindings, models = verify_manifest(args.root.resolve())
        print(f"3D models: {bindings} vehicle bindings, {models} distinct independently supplied GLB files.")
    except (OSError, ValueError) as error:
        raise SystemExit(f"Model verification failed: {error}")
