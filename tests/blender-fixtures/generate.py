# Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
# SPDX-License-Identifier: Apache-2.0
"""Generate M7-B golden fixtures with Blender 4.5 (run with --background --factory-startup)."""

import math
import os

import bpy

OUTPUT = os.path.dirname(os.path.abspath(__file__))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, metallic=0.0, roughness=0.5):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def cube(name, location, scale, mat):
    bpy.ops.mesh.primitive_cube_add(location=location)
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    obj.data.materials.append(mat)
    return obj


def export(name):
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUTPUT, name),
        export_format="GLB",
        export_cameras=True,
        export_lights=True,
    )


reset()
first = material("Material A", (0.8, 0.2, 0.1))
second = material("material B", (0.1, 0.2, 0.8))
box = cube("Weird Node Name", (1, 2, 3), (2, 1, 0.5), first)
box.rotation_euler = (0, math.radians(30), 0)
bpy.ops.mesh.primitive_uv_sphere_add(location=(-2, 0, 0))
sphere = bpy.context.object
sphere.name = "Second Node"
sphere.data.materials.append(second)
export("normalize.glb")

reset()
boolean_material = material("BoolMat", (0.3, 0.3, 0.3))
cube("BoxA", (0, 0, 0), (1, 1, 1), boolean_material)
cube("BoxB", (1, 0, 0), (1, 1, 1), boolean_material)
export("boolean.glb")

reset()
duplicate_a = material("Dup A", (0.5, 0.5, 0.5))
duplicate_b = material("Dup B", (0.5, 0.5, 0.5))
unused = material("Unused", (1, 0, 0))
bpy.ops.mesh.primitive_cube_add()
cleanup = bpy.context.object
cleanup.name = "CleanupBox"
cleanup.data.materials.append(duplicate_a)
cleanup.data.materials.append(duplicate_b)
cleanup.data.materials.append(unused)
for index, polygon in enumerate(cleanup.data.polygons):
    polygon.material_index = 1 if index == 1 else 0
export("material-cleanup.glb")

reset()
lod_material = material("LodMat", (0.4, 0.4, 0.4))
bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32)
lod = bpy.context.object
lod.name = "LodSphere"
lod.data.materials.append(lod_material)
bpy.ops.object.light_add(type="SUN", location=(3, -3, 5))
bpy.ops.object.camera_add(location=(0, -6, 1.5), rotation=(math.radians(75), 0, 0))
camera = bpy.context.object
camera.name = "camera-main"
bpy.context.scene.camera = camera
export("lod.glb")

reset()
bake_material = material("BakeMat", (0.6, 0.3, 0.2))
bpy.ops.mesh.primitive_cube_add()
bake = bpy.context.object
bake.name = "BakeCube"
bake.data.materials.append(bake_material)
export("uv-bake.glb")

reset()
collision_material = material("CollisionMat", (0.4, 0.4, 0.4))
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1.0)
prop = bpy.context.object
prop.name = "InteriorProp"
prop.data.materials.append(collision_material)
export("collision-interior.glb")

reset()
map_material = material("MapMat", (0.5, 0.5, 0.5))
bpy.ops.mesh.primitive_grid_add(x_subdivisions=50, y_subdivisions=50, size=20, location=(0, 0, 0))
ground = bpy.context.object
ground.name = "Ground"
ground.data.materials.append(map_material)
cube("ObstacleA", (3, 3, 1), (1, 1, 1), map_material)
cube("ObstacleB", (-4, 2, 1.5), (1, 1, 1.5), map_material)
export("collision-map.glb")

print("fixtures generated")