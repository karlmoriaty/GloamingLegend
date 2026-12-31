// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
// Type declarations for the Emscripten-generated gloaming_jolt.js module (built by tools/build-jolt-wasm.ps1).

export interface GloamingJoltModule {
  HEAPF32: Float32Array;
  HEAP32: Int32Array;
  HEAPU32: Uint32Array;
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
  _gj_version(): number;
  _gj_last_error(): number;
  _gj_world_create(gx: number, gy: number, gz: number): number;
  _gj_world_destroy(world: number): void;
  _gj_world_set_gravity(world: number, gx: number, gy: number, gz: number): void;
  _gj_world_step(world: number, deltaSeconds: number): void;
  _gj_world_set_solver_settings(
    world: number,
    velocitySteps: number,
    positionSteps: number,
    baumgarte: number,
    speculativeContactDistance: number,
    penetrationSlop: number,
    minVelocityForRestitution: number,
    timeBeforeSleep: number,
    pointVelocitySleepThreshold: number,
  ): number;
  _gj_world_get_trigger_events(world: number, types: number, bodyA: number, bodyB: number, maxEvents: number): number;
  _gj_world_get_contact_events(
    world: number,
    types: number,
    bodyA: number,
    bodyB: number,
    points: number,
    normals: number,
    penetrations: number,
    impulses: number,
    maxEvents: number,
  ): number;
  _gj_world_cast_ray(world: number, origin: number, direction: number, maxDistance: number, layerMask: number, outDistance: number, outBodyId: number): number;
  _gj_world_cast_ray_layers(world: number, origin: number, direction: number, maxDistance: number, collisionLayerMask: number, outDistance: number, outBodyId: number): number;
  _gj_world_reset_collision_groups(world: number): number;
  _gj_world_set_collision_group(world: number, layerA: number, layerB: number, collide: number): number;
  _gj_world_add_body(
    world: number,
    shape: number,
    params: number,
    motion: number,
    position: number,
    rotation: number,
    friction: number,
    restitution: number,
    collisionLayer: number,
    isSensor: number,
  ): number;
  _gj_world_add_convex_hull_body(
    world: number,
    points: number,
    pointCount: number,
    motion: number,
    position: number,
    rotation: number,
    friction: number,
    restitution: number,
    collisionLayer: number,
    isSensor: number,
  ): number;
  _gj_world_add_mesh_body(
    world: number,
    vertices: number,
    vertexCount: number,
    indices: number,
    indexCount: number,
    motion: number,
    position: number,
    rotation: number,
    friction: number,
    restitution: number,
    collisionLayer: number,
    isSensor: number,
  ): number;
  _gj_world_remove_body(world: number, bodyId: number): number;
  _gj_world_set_linear_velocity(world: number, bodyId: number, x: number, y: number, z: number): number;
  _gj_world_apply_impulse(world: number, bodyId: number, x: number, y: number, z: number): number;
  _gj_world_set_angular_velocity(world: number, bodyId: number, x: number, y: number, z: number): number;
  _gj_world_apply_torque(world: number, bodyId: number, x: number, y: number, z: number): number;
  _gj_world_move_kinematic(world: number, bodyId: number, position: number, rotation: number): number;
  _gj_world_get_transform(world: number, bodyId: number, outPosition: number, outRotation: number): number;
  _gj_world_get_linear_velocity(world: number, bodyId: number, outVelocity: number): number;
  _gj_world_is_active(world: number, bodyId: number): number;
  _gj_world_set_body_damping(world: number, bodyId: number, linearDamping: number, angularDamping: number): number;
  _gj_world_body_count(world: number): number;
  _gj_world_add_distance_constraint(world: number, body1: number, body2: number, point1: number, point2: number, minDistance: number, maxDistance: number): number;
  _gj_world_add_distance_constraint_spring(world: number, body1: number, body2: number, point1: number, point2: number, minDistance: number, maxDistance: number, springFrequency: number, springDamping: number): number;
  _gj_world_add_point_constraint(world: number, body1: number, body2: number, point1: number, point2: number): number;
  _gj_world_add_hinge_constraint(world: number, body1: number, body2: number, point1: number, point2: number, axis: number): number;
  _gj_world_add_hinge_constraint_limited(world: number, body1: number, body2: number, point1: number, point2: number, axis: number, minAngle: number, maxAngle: number): number;
  _gj_world_add_slider_constraint(world: number, body1: number, body2: number, point1: number, point2: number, axis: number): number;
  _gj_world_add_slider_constraint_limited(world: number, body1: number, body2: number, point1: number, point2: number, axis: number, minLimit: number, maxLimit: number): number;
  _gj_world_add_six_dof_constraint(
    world: number,
    body1: number,
    body2: number,
    point1: number,
    point2: number,
    axisX: number,
    axisY: number,
    axisX2: number,
    axisY2: number,
    modes: number,
    minLimits: number,
    maxLimits: number,
    springFrequency: number,
    springDamping: number,
  ): number;
  _gj_world_remove_constraint(world: number, constraintId: number): number;
  _gj_world_constraint_count(world: number): number;
}

declare const createGloamingJolt: (moduleArg?: Record<string, unknown>) => Promise<GloamingJoltModule>;
export default createGloamingJolt;
