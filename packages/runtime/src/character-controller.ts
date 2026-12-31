// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import type { WasmPhysicsSession, WasmVec3 } from "./physics-wasm";

const DEFAULT_RADIUS = 0.35;
const DEFAULT_HEIGHT = 1.8;
const DEFAULT_GRAVITY = -9.81;
const DEFAULT_JUMP_SPEED = 5.2;
const DEFAULT_GROUND_PROBE = 0.1;
const DEFAULT_SKIN_WIDTH = 0.01;
const DEFAULT_LAYER_MASK = 0xffffffff;
const MAX_SUBSTEP_SECONDS = 1 / 60;

export interface CharacterMoveInput {
  /** Desired horizontal velocity in world units per second. */
  velocity?: { x: number; z: number };
  /** Requests a jump on the first substep when grounded. */
  jump?: boolean;
}

export interface CharacterControllerState {
  /** Capsule center in world space. */
  position: WasmVec3;
  velocity: WasmVec3;
  grounded: boolean;
}

export interface CharacterControllerOptions {
  session: WasmPhysicsSession;
  /** Initial capsule center in world space. */
  position: WasmVec3;
  radius?: number;
  /** Total capsule height; must be at least twice the radius. */
  height?: number;
  gravity?: number;
  jumpSpeed?: number;
  groundProbe?: number;
  skinWidth?: number;
  /** Collision layer mask passed to `session.castRay`. */
  layerMask?: number;
}

export interface CharacterController {
  readonly radius: number;
  readonly height: number;
  readonly state: CharacterControllerState;
  update(deltaSeconds: number, input?: CharacterMoveInput): CharacterControllerState;
  /** Moves the capsule center immediately and clears velocity. */
  teleport(position: WasmVec3): void;
}

function assertFiniteVec(value: WasmVec3, label: string): void {
  if (
    !Number.isFinite(value.x) ||
    !Number.isFinite(value.y) ||
    !Number.isFinite(value.z)
  ) {
    throw new Error(`${label} must be a finite vector.`);
  }
}

function assertNonNegative(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${label} must be a finite non-negative number.`);
}

function assertPositive(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be a finite positive number.`);
}

/**
 * Capsule character controller driven by `castRay` queries against a live WASM physics session.
 * The controller is not added as a physics body; static/dynamic world bodies provide collision geometry.
 */
export function createCharacterController(options: CharacterControllerOptions): CharacterController {
  const radius = options.radius ?? DEFAULT_RADIUS;
  const height = options.height ?? DEFAULT_HEIGHT;
  const gravity = options.gravity ?? DEFAULT_GRAVITY;
  const jumpSpeed = options.jumpSpeed ?? DEFAULT_JUMP_SPEED;
  const groundProbe = options.groundProbe ?? DEFAULT_GROUND_PROBE;
  const skinWidth = options.skinWidth ?? DEFAULT_SKIN_WIDTH;
  const layerMask = options.layerMask ?? DEFAULT_LAYER_MASK;

  assertPositive(radius, "Character radius");
  assertPositive(height, "Character height");
  if (height < radius * 2) throw new Error("Character height must be at least twice the radius.");
  if (!Number.isFinite(gravity)) throw new Error("Character gravity must be finite.");
  assertNonNegative(jumpSpeed, "Character jumpSpeed");
  assertNonNegative(groundProbe, "Character groundProbe");
  assertNonNegative(skinWidth, "Character skinWidth");
  if (!Number.isInteger(layerMask) || layerMask < 0 || layerMask > 0xffffffff) {
    throw new Error("Character layerMask must be a 32-bit unsigned integer.");
  }
  assertFiniteVec(options.position, "Character position");

  const halfHeight = height / 2;
  const position: WasmVec3 = { ...options.position };
  const velocity: WasmVec3 = { x: 0, y: 0, z: 0 };
  let grounded = false;

  const castDown = (maxDistance: number) =>
    options.session.castRay(position, { x: 0, y: -1, z: 0 }, maxDistance, layerMask);
  const castUp = (maxDistance: number) =>
    options.session.castRay(position, { x: 0, y: 1, z: 0 }, maxDistance, layerMask);

  function moveHorizontalAxis(axis: "x" | "z", delta: number): void {
    if (delta === 0) return;
    const direction = delta > 0 ? 1 : -1;
    const travel = Math.abs(delta);
    const rayDirection: WasmVec3 =
      axis === "x" ? { x: direction, y: 0, z: 0 } : { x: 0, y: 0, z: direction };
    const maxDistance = travel + radius + skinWidth;
    const perpendicular = radius * 0.75;
    const heights = [position.y, position.y + halfHeight - radius, position.y - halfHeight + radius];
    const offsets = [-perpendicular, 0, perpendicular];
    let nearestHit = Number.POSITIVE_INFINITY;

    for (const heightLevel of heights) {
      for (const offset of offsets) {
        const origin: WasmVec3 =
          axis === "x"
            ? { x: position.x, y: heightLevel, z: position.z + offset }
            : { x: position.x + offset, y: heightLevel, z: position.z };
        const hit = options.session.castRay(origin, rayDirection, maxDistance, layerMask);
        if (hit && hit.distance < nearestHit) nearestHit = hit.distance;
      }
    }

    if (nearestHit !== Number.POSITIVE_INFINITY) {
      const freeTravel = Math.max(0, nearestHit - radius - skinWidth);
      if (travel > freeTravel) {
        if (axis === "x") {
          position.x += direction * freeTravel;
          velocity.x = 0;
        } else {
          position.z += direction * freeTravel;
          velocity.z = 0;
        }
        return;
      }
    }

    if (axis === "x") position.x += delta;
    else position.z += delta;
  }

  function moveVertical(deltaSeconds: number): void {
    const proposal = velocity.y * deltaSeconds;
    if (proposal > 0) {
      const hit = castUp(halfHeight + proposal + skinWidth * 2);
      if (hit) {
        const freeRise = Math.max(0, hit.distance - halfHeight - skinWidth);
        if (freeRise < proposal) {
          position.y += freeRise;
          velocity.y = 0;
        } else {
          position.y += proposal;
        }
      } else {
        position.y += proposal;
      }
      grounded = false;
      return;
    }

    const hit = castDown(halfHeight + skinWidth + Math.max(groundProbe, -proposal));
    if (hit) {
      const targetCenterY = hit.point.y + halfHeight + skinWidth;
      const distanceAboveGround = position.y - targetCenterY;
      if (distanceAboveGround <= Math.max(groundProbe, -proposal)) {
        position.y = targetCenterY;
        velocity.y = 0;
        grounded = true;
        return;
      }
    }
    position.y += proposal;
    grounded = false;
  }

  function simulateSubstep(deltaSeconds: number, input: CharacterMoveInput | undefined, allowJump: boolean): void {
    if (input?.velocity !== undefined) {
      const { x, z } = input.velocity;
      if (!Number.isFinite(x) || !Number.isFinite(z)) {
        throw new Error("Character move velocity must be finite.");
      }
      velocity.x = x;
      velocity.z = z;
    } else {
      velocity.x = 0;
      velocity.z = 0;
    }

    if (allowJump && input?.jump === true && grounded) {
      velocity.y = jumpSpeed;
      grounded = false;
    }

    moveHorizontalAxis("x", velocity.x * deltaSeconds);
    moveHorizontalAxis("z", velocity.z * deltaSeconds);
    velocity.y += gravity * deltaSeconds;
    moveVertical(deltaSeconds);
  }

  const snapshot = (): CharacterControllerState => ({
    position: { ...position },
    velocity: { ...velocity },
    grounded,
  });

  return {
    radius,
    height,
    get state(): CharacterControllerState {
      return snapshot();
    },
    update(deltaSeconds: number, input?: CharacterMoveInput): CharacterControllerState {
      assertPositive(deltaSeconds, "Character deltaSeconds");
      const substeps = Math.max(1, Math.ceil(deltaSeconds / MAX_SUBSTEP_SECONDS));
      const stepSeconds = deltaSeconds / substeps;
      for (let index = 0; index < substeps; index += 1) {
        simulateSubstep(stepSeconds, input, index === 0);
      }
      return snapshot();
    },
    teleport(next: WasmVec3): void {
      assertFiniteVec(next, "Character teleport position");
      position.x = next.x;
      position.y = next.y;
      position.z = next.z;
      velocity.x = 0;
      velocity.y = 0;
      velocity.z = 0;
      grounded = false;
    },
  };
}
