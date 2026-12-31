// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import {
  BoxGeometry,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  SphereGeometry,
  WireframeGeometry,
  type Scene,
} from "three";
import { buildScenePhysicsWorld } from "@gloaminglegend/runtime";

export interface ColliderPreviewHandle {
  readonly count: number;
  readonly wireCount: number;
  readonly visible: boolean;
  setVisible(visible: boolean): void;
  dispose(): void;
}

/**
 * Builds an edit-mode collider overlay from the scene's physics metadata. Box and sphere bodies render as
 * world-space wireframes under a single `gloaming-collider-preview` group; infinite planes are counted but skipped.
 */
export function attachColliderPreview(scene: Scene): ColliderPreviewHandle {
  const world = buildScenePhysicsWorld(scene);
  const group = new Group();
  group.name = "gloaming-collider-preview";
  group.visible = false;
  const material = new LineBasicMaterial({
    color: 0x4dd8ff,
    transparent: true,
    opacity: 0.9,
    depthTest: false,
  });
  let wireCount = 0;
  world.bodies.forEach((body, index) => {
    if (body.shape === "plane") return;
    const geometry =
      body.shape === "box"
        ? new BoxGeometry(body.params[0]! * 2, body.params[1]! * 2, body.params[2]! * 2)
        : new SphereGeometry(body.params[0]!, 16, 12);
    const wireGeometry = body.shape === "box" ? new EdgesGeometry(geometry) : new WireframeGeometry(geometry);
    geometry.dispose();
    const wire = new LineSegments(wireGeometry, material);
    wire.name = `collider-preview-${index}`;
    wire.position.set(body.position.x, body.position.y, body.position.z);
    wire.quaternion.set(body.rotation.x, body.rotation.y, body.rotation.z, body.rotation.w);
    wire.renderOrder = 4;
    wire.userData = { nodeId: body.nodeId, shape: body.shape };
    group.add(wire);
    wireCount += 1;
  });
  scene.add(group);

  let visible = false;
  const dispose = () => {
    group.removeFromParent();
    group.traverse((child) => {
      if (child instanceof LineSegments) child.geometry.dispose();
    });
    material.dispose();
  };
  return {
    count: world.bodies.length,
    wireCount,
    get visible() {
      return visible;
    },
    setVisible(next) {
      visible = next;
      group.visible = next;
    },
    dispose,
  };
}
