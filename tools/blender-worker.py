# Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
# SPDX-License-Identifier: Apache-2.0
"""M7-A Blender headless worker: job protocol v1 (no recipe transforms yet)."""

import hashlib
import json
import os
import sys
import time

ALLOWED_JOB_FIELDS = {"version", "id", "input", "output", "recipe", "params", "cacheKey"}


def atomic_write(path, payload):
    directory = os.path.dirname(path)
    if directory:
        os.makedirs(directory, exist_ok=True)
    temporary = path + ".tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    os.replace(temporary, path)


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def parse_args(argv):
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    job = None
    result = None
    index = 0
    while index < len(argv):
        if argv[index] == "--job":
            job = argv[index + 1]
            index += 2
        elif argv[index] == "--result":
            result = argv[index + 1]
            index += 2
        else:
            raise ValueError(f"Unknown worker option '{argv[index]}'")
    if not job or not result:
        raise ValueError("--job and --result are required.")
    return job, result


def main():
    job_path, result_path = parse_args(sys.argv)
    start = time.time()
    with open(job_path, "r", encoding="utf-8") as handle:
        job = json.load(handle)
    unknown = sorted(set(job) - ALLOWED_JOB_FIELDS)
    if unknown:
        atomic_write(result_path, {
            "version": 1,
            "id": str(job.get("id", "")),
            "status": "failed",
            "outputs": [],
            "metrics": {"durationMs": int((time.time() - start) * 1000)},
            "error": {"code": "BL7002", "message": f"Unknown job fields: {', '.join(unknown)}"},
        })
        return
    job_directory = os.path.dirname(os.path.abspath(job_path))
    input_path = os.path.normpath(os.path.join(job_directory, job["input"]))
    output_path = os.path.normpath(os.path.join(job_directory, job["output"]))
    params = job.get("params") or {}
    recipe_hash = hashlib.sha256(
        (job["recipe"] + "\n" + json.dumps(params, sort_keys=True, separators=(",", ":"))).encode("utf-8")
    ).hexdigest()
    payload = {
        "version": 1,
        "id": job["id"],
        "status": "ok",
        "outputs": [output_path],
        "metrics": {
            "inputSha256": sha256_file(input_path) if os.path.isfile(input_path) else None,
            "recipeHash": recipe_hash,
            "blenderVersion": None,
            "durationMs": 0,
        },
        "error": None,
    }
    try:
        import bpy

        payload["metrics"]["blenderVersion"] = bpy.app.version_string
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=input_path)
        os.makedirs(os.path.dirname(output_path), exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=output_path, export_format="GLB")
    except Exception as exception:  # noqa: BLE001 - worker must report every failure
        payload["status"] = "failed"
        payload["error"] = {"code": "BL7001", "message": str(exception)}
    payload["metrics"]["durationMs"] = int((time.time() - start) * 1000)
    atomic_write(result_path, payload)


main()