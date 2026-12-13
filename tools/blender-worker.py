# Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
# SPDX-License-Identifier: Apache-2.0
"""M7 Blender headless worker: job protocol v1 with normalize/boolean/material-cleanup."""

import hashlib
import json
import os
import re
import sys
import time

ALLOWED_JOB_FIELDS = {"version", "id", "input", "output", "recipe", "params", "cacheKey"}
SUPPORTED_RECIPES = {"normalize", "boolean", "material-cleanup"}


class RecipeError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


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


def snake_case(value):
    cleaned = re.sub(r"[^0-9a-zA-Z]+", "_", value.strip()).strip("_").lower()
    return cleaned or "item"


def unique_name(existing, desired):
    name = desired
    index = 2
    while name in existing:
        name = f"{desired}_{index}"
        index += 1
    existing.add(name)
    return name


def mesh_objects():
    import bpy

    return [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]


def apply_modifiers(obj):
    import bpy

    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for modifier in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=modifier.name)


def normalize(params):
    import bpy

    del params
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1.0
    for obj in mesh_objects():
        apply_modifiers(obj)
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        corners = [obj.matrix_world @ __import__("mathutils").Vector(corner) for corner in obj.bound_box]
        minimum = (min(c.x for c in corners), min(c.y for c in corners), min(c.z for c in corners))
        maximum = (max(c.x for c in corners), max(c.y for c in corners), max(c.z for c in corners))
        bpy.context.scene.cursor.location = (
            (minimum[0] + maximum[0]) / 2,
            minimum[1],
            (minimum[2] + maximum[2]) / 2,
        )
        bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    existing = set()
    for obj in mesh_objects():
        obj.name = unique_name(existing, snake_case(obj.name))
    existing = set()
    for material in bpy.data.materials:
        material.name = unique_name(existing, snake_case(material.name))


def mesh_triangles(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def count_non_manifold(mesh):
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(mesh)
    count = sum(1 for edge in bm.edges if not edge.is_manifold)
    count += sum(1 for face in bm.faces if face.calc_area() < 1e-12)
    bm.free()
    return count


def boolean(params):
    import bpy

    operation = str(params.get("operation", "union")).lower()
    if operation not in {"union", "difference"}:
        raise RecipeError("BL7101", f"Unsupported boolean operation '{operation}'.")
    targets = params.get("targets") or []
    if not isinstance(targets, list) or len(targets) < 2:
        raise RecipeError("BL7101", "boolean params.targets requires at least two node names.")
    objects = []
    for name in targets:
        obj = bpy.context.scene.objects.get(name)
        if obj is None or obj.type != "MESH":
            raise RecipeError("BL7101", f"Boolean target '{name}' was not found.")
        objects.append(obj)
    base = objects[0]
    bpy.context.view_layer.objects.active = base
    for operand in objects[1:]:
        modifier = base.modifiers.new(name="GloamingBoolean", type="BOOLEAN")
        modifier.operation = "UNION" if operation == "union" else "DIFFERENCE"
        modifier.solver = "EXACT"
        modifier.object = operand
        bpy.ops.object.modifier_apply(modifier=modifier.name)
        bpy.data.objects.remove(operand, do_unlink=True)
    non_manifold = count_non_manifold(base.data)
    if non_manifold > 0:
        raise RecipeError("BL7101", f"Boolean result has {non_manifold} non-manifold elements.")


def material_key(material):
    base = tuple(round(value, 6) for value in material.diffuse_color)
    metallic = round(float(material.metallic), 6)
    roughness = round(float(material.roughness), 6)
    emission = (0.0, 0.0, 0.0)
    if material.use_nodes and material.node_tree:
        for node in material.node_tree.nodes:
            if node.type != "BSDF_PRINCIPLED":
                continue
            base = tuple(round(float(value), 6) for value in node.inputs["Base Color"].default_value)
            metallic = round(float(node.inputs["Metallic"].default_value), 6)
            roughness = round(float(node.inputs["Roughness"].default_value), 6)
            if "Emission Color" in node.inputs:
                emission = tuple(round(float(value), 6) for value in node.inputs["Emission Color"].default_value)
            break
    return (base, metallic, roughness, emission, material.use_backface_culling,
            material.blend_method, round(float(material.alpha_threshold), 6))


def material_cleanup(params):
    import bpy

    del params
    for obj in mesh_objects():
        mesh = obj.data
        used = {polygon.material_index for polygon in mesh.polygons}
        for index in sorted(set(range(len(mesh.materials))) - used, reverse=True):
            mesh.materials.pop(index=index)
    canonical = {}
    for obj in mesh_objects():
        for slot in obj.material_slots:
            material = slot.material
            if material is None:
                continue
            key = material_key(material)
            if key not in canonical:
                canonical[key] = material
            elif canonical[key] != material:
                slot.material = canonical[key]
    for material in list(bpy.data.materials):
        if material.users == 0:
            bpy.data.materials.remove(material)
    existing = set()
    for material in bpy.data.materials:
        material.name = unique_name(existing, "mat_" + snake_case(material.name.removeprefix("mat_")))


def collect_metrics():
    import bpy

    triangle_count = sum(mesh_triangles(obj) for obj in mesh_objects())
    used_materials = {slot.material for obj in mesh_objects() for slot in obj.material_slots if slot.material}
    return triangle_count, len(used_materials)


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
    recipe = job["recipe"]
    recipe_hash = hashlib.sha256(
        (recipe + "\n" + json.dumps(params, sort_keys=True, separators=(",", ":"))).encode("utf-8")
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
            "triangles": 0,
            "materials": 0,
            "nonManifold": 0,
        },
        "error": None,
    }
    try:
        import bpy

        if recipe not in SUPPORTED_RECIPES:
            raise RecipeError("BL7102", f"Unsupported recipe '{recipe}'.")
        payload["metrics"]["blenderVersion"] = bpy.app.version_string
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=input_path)
        if recipe == "normalize":
            normalize(params)
        elif recipe == "boolean":
            boolean(params)
        elif recipe == "material-cleanup":
            material_cleanup(params)
        triangles, materials = collect_metrics()
        payload["metrics"]["triangles"] = triangles
        payload["metrics"]["materials"] = materials
        if recipe == "boolean":
            base = mesh_objects()[0]
            payload["metrics"]["nonManifold"] = count_non_manifold(base.data)
        os.makedirs(os.path.dirname(output_path), exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=output_path, export_format="GLB")
    except RecipeError as exception:
        payload["status"] = "failed"
        payload["error"] = {"code": exception.code, "message": str(exception)}
        if os.path.exists(output_path):
            os.remove(output_path)
    except Exception as exception:  # noqa: BLE001 - worker must report every failure
        payload["status"] = "failed"
        payload["error"] = {"code": "BL7001", "message": str(exception)}
        if os.path.exists(output_path):
            os.remove(output_path)
    payload["metrics"]["durationMs"] = int((time.time() - start) * 1000)
    atomic_write(result_path, payload)


if __name__ == "__main__":
    main()