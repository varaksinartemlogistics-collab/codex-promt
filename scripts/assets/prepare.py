"""Convert registered source GLBs to compact, instancing-ready game models.

Run from the repository with Blender 4.3 or later:
  blender --background --python-exit-code 1 --python scripts/assets/prepare.py -- SOURCE_DIR [ASSET_ID ...]
"""
import argparse
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]


def bounds(objects):
    points = [obj.matrix_world @ Vector(corner) for obj in objects for corner in obj.bound_box]
    extents = zip(*points)
    sides = [(min(axis), max(axis)) for axis in extents]
    return (Vector([side[0] for side in sides]), Vector([side[1] for side in sides]))


def vertex_colors(obj, material):
    mesh = obj.data
    original = mesh.color_attributes.active_color
    if not original:
        color = mesh.color_attributes.new(name="Genesis", type="BYTE_COLOR", domain="CORNER")
        for polygon in mesh.polygons:
            source = obj.material_slots[polygon.material_index].material
            shader = next((node for node in source.node_tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
            rgb = shader.inputs["Base Color"].default_value if shader else source.diffuse_color
            for index in polygon.loop_indices:
                color.data[index].color = rgb
        mesh.color_attributes.active_color = color
    else:
        original.name = "Genesis"
    mesh.materials.clear()
    mesh.materials.append(material)
    for polygon in mesh.polygons:
        polygon.material_index = 0


def role(obj, entry):
    if entry.get("bogies") and obj.name.startswith("wheels-"):
        return "bogie-front" if "front" in obj.name else "bogie-rear"
    if entry.get("wheels") and obj.name.startswith(entry["wheels"]):
        return "wheel"
    return "body"


def join(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    return obj


def prepare(asset_id, entry, source_root):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source_root / entry["source"]))
    objects = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not objects:
        raise ValueError(f"{asset_id}: no mesh objects")
    for obj in objects:
        obj.data = obj.data.copy()
        mesh_transform = Matrix.Rotation(math.radians(entry.get("yaw", 0)), 4, "Z") @ obj.matrix_world
        obj.parent = None
        obj.matrix_world = Matrix.Identity(4)
        obj.data.transform(mesh_transform)
        obj.data.update()
        obj.animation_data_clear()
    bpy.context.view_layer.update()
    low, high = bounds(objects)
    span = high - low
    x, y, z = entry["size"]
    normalise = Matrix.Diagonal((x / span.x, z / span.y, y / span.z, 1))
    normalise @= Matrix.Translation(Vector((-(low.x + high.x) / 2, -(low.y + high.y) / 2, -low.z)))

    # Keep UV-mapped textures on authored surfaces and collapse flat palettes
    # to one vertex-colour material, including the container's existing colours.
    textured = any(image.size[0] > 0 for image in bpy.data.images)
    material = bpy.data.materials.new(name="Genesis matte")
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = 0.82
    if textured:
        for image in bpy.data.images:
            if max(image.size) > 1024:
                proportion = 1024 / max(image.size)
                image.scale(*(max(1, round(dimension * proportion)) for dimension in image.size))

    groups = {}
    for obj in objects:
        obj.data.transform(normalise)
        obj.data.update()
        if not textured:
            vertex_colors(obj, material)
            if obj.data.color_attributes.active_color.domain != "CORNER":
                bpy.context.view_layer.objects.active = obj
                bpy.ops.geometry.color_attribute_convert(domain="CORNER", data_type="BYTE_COLOR")
        name = role(obj, entry)
        if name == "wheel":
            name = "wheel-" + ("front" if bounds([obj])[0].x > 0 else "rear")
            name += "-left" if bounds([obj])[0].y > 0 else "-right"
        groups.setdefault(name, []).append(obj)
    parts = [join(members, name) for name, members in groups.items()]
    for part in parts:
        if part.name != "body":
            low, high = bounds([part])
            pivot = (low + high) / 2
            part.data.transform(Matrix.Translation(-pivot))
            part.location = pivot
            part.data.update()
        part.data.calc_loop_triangles()

    destination = ROOT / "assets/models" / entry["category"]
    destination.mkdir(parents=True, exist_ok=True)
    original_meshes = [part.data for part in parts]
    for lod, ratio in enumerate((1, 0.5, 0.22)):
        for part, original in zip(parts, original_meshes):
            part.data = original.copy()
            if lod:
                bpy.context.view_layer.objects.active = part
                modifier = part.modifiers.new(name="LOD", type="DECIMATE")
                modifier.ratio = ratio
                modifier.use_collapse_triangulate = True
                bpy.ops.object.modifier_apply(modifier=modifier.name)
            part.data.calc_loop_triangles()
        triangles = sum(len(part.data.loop_triangles) for part in parts)
        if triangles > entry["budget"]:
            raise ValueError(f"{asset_id}: {triangles} triangles exceed budget {entry['budget']}")
        print(f"{asset_id} LOD{lod}: {triangles} triangles", flush=True)
        bpy.ops.object.select_all(action="DESELECT")
        for part in parts:
            part.select_set(True)
        bpy.ops.export_scene.gltf(
            filepath=str(destination / f"{asset_id}-lod{lod}.glb"),
            export_format="GLB",
            use_selection=True,
            export_animations=False,
            export_vertex_color="ACTIVE",
            export_image_format="AUTO",
        )


def main(args):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("ids", nargs="*")
    options = parser.parse_args(args)
    registry = json.loads((ROOT / "data/assets/models.json").read_text())
    for asset_id in options.ids or registry:
        prepare(asset_id, registry[asset_id], options.source.resolve())


main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
