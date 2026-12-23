# Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
# SPDX-License-Identifier: Apache-2.0
"""M7 Blender headless worker: job protocol v1 with normalize/boolean/material-cleanup."""

import hashlib
import json
import math
import os
import re
import sys
import time

ALLOWED_JOB_FIELDS = {"version", "id", "input", "output", "recipe", "params", "cacheKey"}
SUPPORTED_RECIPES = {"normalize", "boolean", "material-cleanup", "lod-chain", "uv-bake", "collision", "polycount", "hdri-export", "nerf-capture", "pbr-bake"}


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


def lod_chain(params, input_path, output_path):
    import bpy

    scene_type = str(params.get("sceneType", "interior")).lower()
    ratios = {
        "interior": [1.0, 0.45],
        "map": [1.0, 0.5, 0.2],
        "small": [1.0, 0.5],
    }.get(scene_type)
    if ratios is None:
        raise RecipeError("BL7101", f"Unsupported sceneType '{scene_type}'.")
    source_triangles = sum(mesh_triangles(obj) for obj in mesh_objects())
    if scene_type == "small" and source_triangles < 500:
        ratios = [1.0]
    if source_triangles == 0:
        raise RecipeError("BL7201", "LOD source has no triangles.")
    base = output_path[:-4] if output_path.lower().endswith(".glb") else output_path
    levels = []
    for index, target_ratio in enumerate(ratios):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=input_path)
        if target_ratio < 1.0:
            for obj in mesh_objects():
                bpy.context.view_layer.objects.active = obj
                obj.select_set(True)
                modifier = obj.modifiers.new(name="GloamingLOD", type="DECIMATE")
                modifier.ratio = target_ratio
                bpy.ops.object.modifier_apply(modifier=modifier.name)
        triangles = sum(mesh_triangles(obj) for obj in mesh_objects())
        level_path = f"{base}.lod{index}.glb"
        bpy.ops.export_scene.gltf(filepath=level_path, export_format="GLB", export_cameras=True, export_lights=True)
        levels.append({
            "name": f"lod{index}",
            "targetRatio": target_ratio,
            "actualRatio": round(triangles / source_triangles, 4) if source_triangles else 0,
            "triangles": triangles,
            "file": level_path,
        })
    hits = sum(1 for level in levels if abs(level["actualRatio"] - level["targetRatio"]) <= 0.05)
    hit_rate = hits / len(levels) if levels else 0
    if hit_rate < 0.95:
        for level in levels:
            if os.path.exists(level["file"]):
                os.remove(level["file"])
        raise RecipeError("BL7201", f"LOD hit rate {hit_rate:.0%} is below 95%.")
    return levels


def uv_bake(params):
    import bpy

    resolution = int(params.get("resolution", 2048))
    if resolution < 64 or resolution > 8192:
        raise RecipeError("BL7202", "resolution must be between 64 and 8192.")
    bpy.context.scene.render.engine = "CYCLES"
    bpy.context.scene.cycles.device = "CPU"
    bpy.context.scene.cycles.samples = 1
    for obj in mesh_objects():
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
        bpy.ops.object.mode_set(mode="OBJECT")
    image = bpy.data.images.new("GloamingBake", width=resolution, height=resolution, alpha=False)
    for material in bpy.data.materials:
        if not material.use_nodes or not material.node_tree:
            continue
        node = material.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        material.node_tree.nodes.active = node
    bpy.ops.object.select_all(action="DESELECT")
    for obj in mesh_objects():
        obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objects()[0]
    bpy.context.scene.render.bake.use_pass_direct = False
    bpy.context.scene.render.bake.use_pass_indirect = False
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, use_clear=True, margin=4)
    image.pack()
    for material in bpy.data.materials:
        if not material.use_nodes or not material.node_tree:
            continue
        nodes = material.node_tree.nodes
        bsdf = next((node for node in nodes if node.type == "BSDF_PRINCIPLED"), None)
        image_node = next((node for node in nodes if node.type == "TEX_IMAGE" and node.image == image), None)
        if bsdf is None or image_node is None:
            continue
        for link in list(bsdf.inputs["Base Color"].links):
            material.node_tree.links.remove(link)
        material.node_tree.links.new(image_node.outputs["Color"], bsdf.inputs["Base Color"])
    pixels = image.pixels
    total = 0.0
    count = 0
    for index in range(0, len(pixels), 4 * 97):
        total += (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3
        count += 1
    mean = total / count if count else 0
    if mean <= 0:
        raise RecipeError("BL7202", "UV bake produced an empty image.")
    return {"uvBaked": True, "bakeResolution": resolution, "bakeMean": round(mean, 4)}


def _select_only(obj):
    import bpy

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def _copy_mesh(source, name):
    import bpy

    duplicate = source.copy()
    duplicate.data = source.data.copy()
    bpy.context.collection.objects.link(duplicate)
    duplicate.name = name
    return duplicate


def _convex_hull(obj):
    import bpy

    _select_only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.convex_hull()
    bpy.ops.object.mode_set(mode="OBJECT")


def _decimate(obj, ratio):
    import bpy

    _select_only(obj)
    modifier = obj.modifiers.new(name="GloamingCollisionDecimate", type="DECIMATE")
    modifier.ratio = ratio
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def _keep_up_faces(obj):
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    rotation = obj.matrix_world.to_3x3()
    unwanted = [face for face in bm.faces if (rotation @ face.normal).normalized().z < 0.5]
    bmesh.ops.delete(bm, geom=unwanted, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()


def _join(objects, name):
    import bpy

    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    joined = bpy.context.object
    joined.name = name
    return joined


def _deviation_median(hull, source):
    import bpy
    from mathutils.bvhtree import BVHTree

    depsgraph = bpy.context.evaluated_depsgraph_get()
    tree = BVHTree.FromObject(source, depsgraph)
    points = [hull.matrix_world @ vertex.co for vertex in hull.data.vertices]
    points += [hull.matrix_world @ polygon.center for polygon in hull.data.polygons if len(points) < 1000]
    distances = []
    for point in points[:1000]:
        _, _, _, distance = tree.find_nearest(point)
        if distance is not None:
            distances.append(distance)
    if not distances:
        return 0.0
    distances.sort()
    return distances[len(distances) // 2]


def collision(params):
    import bpy

    mode = str(params.get("mode", "interior")).lower()
    sources = mesh_objects()
    if not sources:
        raise RecipeError("BL7302", "No mesh objects for collision.")
    if mode == "interior":
        hulls = []
        deviations = []
        for source in sources:
            hull = _copy_mesh(source, source.name + "_col_convex")
            _convex_hull(hull)
            hull["collision_type"] = "convex"
            hull["collision_source"] = source.name
            deviations.append(_deviation_median(hull, source))
            hulls.append(hull)
        for source in sources:
            bpy.data.objects.remove(source, do_unlink=True)
        median = sorted(deviations)[len(deviations) // 2] if deviations else 0.0
        if median > 0.05:
            raise RecipeError("BL7301", f"Interior collision deviation {median:.3f}m exceeds 0.05m.")
        return {
            "collisionTriangles": sum(mesh_triangles(hull) for hull in hulls),
            "collisionChunks": 1,
            "maxChunkTriangles": sum(mesh_triangles(hull) for hull in hulls),
            "deviationMedian": round(median, 4),
        }
    if mode != "map":
        raise RecipeError("BL7302", f"Unsupported collision mode '{mode}'.")
    chunk_size = float(params.get("chunkSize", 32))
    groups = {}
    for source in sources:
        corners = [source.matrix_world @ __import__("mathutils").Vector(corner) for corner in source.bound_box]
        center = (
            (min(c.x for c in corners) + max(c.x for c in corners)) / 2,
            (min(c.y for c in corners) + max(c.y for c in corners)) / 2,
            (min(c.z for c in corners) + max(c.z for c in corners)) / 2,
        )
        key = tuple(math.floor(value / chunk_size) for value in center)
        groups.setdefault(key, []).append(source)
    total = 0
    max_chunk = 0
    for key, chunk_sources in groups.items():
        trimeshes = []
        hulls = []
        for source in chunk_sources:
            trimesh = _copy_mesh(source, source.name + "_trimesh_part")
            _keep_up_faces(trimesh)
            if len(trimesh.data.polygons) > 0:
                _decimate(trimesh, 0.05)
                trimeshes.append(trimesh)
            else:
                bpy.data.objects.remove(trimesh, do_unlink=True)
            hull = _copy_mesh(source, source.name + "_convex_part")
            _convex_hull(hull)
            hulls.append(hull)
        chunk_name = f"chunk_{key[0]}_{key[1]}_{key[2]}"
        joined = []
        if trimeshes:
            trimesh_object = _join(trimeshes, f"{chunk_name}_col_trimesh")
            trimesh_object["collision_type"] = "trimesh"
            trimesh_object["collision_source"] = chunk_name
            joined.append(trimesh_object)
        if hulls:
            hull_object = _join(hulls, f"{chunk_name}_col_convex")
            hull_object["collision_type"] = "convex"
            hull_object["collision_source"] = chunk_name
            joined.append(hull_object)
        chunk_triangles = sum(mesh_triangles(obj) for obj in joined)
        total += chunk_triangles
        max_chunk = max(max_chunk, chunk_triangles)
    for source in sources:
        bpy.data.objects.remove(source, do_unlink=True)
    if max_chunk > 20000:
        raise RecipeError("BL7301", f"Collision chunk {max_chunk} exceeds 20000 triangles.")
    return {
        "collisionTriangles": total,
        "collisionChunks": len(groups),
        "maxChunkTriangles": max_chunk,
    }


def polycount(params):
    sources = mesh_objects()
    if not sources:
        raise RecipeError("BL7302", "No mesh objects for polycount.")
    source_triangles = sum(mesh_triangles(obj) for obj in sources)
    target = params.get("targetTriangles")
    ratio = params.get("ratio")
    if target is None and ratio is None:
        raise RecipeError("BL7301", "polycount requires targetTriangles or ratio.")
    if target is not None:
        target = int(target)
        if target <= 0:
            raise RecipeError("BL7301", "targetTriangles must be positive.")
        ratio = min(1.0, target / source_triangles) if source_triangles else 1.0
    ratio = float(ratio)
    if not 0 < ratio <= 1:
        raise RecipeError("BL7301", "polycount ratio must be in (0, 1].")
    for obj in sources:
        _decimate(obj, ratio)
    actual = sum(mesh_triangles(obj) for obj in sources)
    error = abs(actual - target) / target if target else 0.0
    if target is not None and error > 0.10:
        raise RecipeError("BL7301", f"Polycount {actual} misses target {target} by {error:.1%}.")
    return {
        "polycountTarget": target,
        "polycountActual": actual,
        "polycountError": round(error, 4),
    }


def collect_metrics():
    import bpy

    triangle_count = sum(mesh_triangles(obj) for obj in mesh_objects())
    used_materials = {slot.material for obj in mesh_objects() for slot in obj.material_slots if slot.material}
    return triangle_count, len(used_materials)


def hdri_export(params, output_path):
    """Render an equirectangular Radiance HDR from the imported scene using Cycles CPU."""
    import bpy

    width = int(params.get("width", 512))
    height = int(params.get("height", 256))
    samples = int(params.get("samples", 16))
    if width < 32 or width > 4096 or height < 16 or height > 2048:
        raise RecipeError("BL7203", "HDRI resolution must be within 32..4096 x 16..2048.")
    if width != height * 2:
        raise RecipeError("BL7203", "Equirectangular HDRI requires width == height * 2.")
    if samples < 1 or samples > 256:
        raise RecipeError("BL7203", "HDRI samples must be between 1 and 256.")
    scene = bpy.context.scene
    cameras = [obj for obj in scene.objects if obj.type == "CAMERA"]
    camera_obj = scene.camera if scene.camera is not None and scene.camera.type == "CAMERA" else (cameras[0] if cameras else None)
    if camera_obj is None:
        camera_data = bpy.data.cameras.new("HDRI_Probe")
        camera_obj = bpy.data.objects.new("HDRI_Probe", camera_data)
        scene.collection.objects.link(camera_obj)
        camera_obj.location = (0.0, 1.5, 6.0)
        camera_obj.rotation_euler = (1.2, 0.0, 0.0)
        scene.camera = camera_obj
    camera_obj.data.type = "PANO"
    camera_obj.data.panorama_type = "EQUIRECTANGULAR"
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "HDR"
    scene.render.film_transparent = False
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    scene.render.filepath = output_path
    bpy.ops.render.render(write_still=True)
    if not os.path.isfile(output_path) or os.path.getsize(output_path) == 0:
        raise RecipeError("BL7203", "HDRI render produced no output.")
    return {
        "width": width,
        "height": height,
        "samples": samples,
        "engine": "CYCLES",
        "hdriBytes": os.path.getsize(output_path),
    }


def nerf_capture(params, output_path):
    """Capture a small NeRF-style orbit dataset (transforms_train/test.json + PNG frames + points3d.ply) into a zip."""
    import math
    import shutil
    import struct
    import zipfile

    import bpy
    from mathutils import Vector

    frames = int(params.get("frames", 8))
    width = int(params.get("width", 128))
    height = int(params.get("height", 128))
    samples = int(params.get("samples", 4))
    radius_factor = float(params.get("radiusFactor", 1.8))
    elevation_deg = float(params.get("elevationDeg", 25.0))
    test_every = int(params.get("testEvery", 4))
    max_points = int(params.get("maxPoints", 2048))
    if frames < 4 or frames > 64:
        raise RecipeError("BL7204", "nerf-capture frames must be between 4 and 64.")
    if width < 32 or width > 1920 or height < 32 or height > 1920:
        raise RecipeError("BL7204", "nerf-capture resolution must be within 32..1920.")
    if samples < 1 or samples > 64:
        raise RecipeError("BL7204", "nerf-capture samples must be between 1 and 64.")
    if radius_factor < 0.5 or radius_factor > 10:
        raise RecipeError("BL7204", "nerf-capture radiusFactor must be between 0.5 and 10.")
    if test_every < 2:
        raise RecipeError("BL7204", "nerf-capture testEvery must be at least 2.")
    if max_points < 16 or max_points > 65536:
        raise RecipeError("BL7204", "nerf-capture maxPoints must be between 16 and 65536.")

    points = []
    for obj in mesh_objects():
        for corner in obj.bound_box:
            points.append(obj.matrix_world @ Vector(corner))
    if not points:
        raise RecipeError("BL7204", "nerf-capture requires mesh geometry.")
    minimum = Vector((min(point.x for point in points), min(point.y for point in points), min(point.z for point in points)))
    maximum = Vector((max(point.x for point in points), max(point.y for point in points), max(point.z for point in points)))
    center = (minimum + maximum) * 0.5
    extent = max(maximum.x - minimum.x, maximum.y - minimum.y, maximum.z - minimum.z)
    radius = max(extent * 0.5 * radius_factor, 0.5)

    # Sparse world-space point cloud for points3d.ply (x,y,z + normal + RGB uchar per vertex, binary little-endian).
    cloud = []
    objects = mesh_objects()
    per_object = max(1, max_points // max(1, len(objects)))
    for obj in objects:
        vertices = obj.data.vertices
        if len(vertices) == 0:
            continue
        stride = max(1, len(vertices) // per_object)
        for vertex_index in range(0, len(vertices), stride):
            world = obj.matrix_world @ vertices[vertex_index].co
            height_t = 0.0 if extent <= 1e-6 else max(0.0, min(1.0, (world.z - minimum.z) / extent))
            red = int(round(170 + 60 * height_t))
            green = int(round(160 + 40 * height_t))
            blue = int(round(150 - 50 * height_t))
            cloud.append((
                float(world.x), float(world.y), float(world.z),
                0.0, 0.0, 1.0,
                min(255, red), min(255, green), max(0, blue),
            ))
            if len(cloud) >= max_points:
                break
        if len(cloud) >= max_points:
            break
    if not cloud:
        raise RecipeError("BL7204", "nerf-capture produced no point cloud; mesh objects have no vertices.")

    scene = bpy.context.scene
    camera_data = bpy.data.cameras.new("NerfCaptureCam")
    camera_data.lens = 35.0
    camera_data.sensor_fit = "HORIZONTAL"
    camera_obj = bpy.data.objects.new("NerfCaptureCam", camera_data)
    scene.collection.objects.link(camera_obj)
    scene.camera = camera_obj
    if scene.world is None:
        scene.world = bpy.data.worlds.new("NerfCaptureWorld")
    scene.world.use_nodes = False
    scene.world.color = (0.18, 0.2, 0.24)

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.film_transparent = False
    scene.view_layers[0].update()
    focal = (width * 0.5) / math.tan(camera_data.angle * 0.5)

    # Keep staging inside the job's workspace directory; never write outside the project.
    staging = output_path + ".staging"
    if os.path.exists(staging):
        shutil.rmtree(staging)
    os.makedirs(staging, exist_ok=True)
    train_frames = []
    test_frames = []
    try:
        elevation = math.radians(elevation_deg)
        for index in range(frames):
            angle = (2.0 * math.pi * index) / frames
            position = center + Vector((
                radius * math.cos(elevation) * math.cos(angle),
                radius * math.cos(elevation) * math.sin(angle),
                radius * math.sin(elevation),
            ))
            camera_obj.location = position
            camera_obj.rotation_euler = (center - position).to_track_quat("-Z", "Y").to_euler()
            bpy.context.view_layer.update()
            image_name = f"images/frame_{index:03d}.png"
            image_path = os.path.join(staging, f"frame_{index:03d}.png")
            scene.render.filepath = image_path
            bpy.ops.render.render(write_still=True)
            if not os.path.isfile(image_path) or os.path.getsize(image_path) == 0:
                raise RecipeError("BL7204", f"nerf-capture render produced no image for frame {index}.")
            record = {
                "file_path": image_name,
                "transform_matrix": [[float(camera_obj.matrix_world[row][col]) for col in range(4)] for row in range(4)],
            }
            if (index + 1) % test_every == 0:
                test_frames.append((record, image_path))
            else:
                train_frames.append((record, image_path))
        if not train_frames:
            raise RecipeError("BL7204", "nerf-capture produced no training frames; lower testEvery.")
        points_path = os.path.join(staging, "points3d.ply")
        header = (
            "ply\n"
            "format binary_little_endian 1.0\n"
            f"element vertex {len(cloud)}\n"
            "property float x\n"
            "property float y\n"
            "property float z\n"
            "property float nx\n"
            "property float ny\n"
            "property float nz\n"
            "property uchar red\n"
            "property uchar green\n"
            "property uchar blue\n"
            "end_header\n"
        ).encode("ascii")
        with open(points_path, "wb") as handle:
            handle.write(header)
            for point in cloud:
                handle.write(struct.pack("<6f3B", *point))
        os.makedirs(os.path.dirname(output_path), exist_ok=True)
        with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for name, split_frames in (("transforms_train.json", train_frames), ("transforms_test.json", test_frames)):
                payload = {
                    "camera_angle_x": float(camera_data.angle),
                    "fl_x": focal,
                    "fl_y": focal,
                    "cx": width * 0.5,
                    "cy": height * 0.5,
                    "w": width,
                    "h": height,
                    "frames": [record for record, _ in split_frames],
                }
                archive.writestr(name, json.dumps(payload, indent=2))
            archive.write(points_path, "points3d.ply")
            for record, image_path in train_frames + test_frames:
                archive.write(image_path, record["file_path"])
        return {
            "frames": frames,
            "trainFrames": len(train_frames),
            "testFrames": len(test_frames),
            "imageWidth": width,
            "imageHeight": height,
            "samples": samples,
            "focalPx": round(focal, 3),
            "points": len(cloud),
            "pointsFile": "points3d.ply",
            "pointsBytes": os.path.getsize(points_path),
            "zipBytes": os.path.getsize(output_path),
        }
    finally:
        shutil.rmtree(staging, ignore_errors=True)


def pbr_bake(params, output_path):
    """Bake albedo/normal/roughness/AO/metallic/emissive maps with Cycles CPU and zip the PNGs."""
    import shutil
    import zipfile

    import bpy

    size = int(params.get("size", 2048))
    maps = params.get("maps", ["albedo", "normal", "roughness", "ao", "metallic", "emissive"])
    valid_maps = ("albedo", "normal", "roughness", "ao", "metallic", "emissive")
    if size < 64 or size > 4096:
        raise RecipeError("BL7205", "pbr-bake size must be between 64 and 4096.")
    if not isinstance(maps, list) or not maps or any(item not in valid_maps for item in maps) or len(set(maps)) != len(maps):
        raise RecipeError("BL7205", "pbr-bake maps must be a non-empty unique subset of albedo, normal, roughness, ao, metallic and emissive.")
    objects = mesh_objects()
    if not objects:
        raise RecipeError("BL7205", "pbr-bake requires mesh geometry.")
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 1
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = 4
    for obj in objects:
        if obj.data.uv_layers:
            continue
        _select_only(obj)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
        bpy.ops.object.mode_set(mode="OBJECT")
    targets = []
    for material in bpy.data.materials:
        if not material.use_nodes or not material.node_tree:
            continue
        node = material.node_tree.nodes.new("ShaderNodeTexImage")
        material.node_tree.nodes.active = node
        targets.append((material, node))
    if not targets:
        raise RecipeError("BL7205", "pbr-bake requires at least one node-based material.")
    _select_only(objects[0])
    for obj in objects[1:]:
        obj.select_set(True)
    staging = output_path + ".staging"
    if os.path.exists(staging):
        shutil.rmtree(staging)
    os.makedirs(staging, exist_ok=True)
    bakes = {}
    try:
        for map_name in maps:
            image = bpy.data.images.new(f"GloamingPBR_{map_name}", width=size, height=size, alpha=False)
            image.colorspace_settings.name = "sRGB" if map_name == "albedo" else "Non-Color"
            for material, node in targets:
                node.image = image
                material.node_tree.nodes.active = node
            emission_swaps = []
            if map_name in ("metallic", "emissive"):
                # Scalar Principled inputs have no direct Cycles bake type: temporarily route them through an Emission shader.
                for material, _ in targets:
                    tree = material.node_tree
                    bsdf = next((item for item in tree.nodes if item.type == "BSDF_PRINCIPLED"), None)
                    outputs = [item for item in tree.nodes if item.type == "OUTPUT_MATERIAL" and item.is_active_output]
                    if not outputs:
                        outputs = [item for item in tree.nodes if item.type == "OUTPUT_MATERIAL"]
                    if bsdf is None or not outputs or not outputs[0].inputs["Surface"].links:
                        continue
                    output = outputs[0]
                    original_source = output.inputs["Surface"].links[0].from_socket
                    emission = tree.nodes.new("ShaderNodeEmission")
                    created = [emission]
                    if map_name == "metallic":
                        socket = bsdf.inputs.get("Metallic")
                        if socket is not None and socket.links:
                            tree.links.new(socket.links[0].from_socket, emission.inputs["Color"])
                        else:
                            value = float(socket.default_value) if socket is not None else 0.0
                            rgb = tree.nodes.new("ShaderNodeRGB")
                            rgb.outputs[0].default_value = (value, value, value, 1.0)
                            created.append(rgb)
                            tree.links.new(rgb.outputs[0], emission.inputs["Color"])
                    else:
                        colour_socket = bsdf.inputs.get("Emission Color")
                        strength_socket = bsdf.inputs.get("Emission Strength")
                        if colour_socket is not None and colour_socket.links:
                            tree.links.new(colour_socket.links[0].from_socket, emission.inputs["Color"])
                        else:
                            colour = colour_socket.default_value if colour_socket is not None else (0.0, 0.0, 0.0, 1.0)
                            rgb = tree.nodes.new("ShaderNodeRGB")
                            rgb.outputs[0].default_value = (float(colour[0]), float(colour[1]), float(colour[2]), 1.0)
                            created.append(rgb)
                            tree.links.new(rgb.outputs[0], emission.inputs["Color"])
                        if strength_socket is not None and strength_socket.links:
                            tree.links.new(strength_socket.links[0].from_socket, emission.inputs["Strength"])
                        elif strength_socket is not None:
                            emission.inputs["Strength"].default_value = float(strength_socket.default_value)
                    for link in list(output.inputs["Surface"].links):
                        tree.links.remove(link)
                    tree.links.new(emission.outputs["Emission"], output.inputs["Surface"])
                    emission_swaps.append((tree, output, original_source, created))
            try:
                if map_name == "albedo":
                    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, use_clear=True, margin=4)
                elif map_name == "normal":
                    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT", use_clear=True, margin=4)
                elif map_name == "roughness":
                    bpy.ops.object.bake(type="ROUGHNESS", use_clear=True, margin=4)
                elif map_name in ("metallic", "emissive"):
                    bpy.ops.object.bake(type="EMIT", use_clear=True, margin=4)
                else:
                    bpy.ops.object.bake(type="AO", use_clear=True, margin=4)
            finally:
                for tree, output, original_source, created in emission_swaps:
                    for link in list(output.inputs["Surface"].links):
                        tree.links.remove(link)
                    tree.links.new(original_source, output.inputs["Surface"])
                    for temp_node in created:
                        tree.nodes.remove(temp_node)
            file_path = os.path.join(staging, f"{map_name}.png")
            image.file_format = "PNG"
            image.filepath_raw = file_path
            image.save()
            if not os.path.isfile(file_path) or os.path.getsize(file_path) == 0:
                raise RecipeError("BL7205", f"pbr-bake produced no {map_name} image.")
            pixels = image.pixels
            total = 0.0
            count = 0
            for index in range(0, len(pixels), 4 * 97):
                total += (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3
                count += 1
            bakes[map_name] = {"bytes": os.path.getsize(file_path), "mean": round(total / count if count else 0, 4)}
        os.makedirs(os.path.dirname(output_path), exist_ok=True)
        with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for map_name in maps:
                archive.write(os.path.join(staging, f"{map_name}.png"), f"{map_name}.png")
            archive.writestr("pbr-bake.json", json.dumps({"size": size, "maps": maps, "bakes": bakes}, indent=2))
        return {
            "bakeSize": size,
            "maps": maps,
            "mapCount": len(maps),
            "bakes": bakes,
            "zipBytes": os.path.getsize(output_path),
        }
    finally:
        shutil.rmtree(staging, ignore_errors=True)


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
        elif recipe == "lod-chain":
            levels = lod_chain(params, input_path, output_path)
            payload["metrics"]["lodLevels"] = levels
            payload["outputs"] = [level["file"] for level in levels]
            payload["metrics"]["triangles"] = levels[0]["triangles"] if levels else 0
            payload["metrics"]["materials"] = collect_metrics()[1]
            os.makedirs(os.path.dirname(output_path), exist_ok=True)
            bpy.ops.wm.read_factory_settings(use_empty=True)
            bpy.ops.import_scene.gltf(filepath=input_path)
            bpy.ops.export_scene.gltf(filepath=output_path, export_format="GLB", export_cameras=True, export_lights=True)
            payload["metrics"]["durationMs"] = int((time.time() - start) * 1000)
            atomic_write(result_path, payload)
            return
        elif recipe == "uv-bake":
            payload["metrics"].update(uv_bake(params))
            triangles, materials = collect_metrics()
            payload["metrics"]["triangles"] = triangles
            payload["metrics"]["materials"] = materials
        elif recipe == "collision":
            payload["metrics"].update(collision(params))
            base = output_path[:-4] if output_path.lower().endswith(".glb") else output_path
            collision_path = f"{base}.collision.glb"
            payload["outputs"] = [collision_path]
            os.makedirs(os.path.dirname(collision_path), exist_ok=True)
            bpy.ops.export_scene.gltf(filepath=collision_path, export_format="GLB", export_extras=True)
            payload["metrics"]["triangles"], payload["metrics"]["materials"] = collect_metrics()
            payload["metrics"]["durationMs"] = int((time.time() - start) * 1000)
            atomic_write(result_path, payload)
            return
        elif recipe == "polycount":
            payload["metrics"].update(polycount(params))
        elif recipe == "hdri-export":
            payload["metrics"].update(hdri_export(params, output_path))
            payload["metrics"]["triangles"], payload["metrics"]["materials"] = collect_metrics()
            payload["metrics"]["durationMs"] = int((time.time() - start) * 1000)
            atomic_write(result_path, payload)
            return
        elif recipe == "nerf-capture":
            payload["metrics"].update(nerf_capture(params, output_path))
            payload["metrics"]["triangles"], payload["metrics"]["materials"] = collect_metrics()
            payload["metrics"]["durationMs"] = int((time.time() - start) * 1000)
            atomic_write(result_path, payload)
            return
        elif recipe == "pbr-bake":
            payload["metrics"].update(pbr_bake(params, output_path))
            payload["metrics"]["triangles"], payload["metrics"]["materials"] = collect_metrics()
            payload["metrics"]["durationMs"] = int((time.time() - start) * 1000)
            atomic_write(result_path, payload)
            return
        triangles, materials = collect_metrics()
        payload["metrics"]["triangles"] = triangles
        payload["metrics"]["materials"] = materials
        if recipe == "boolean":
            base = mesh_objects()[0]
            payload["metrics"]["nonManifold"] = count_non_manifold(base.data)
        os.makedirs(os.path.dirname(output_path), exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=output_path, export_format="GLB", export_cameras=True, export_lights=True)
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