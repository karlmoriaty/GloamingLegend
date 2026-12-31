// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import {
  BoxGeometry,
  BufferGeometry,
  EdgesGeometry,
  Float32BufferAttribute,
  SphereGeometry,
  Vector3,
  WireframeGeometry,
} from "three";
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import type { ScenePhysicsAssemblyBody } from "@gloaminglegend/runtime";

/**
 * Builds a wireframe geometry for a physics body in body-local space. Planes return null; primitive shapes use
 * box edges or a sphere wire, convex hulls use ConvexGeometry, and trimeshes render indexed triangle edges.
 */
export function createPhysicsWireGeometry(body: ScenePhysicsAssemblyBody): BufferGeometry | null {
  if (body.shape === "plane") return null;
  if (body.shape === "box") {
    const geometry = new BoxGeometry(body.params[0]! * 2, body.params[1]! * 2, body.params[2]! * 2);
    const wire = new EdgesGeometry(geometry);
    geometry.dispose();
    return wire;
  }
  if (body.shape === "sphere") {
    const geometry = new SphereGeometry(body.params[0]!, 16, 12);
    const wire = new WireframeGeometry(geometry);
    geometry.dispose();
    return wire;
  }
  if (body.shape === "convex") {
    const points = body.points;
    if (!points || points.length < 12) return null;
    const vectors: Vector3[] = [];
    for (let index = 0; index < points.length; index += 3) {
      vectors.push(new Vector3(points[index]!, points[index + 1]!, points[index + 2]!));
    }
    let geometry: BufferGeometry;
    try {
      geometry = new ConvexGeometry(vectors);
    } catch {
      return null;
    }
    const wire = new WireframeGeometry(geometry);
    geometry.dispose();
    return wire;
  }
  if (body.shape === "trimesh") {
    if (!body.vertices || !body.indices || body.indices.length < 3) return null;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(body.vertices, 3));
    geometry.setIndex(body.indices);
    const wire = new WireframeGeometry(geometry);
    geometry.dispose();
    return wire;
  }
  return null;
}
