// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
/**
 * Self-contained Physics PIE overlay for the interior viewer. When the loaded scene exposes GLB physics metadata
 * (`physics` / `physicsBody` extras), the PIE runs that scene's colliders and moves its actual nodes in real time;
 * otherwise it falls back to a deterministic pile of boxes and spheres simulated by the Jolt WebAssembly build.
 */
import {
  BoxGeometry,
  BufferGeometry,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  WireframeGeometry,
  buildScenePhysicsWorld,
  type Object3D,
  type Scene,
  type ScenePhysicsWorldDefinition,
} from "@gloaminglegend/runtime";
import {
  createPhysicsSession,
  type WasmBodyState,
  type WasmPhysicsWorldDefinition,
  type WasmReplayBody,
  type WasmReplayCommand,
  type WasmPhysicsSession,
} from "@gloaminglegend/runtime/physics-wasm";

const FIXED_DELTA = 1 / 60;
const GRAVITY_Y = -9.81;
const MAX_STEPS_PER_FRAME = 6;
const ROOT_NAME = "gloaming-pie-root";
const WIRE_COLOR = 0x7ee8ff;
const WIRE_OPACITY = 0.85;

export type PhysicsPieMode = "demo" | "scene";

export interface PhysicsPieSnapshot {
  active: boolean;
  mode: PhysicsPieMode;
  bodyCount: number;
  stepIndex: number;
  elapsedSeconds: number;
  zeroGravity: boolean;
  paused: boolean;
  contactEventCount: number;
  contactSolveCount: number;
  triggerEventCount: number;
  triggerEnterCount: number;
  triggerStayCount: number;
  triggerExitCount: number;
  activeContactMarkers: number;
  activeContactVectors: number;
  maxContactImpulse: number;
  constraintCount: number;
  maxPendulumSwing: number;
  wireframe: boolean;
  wireframeBodyCount: number;
}

export interface PhysicsPieHandle {
  snapshot(): PhysicsPieSnapshot;
  burst(): void;
  setZeroGravity(enabled: boolean): void;
  setPaused(paused: boolean): void;
  setWireframe(enabled: boolean): void;
  stepOnce(): void;
  dispose(): void;
}

interface PieItem {
  kind: "ground" | "trigger" | "box" | "sphere" | "anchor" | "rod";
  color: number;
  body: WasmReplayBody;
}

function createLayout(): PieItem[] {
  let seed = 0x5eed1234;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const items: PieItem[] = [
    {
      kind: "ground",
      color: 0x3a3f45,
      body: { shape: "plane", motion: "static", params: [], position: { x: 0, y: 0, z: 0 }, friction: 0.65, restitution: 0.15 },
    },
    {
      kind: "trigger",
      color: 0x4dd0e1,
      body: {
        shape: "box",
        motion: "static",
        params: [1.05, 0.16, 1.05],
        position: { x: 0, y: 2.05, z: 0 },
        trigger: true,
      },
    },
  ];
  const palette = [0xd9534f, 0xf0ad4e, 0x5cb85c, 0x5bc0de, 0xf5efe0];
  for (let index = 0; index < 12; index += 1) {
    const radius = Number((0.11 + Math.floor(random() * 4) * 0.015).toFixed(3));
    const angle = index * 0.93 + random() * 0.4;
    const ring = 0.12 + random() * 0.72;
    items.push({
      kind: "sphere",
      color: palette[index % palette.length]!,
      body: {
        shape: "sphere",
        motion: "dynamic",
        params: [radius],
        position: {
          x: Number((Math.cos(angle) * ring).toFixed(3)),
          y: Number((2.15 + index * 0.14 + random() * 0.18).toFixed(3)),
          z: Number((Math.sin(angle) * ring).toFixed(3)),
        },
        friction: 0.42,
        restitution: 0.36,
        linearDamping: 0.05,
        angularDamping: 0.1,
      },
    });
  }
  for (let index = 0; index < 6; index += 1) {
    const half = Number((0.12 + random() * 0.06).toFixed(3));
    items.push({
      kind: "box",
      color: [0xb43c3c, 0x2e7d5b, 0xd7a83e][index % 3]!,
      body: {
        shape: "box",
        motion: "dynamic",
        params: [half, half, half],
        position: {
          x: Number(((random() - 0.5) * 1.45).toFixed(3)),
          y: Number((4.05 + index * 0.2 + random() * 0.16).toFixed(3)),
          z: Number(((random() - 0.5) * 1.2).toFixed(3)),
        },
        friction: 0.48,
        restitution: 0.28,
        linearDamping: 0.05,
        angularDamping: 0.12,
      },
    });
  }
  items.push(
    {
      kind: "anchor",
      color: 0x9aa5b1,
      body: { shape: "box", motion: "static", params: [0.16, 0.06, 0.16], position: { x: 2.25, y: 5.22, z: 0 } },
    },
    {
      kind: "rod",
      color: 0xffb703,
      body: {
        shape: "box",
        motion: "dynamic",
        params: [0.07, 0.42, 0.07],
        position: { x: 2.25, y: 4.7, z: 0 },
        friction: 0.4,
        restitution: 0.1,
        linearDamping: 0.02,
        angularDamping: 0.02,
      },
    },
  );
  return items;
}

function applyState(mesh: Mesh, state: WasmBodyState): void {
  mesh.position.set(state.position.x, state.position.y, state.position.z);
  mesh.quaternion.set(state.rotation.x, state.rotation.y, state.rotation.z, state.rotation.w);
  mesh.visible = !state.removed;
}

function disposeRenderable(object: Object3D): void {
  if (object instanceof Mesh || object instanceof Line) {
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) material.dispose();
  }
}

function applySceneBodyState(
  object: Object3D,
  state: WasmBodyState,
  worldPosition: Vector3,
  worldQuaternion: Quaternion,
  parentQuaternion: Quaternion,
): void {
  worldPosition.set(state.position.x, state.position.y, state.position.z);
  worldQuaternion.set(state.rotation.x, state.rotation.y, state.rotation.z, state.rotation.w);
  const parent = object.parent;
  if (!parent) {
    object.position.copy(worldPosition);
    object.quaternion.copy(worldQuaternion);
    return;
  }
  parent.updateWorldMatrix(true, false);
  parent.getWorldQuaternion(parentQuaternion);
  object.position.copy(parent.worldToLocal(worldPosition));
  object.quaternion.copy(parentQuaternion.invert().multiply(worldQuaternion));
}

interface PieCoreOptions {
  scene: Scene;
  mode: PhysicsPieMode;
  bodyCount: number;
  fixedDeltaSeconds: number;
  gravity: { x: number; y: number; z: number };
  definition: WasmPhysicsWorldDefinition;
  initialCommands: WasmReplayCommand[];
  burstBodyIndices: number[];
  wireSegments: LineSegments[];
  applyStates(states: WasmBodyState[]): void;
  pendulumSwing?(states: WasmBodyState[]): number;
  disposeOwned(): void;
}

async function createPieCore(options: PieCoreOptions): Promise<PhysicsPieHandle> {
  const session: WasmPhysicsSession = await createPhysicsSession(options.definition);
  try {
    for (const command of options.initialCommands) {
      session.applyCommand({ ...command, step: 0 });
    }
  } catch (issue) {
    session.dispose();
    throw issue;
  }
  const initialStates = session.bodies();
  options.applyStates(initialStates);

  const group = new Group();
  group.name = ROOT_NAME;

  const markerGeometry = new SphereGeometry(0.035, 8, 6);
  const markerMaterial = new MeshStandardMaterial({
    color: 0xffd166,
    emissive: 0xffb703,
    emissiveIntensity: 1.4,
    roughness: 0.4,
  });
  const CONTACT_MARKER_POOL = 16;
  const CONTACT_MARKER_LIFETIME = 0.25;
  const contactMarkers: Mesh[] = [];
  const markerLife: number[] = [];
  const contactNormalLines: Line[] = [];
  const contactImpulseLines: Line[] = [];
  const createVectorLine = (name: string, color: number): Line => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(6), 3));
    const line = new Line(geometry, new LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    line.name = name;
    line.visible = false;
    line.frustumCulled = false;
    group.add(line);
    return line;
  };
  const setVectorLine = (line: Line, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const attribute = line.geometry.getAttribute("position") as Float32BufferAttribute;
    attribute.setXYZ(0, x0, y0, z0);
    attribute.setXYZ(1, x1, y1, z1);
    attribute.needsUpdate = true;
    line.visible = true;
  };
  for (let index = 0; index < CONTACT_MARKER_POOL; index += 1) {
    const marker = new Mesh(markerGeometry, markerMaterial);
    marker.name = `pie-contact-marker-${index}`;
    marker.visible = false;
    group.add(marker);
    contactMarkers.push(marker);
    contactNormalLines.push(createVectorLine(`pie-contact-normal-${index}`, 0x4dd0e1));
    contactImpulseLines.push(createVectorLine(`pie-contact-impulse-${index}`, 0xffb703));
    markerLife.push(0);
  }
  let nextMarker = 0;
  options.scene.add(group);

  let latest: WasmBodyState[] = initialStates;
  let stepIndex = 0;
  let elapsedSeconds = 0;
  let zeroGravity = false;
  let paused = false;
  let wireframe = false;
  let contactEventCount = 0;
  let contactSolveCount = 0;
  let triggerEventCount = 0;
  let triggerEnterCount = 0;
  let triggerStayCount = 0;
  let triggerExitCount = 0;
  let maxContactImpulse = 0;
  let maxPendulumSwing = 0;
  let disposed = false;
  let accumulator = 0;
  let last = performance.now();
  let raf: number | null = null;

  const performStep = () => {
    const result = session.step();
    latest = result.bodies;
    stepIndex = result.step + 1;
    elapsedSeconds = stepIndex * options.fixedDeltaSeconds;
    for (const event of result.contactEvents) {
      contactEventCount += 1;
      if (event.type === "solved") {
        contactSolveCount += 1;
        const impulse = Math.hypot(event.linearImpulse.x, event.linearImpulse.y, event.linearImpulse.z);
        if (Number.isFinite(impulse) && impulse > 0.01) {
          maxContactImpulse = Math.max(maxContactImpulse, impulse);
          const markerIndex = nextMarker;
          nextMarker = (nextMarker + 1) % CONTACT_MARKER_POOL;
          const marker = contactMarkers[markerIndex]!;
          marker.position.set(event.point.x, event.point.y, event.point.z);
          marker.scale.setScalar(Math.min(2.2, 0.8 + Math.min(impulse, 8) * 0.15));
          marker.visible = true;
          markerLife[markerIndex] = CONTACT_MARKER_LIFETIME;
          const { x: px, y: py, z: pz } = event.point;
          const { x: nx, y: ny, z: nz } = event.normal;
          const normalLength = Math.hypot(nx, ny, nz);
          if (Number.isFinite(normalLength) && normalLength > 1e-6) {
            setVectorLine(
              contactNormalLines[markerIndex]!,
              px + (nx / normalLength) * 0.02,
              py + (ny / normalLength) * 0.02,
              pz + (nz / normalLength) * 0.02,
              px + (nx / normalLength) * 0.3,
              py + (ny / normalLength) * 0.3,
              pz + (nz / normalLength) * 0.3,
            );
          }
          const { x: ix, y: iy, z: iz } = event.linearImpulse;
          const vectorLength = Math.min(1.1, 0.14 + Math.min(impulse, 8) * 0.1);
          setVectorLine(
            contactImpulseLines[markerIndex]!,
            px,
            py,
            pz,
            px + (ix / impulse) * vectorLength,
            py + (iy / impulse) * vectorLength,
            pz + (iz / impulse) * vectorLength,
          );
        }
      }
    }
    triggerEventCount += result.triggerEvents.length;
    for (const event of result.triggerEvents) {
      if (event.type === "enter") triggerEnterCount += 1;
      else if (event.type === "stay") triggerStayCount += 1;
      else if (event.type === "exit") triggerExitCount += 1;
    }
    options.applyStates(latest);
    if (options.pendulumSwing) {
      const swing = options.pendulumSwing(latest);
      if (Number.isFinite(swing)) maxPendulumSwing = Math.max(maxPendulumSwing, swing);
    }
  };

  const frame = (now: number) => {
    if (disposed) return;
    const delta = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (!paused) {
      for (let index = 0; index < contactMarkers.length; index += 1) {
        if (markerLife[index]! > 0) {
          markerLife[index] = markerLife[index]! - delta;
          if (markerLife[index]! <= 0) {
            markerLife[index] = 0;
            contactMarkers[index]!.visible = false;
            contactNormalLines[index]!.visible = false;
            contactImpulseLines[index]!.visible = false;
          }
        }
      }
      accumulator += delta;
      let stepped = 0;
      while (accumulator >= options.fixedDeltaSeconds && stepped < MAX_STEPS_PER_FRAME) {
        try {
          performStep();
        } catch {
          break;
        }
        accumulator -= options.fixedDeltaSeconds;
        stepped += 1;
      }
      if (stepped === MAX_STEPS_PER_FRAME) accumulator = 0;
    }
    raf = window.requestAnimationFrame(frame);
  };
  raf = window.requestAnimationFrame(frame);

  return {
    snapshot() {
      const activeContactMarkers = contactMarkers.reduce((count, marker) => count + (marker.visible ? 1 : 0), 0);
      return {
        active: !disposed,
        mode: options.mode,
        bodyCount: options.bodyCount,
        stepIndex,
        elapsedSeconds,
        zeroGravity,
        paused,
        contactEventCount,
        contactSolveCount,
        triggerEventCount,
        triggerEnterCount,
        triggerStayCount,
        triggerExitCount,
        activeContactMarkers,
        activeContactVectors: contactNormalLines.reduce((count, line) => count + (line.visible ? 1 : 0), 0),
        maxContactImpulse,
        constraintCount: session.constraintCount,
        maxPendulumSwing,
        wireframe,
        wireframeBodyCount: options.wireSegments.reduce((count, wire) => count + (wire.visible ? 1 : 0), 0),
      };
    },
    burst() {
      if (disposed) return;
      for (const index of options.burstBodyIndices) {
        const angle = index * 2.399963;
        const horizontal = 2.2 + (index % 4) * 0.5;
        const upward = 3.3 + (index % 5) * 0.42;
        session.applyCommand({
          step: 0,
          kind: "setVelocity",
          body: index,
          value: { x: Math.cos(angle) * horizontal, y: upward, z: Math.sin(angle) * horizontal },
        });
      }
    },
    setZeroGravity(enabled: boolean) {
      if (disposed) return;
      zeroGravity = enabled === true;
      session.applyCommand({
        step: 0,
        kind: "setGravity",
        value: zeroGravity ? { x: 0, y: 0, z: 0 } : { ...options.gravity },
      });
    },
    setPaused(enabled: boolean) {
      if (disposed) return;
      paused = enabled === true;
      if (paused) accumulator = 0;
    },
    setWireframe(enabled: boolean) {
      if (disposed) return;
      wireframe = enabled === true;
      for (const wire of options.wireSegments) wire.visible = wireframe;
    },
    stepOnce() {
      if (disposed) return;
      performStep();
      accumulator = 0;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (raf !== null) window.cancelAnimationFrame(raf);
      raf = null;
      options.scene.remove(group);
      group.traverse(disposeRenderable);
      options.disposeOwned();
      session.dispose();
    },
  };
}

async function attachDemoPhysicsPie(scene: Scene): Promise<PhysicsPieHandle> {
  const items = createLayout();
  const group = new Group();
  group.name = "gloaming-pie-bodies";
  const meshes: Array<Mesh | null> = [];
  const wireSegments: LineSegments[] = [];
  const wireMaterial = new LineBasicMaterial({ color: WIRE_COLOR, transparent: true, opacity: WIRE_OPACITY, depthTest: false });
  items.forEach((item, index) => {
    if (item.kind === "ground") {
      meshes.push(null);
      return;
    }
    let geometry: BoxGeometry | SphereGeometry;
    if (item.kind === "box" || item.kind === "trigger" || item.kind === "anchor" || item.kind === "rod") {
      geometry = new BoxGeometry(item.body.params[0]! * 2, item.body.params[1]! * 2, item.body.params[2]! * 2);
    } else {
      geometry = new SphereGeometry(item.body.params[0]!, 16, 12);
    }
    const material = new MeshStandardMaterial(
      item.kind === "trigger"
        ? {
            color: item.color,
            emissive: item.color,
            emissiveIntensity: 0.45,
            roughness: 0.4,
            metalness: 0,
            transparent: true,
            opacity: 0.18,
            depthWrite: false,
          }
        : {
            color: item.color,
            roughness: item.kind === "box" || item.kind === "rod" ? 0.48 : 0.36,
            metalness: item.kind === "box" || item.kind === "rod" || item.kind === "anchor" ? 0.22 : 0.05,
            emissive: item.kind === "rod" ? item.color : 0x000000,
            emissiveIntensity: item.kind === "rod" ? 0.25 : 0,
          },
    );
    const mesh = new Mesh(geometry, material);
    mesh.name =
      item.kind === "trigger"
        ? "pie-trigger-zone"
        : item.kind === "anchor"
          ? "pie-hinge-anchor"
          : item.kind === "rod"
            ? "pie-hinge-rod"
            : `pie-body-${index}`;
    const isBox = item.kind === "box" || item.kind === "trigger" || item.kind === "anchor" || item.kind === "rod";
    const wire = new LineSegments(isBox ? new EdgesGeometry(geometry) : new WireframeGeometry(geometry), wireMaterial);
    wire.name = `pie-wire-${index}`;
    wire.visible = false;
    wire.renderOrder = 3;
    mesh.add(wire);
    wireSegments.push(wire);
    group.add(mesh);
    meshes.push(mesh);
  });
  scene.add(group);

  const PENDULUM_PIVOT = { x: 2.25, y: 5.12, z: 0 };
  const ROD_INDEX = items.length - 1;
  const ANCHOR_INDEX = ROD_INDEX - 1;
  const burstBodyIndices = items.flatMap((item, index) => (index > 0 && item.body.motion === "dynamic" ? [index] : []));
  const disposeOwned = () => {
    scene.remove(group);
    group.traverse(disposeRenderable);
  };
  try {
    return await createPieCore({
      scene,
      mode: "demo",
      bodyCount: items.length,
      fixedDeltaSeconds: FIXED_DELTA,
      gravity: { x: 0, y: GRAVITY_Y, z: 0 },
      definition: {
        fixedDeltaSeconds: FIXED_DELTA,
        gravity: { x: 0, y: GRAVITY_Y, z: 0 },
        solver: { velocitySteps: 12 },
        bodies: items.map((item) => item.body),
      },
      initialCommands: [
        { step: 0, kind: "addHingeConstraint", body: ANCHOR_INDEX, bodyB: ROD_INDEX, value: PENDULUM_PIVOT, pointB: PENDULUM_PIVOT, axis: { x: 0, y: 0, z: 1 }, limitMin: -1.2, limitMax: 1.2 },
        { step: 0, kind: "setVelocity", body: ROD_INDEX, value: { x: 1.8, y: 0, z: 0 } },
      ],
      burstBodyIndices,
      wireSegments,
      applyStates(states) {
        for (let index = 1; index < meshes.length; index += 1) {
          const mesh = meshes[index];
          const state = states[index];
          if (mesh && state) applyState(mesh, state);
        }
      },
      pendulumSwing(states) {
        const rodState = states[ROD_INDEX];
        return rodState ? Math.abs(rodState.position.x - PENDULUM_PIVOT.x) : 0;
      },
      disposeOwned,
    });
  } catch (issue) {
    disposeOwned();
    throw issue;
  }
}

async function attachScenePhysicsPie(scene: Scene, world: ScenePhysicsWorldDefinition): Promise<PhysicsPieHandle> {
  const nodeById = new Map<string, Object3D>();
  scene.traverse((object) => {
    const raw = (object.userData as Record<string, unknown>).gloamingLegend;
    const legendaryId = typeof raw === "object" && raw !== null && typeof (raw as { id?: unknown }).id === "string"
      ? (raw as { id: string }).id
      : "";
    const nodeId = legendaryId.length > 0 ? legendaryId : object.name;
    if (nodeId.length > 0 && !nodeById.has(nodeId)) nodeById.set(nodeId, object);
  });
  const nodes: Object3D[] = [];
  const wireSegments: LineSegments[] = [];
  const wireMaterial = new LineBasicMaterial({ color: WIRE_COLOR, transparent: true, opacity: WIRE_OPACITY, depthTest: false });
  const cleanupWires = () => {
    for (const wire of wireSegments) {
      wire.removeFromParent();
      wire.geometry.dispose();
    }
    wireMaterial.dispose();
  };
  try {
    world.bodies.forEach((body, index) => {
      const node = nodeById.get(body.nodeId);
      if (!node) throw new Error(`Physics body node '${body.nodeId}' is missing from the loaded scene.`);
      nodes.push(node);
      if (body.shape === "plane") return;
      const geometry = body.shape === "box"
        ? new BoxGeometry(body.params[0]! * 2, body.params[1]! * 2, body.params[2]! * 2)
        : new SphereGeometry(body.params[0]!, 16, 12);
      const wireGeometry = body.shape === "box" ? new EdgesGeometry(geometry) : new WireframeGeometry(geometry);
      geometry.dispose();
      const wire = new LineSegments(wireGeometry, wireMaterial);
      wire.name = `pie-wire-${index}`;
      wire.visible = false;
      wire.renderOrder = 3;
      const sx = node.scale.x === 0 ? 1 : node.scale.x;
      const sy = node.scale.y === 0 ? 1 : node.scale.y;
      const sz = node.scale.z === 0 ? 1 : node.scale.z;
      wire.scale.set(1 / sx, 1 / sy, 1 / sz);
      node.add(wire);
      wireSegments.push(wire);
    });

    const worldPosition = new Vector3();
    const worldQuaternion = new Quaternion();
    const parentQuaternion = new Quaternion();
    return await createPieCore({
      scene,
      mode: "scene",
      bodyCount: world.bodies.length,
      fixedDeltaSeconds: world.fixedDeltaSeconds,
      gravity: world.gravity,
      definition: {
        fixedDeltaSeconds: world.fixedDeltaSeconds,
        gravity: world.gravity,
        ...(world.collisionMatrix ? { collisionMatrix: world.collisionMatrix } : {}),
        ...(world.solver ? { solver: world.solver } : {}),
        bodies: world.bodies,
      },
      initialCommands: world.commands,
      burstBodyIndices: world.bodies.flatMap((body, index) => (body.motion === "dynamic" ? [index] : [])),
      wireSegments,
      applyStates(states) {
        for (let index = 0; index < nodes.length; index += 1) {
          const state = states[index];
          const node = nodes[index];
          const body = world.bodies[index];
          if (!state || !node || !body || body.motion === "static") continue;
          applySceneBodyState(node, state, worldPosition, worldQuaternion, parentQuaternion);
        }
      },
      disposeOwned: cleanupWires,
    });
  } catch (issue) {
    cleanupWires();
    throw issue;
  }
}

/**
 * Builds the live Jolt WASM session and attaches it to the three.js scene. Scenes with GLB physics metadata run
 * their own colliders and move their scene nodes; scenes without metadata use the deterministic demo pile.
 * `dispose()` stops stepping, removes/disposes owned meshes and destroys the WASM world.
 */
export async function attachPhysicsPie(scene: Scene): Promise<PhysicsPieHandle> {
  const sceneWorld = buildScenePhysicsWorld(scene);
  if (sceneWorld.bodies.length > 0) return attachScenePhysicsPie(scene, sceneWorld);
  return attachDemoPhysicsPie(scene);
}
