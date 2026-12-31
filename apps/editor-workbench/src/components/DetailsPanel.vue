<script setup lang="ts">
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { computed, reactive, watch } from "vue";
import type { AlphaMode, CameraKind, LightKind, PhysicsMotionKind, PostSettingsDto, ToneMappingKind } from "../bridge/protocol";
import { useWorkbench } from "../state/injection";

const store = useWorkbench();
const selection = computed(() => store.state.snapshot?.selection ?? null);
const world = computed(() => store.state.snapshot?.world ?? null);
const physics = computed(() => store.state.snapshot?.physics ?? null);
const readOnly = computed(() => {
  const current = selection.value;
  if (!current) return true;
  return current.readOnly || store.isLocked(current.nodeId);
});

const toneOptions: Array<{ value: ToneMappingKind; label: string }> = [
  { value: "linear", label: "Linear" },
  { value: "aces", label: "ACES" },
  { value: "agx", label: "AgX" },
  { value: "reinhard", label: "Reinhard" },
];
const lightKinds: LightKind[] = ["directional", "point", "spot"];
const cameraKinds: CameraKind[] = ["perspective", "orthographic"];
const alphaModes: AlphaMode[] = ["opaque", "mask", "blend"];
const motionKinds: PhysicsMotionKind[] = ["static", "dynamic", "kinematic"];
const presets = [
  { id: "studio", label: "Studio" },
  { id: "sunset", label: "Sunset" },
  { id: "night", label: "Night" },
];

const transformDraft = reactive({
  translation: [0, 0, 0] as number[],
  rotation: [0, 0, 0, 1] as number[],
  scale: [1, 1, 1] as number[],
});
const lightDraft = reactive({
  kind: "point" as LightKind,
  color: [1, 1, 1] as number[],
  intensity: 1,
  range: null as number | null,
  innerConeAngle: null as number | null,
  outerConeAngle: null as number | null,
});
const cameraDraft = reactive({
  kind: "perspective" as CameraKind,
  aspectRatio: null as number | null,
  yfov: null as number | null,
  znear: null as number | null,
  zfar: null as number | null,
  xmag: null as number | null,
  ymag: null as number | null,
});
const materialDraft = reactive({
  id: "",
  name: "",
  baseColor: [1, 1, 1, 1] as number[],
  metallic: 0,
  roughness: 1,
  emissive: [0, 0, 0] as number[],
  doubleSided: false,
  alphaMode: "opaque" as AlphaMode,
  alphaCutoff: null as number | null,
  emissiveStrength: 1,
  clearcoat: 0,
  clearcoatRoughness: 0,
});
const worldDraft = reactive({
  ambientIntensity: 0.2,
  exposure: 1,
  toneMapping: "linear" as ToneMappingKind,
  hdri: "",
  environmentIntensity: 1,
  rotationY: 0,
});
const postDraft = reactive({
  enabled: false,
  bloomEnabled: false,
  bloomThreshold: 0.8,
  bloomStrength: 0.35,
  bloomRadius: 0.4,
  aoEnabled: false,
  aoRadius: 0.25,
  aoIntensity: 1,
  dofEnabled: false,
  smaa: true,
  vignette: 0,
  grain: 0,
});
const physicsDraft = reactive({
  enabled: false,
  gravity: [0, -9.81, 0] as number[],
  fixedDeltaSeconds: 1 / 60,
});
const MASK_MAX = 0xffffffff;
const allLayerMasks = (): number[] => Array.from({ length: 32 }, () => MASK_MAX);
const matrixDraft = reactive({
  enabled: false,
  masks: allLayerMasks(),
});
const solverDraft = reactive({
  enabled: false,
  velocitySteps: 10,
  positionSteps: 2,
  baumgarte: 0.2,
  speculativeContactDistance: 0.02,
  penetrationSlop: 0.02,
  minVelocityForRestitution: 1.0,
  timeBeforeSleep: 0.5,
  pointVelocitySleepThreshold: 0.03,
});
const jointsDraft = reactive({
  text: "[]",
  error: "",
  dirty: false,
});
const physicsBodyDraft = reactive({
  enabled: false,
  motion: "static" as PhysicsMotionKind,
  friction: 0.5,
  restitution: 0,
  linearDamping: 0.05,
  angularDamping: 0.05,
  collisionLayer: 0,
  trigger: false,
});
const physicsSummary = computed(() => {
  const current = physics.value;
  if (!current || !current.enabled) return "物理未启用";
  return `关节 ${current.jointCount} · 碰撞矩阵 ${current.hasCollisionMatrix ? "已配置" : "默认"} · 求解器 ${current.hasSolver ? "已配置" : "默认"}`;
});
const textureSummary = computed(() => {
  const textures = selection.value?.material?.textures;
  if (!textures) return "无（贴图槽只读，资产解析在 M12 资产库接入）";
  const entries = Object.entries(textures).filter(([, value]) => typeof value === "string" && value.length > 0);
  return entries.length > 0 ? entries.map(([slot, assetId]) => `${slot}=${assetId}`).join(" · ") : "无（贴图槽只读，资产解析在 M12 资产库接入）";
});

watch(
  selection,
  (next) => {
    if (!next) return;
    transformDraft.translation = [...next.transform.translation];
    transformDraft.rotation = [...next.transform.rotation];
    transformDraft.scale = [...next.transform.scale];
    if (next.light) {
      lightDraft.kind = next.light.kind;
      lightDraft.color = [...next.light.color];
      lightDraft.intensity = next.light.intensity;
      lightDraft.range = next.light.range;
      lightDraft.innerConeAngle = next.light.innerConeAngle;
      lightDraft.outerConeAngle = next.light.outerConeAngle;
    }
    if (next.camera) {
      cameraDraft.kind = next.camera.kind;
      cameraDraft.aspectRatio = next.camera.aspectRatio;
      cameraDraft.yfov = next.camera.yfov;
      cameraDraft.znear = next.camera.znear;
      cameraDraft.zfar = next.camera.zfar;
      cameraDraft.xmag = next.camera.xmag;
      cameraDraft.ymag = next.camera.ymag;
    }
    if (next.material) {
      materialDraft.id = next.material.id;
      materialDraft.name = next.material.name;
      materialDraft.baseColor = [...next.material.baseColor];
      materialDraft.metallic = next.material.metallic;
      materialDraft.roughness = next.material.roughness;
      materialDraft.emissive = [...next.material.emissive];
      materialDraft.doubleSided = next.material.doubleSided;
      materialDraft.alphaMode = next.material.alphaMode;
      materialDraft.alphaCutoff = next.material.alphaCutoff;
      materialDraft.emissiveStrength = next.material.emissiveStrength;
      materialDraft.clearcoat = next.material.clearcoat;
      materialDraft.clearcoatRoughness = next.material.clearcoatRoughness;
    }
    if (next.physicsBody) {
      physicsBodyDraft.enabled = true;
      physicsBodyDraft.motion = next.physicsBody.motion;
      physicsBodyDraft.friction = next.physicsBody.friction;
      physicsBodyDraft.restitution = next.physicsBody.restitution;
      physicsBodyDraft.linearDamping = next.physicsBody.linearDamping;
      physicsBodyDraft.angularDamping = next.physicsBody.angularDamping;
      physicsBodyDraft.collisionLayer = next.physicsBody.collisionLayer;
      physicsBodyDraft.trigger = next.physicsBody.trigger;
    } else {
      physicsBodyDraft.enabled = false;
      physicsBodyDraft.motion = "static";
      physicsBodyDraft.friction = 0.5;
      physicsBodyDraft.restitution = 0;
      physicsBodyDraft.linearDamping = 0.05;
      physicsBodyDraft.angularDamping = 0.05;
      physicsBodyDraft.collisionLayer = 0;
      physicsBodyDraft.trigger = false;
    }
  },
  { immediate: true, deep: true },
);

watch(
  world,
  (next) => {
    if (!next) return;
    worldDraft.ambientIntensity = next.ambientIntensity;
    worldDraft.exposure = next.exposure;
    worldDraft.toneMapping = next.toneMapping;
    worldDraft.hdri = next.hdri ?? "";
    worldDraft.environmentIntensity = next.environmentIntensity;
    worldDraft.rotationY = next.rotationY;
    const post = next.post;
    postDraft.enabled = post !== null;
    postDraft.bloomEnabled = post?.bloom !== null && post?.bloom !== undefined;
    if (post?.bloom) {
      postDraft.bloomThreshold = post.bloom.threshold;
      postDraft.bloomStrength = post.bloom.strength;
      postDraft.bloomRadius = post.bloom.radius;
    }
    postDraft.aoEnabled = post?.ao !== null && post?.ao !== undefined;
    if (post?.ao) {
      postDraft.aoRadius = post.ao.radius;
      postDraft.aoIntensity = post.ao.intensity;
    }
    postDraft.dofEnabled = post?.dof?.enabled === true;
    if (post?.smaa !== undefined) postDraft.smaa = post.smaa;
    if (post) {
      postDraft.vignette = post.vignette;
      postDraft.grain = post.grain;
    }
  },
  { immediate: true, deep: true },
);

watch(
  physics,
  (next) => {
    if (!next) return;
    physicsDraft.enabled = next.enabled;
    physicsDraft.gravity = [...next.gravity];
    physicsDraft.fixedDeltaSeconds = next.fixedDeltaSeconds;
    if (!jointsDraft.dirty) {
      jointsDraft.text = JSON.stringify(next.joints, null, 2);
    }
    if (next.collisionMatrix) {
      matrixDraft.enabled = true;
      matrixDraft.masks.splice(0, 32, ...next.collisionMatrix);
    } else {
      matrixDraft.enabled = false;
      matrixDraft.masks.splice(0, 32, ...allLayerMasks());
    }
    if (next.solver) {
      solverDraft.enabled = true;
      solverDraft.velocitySteps = next.solver.velocitySteps;
      solverDraft.positionSteps = next.solver.positionSteps;
      solverDraft.baumgarte = next.solver.baumgarte;
      solverDraft.speculativeContactDistance = next.solver.speculativeContactDistance;
      solverDraft.penetrationSlop = next.solver.penetrationSlop;
      solverDraft.minVelocityForRestitution = next.solver.minVelocityForRestitution;
      solverDraft.timeBeforeSleep = next.solver.timeBeforeSleep;
      solverDraft.pointVelocitySleepThreshold = next.solver.pointVelocitySleepThreshold;
    } else {
      solverDraft.enabled = false;
      solverDraft.velocitySteps = 10;
      solverDraft.positionSteps = 2;
      solverDraft.baumgarte = 0.2;
      solverDraft.speculativeContactDistance = 0.02;
      solverDraft.penetrationSlop = 0.02;
      solverDraft.minVelocityForRestitution = 1.0;
      solverDraft.timeBeforeSleep = 0.5;
      solverDraft.pointVelocitySleepThreshold = 0.03;
    }
  },
  { immediate: true, deep: true },
);

function inputText(event: Event): string {
  return (event.target as HTMLInputElement | HTMLSelectElement).value;
}

function inputNumberOrNull(event: Event): number | null {
  const raw = inputText(event).trim();
  if (raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function commitRename(event: Event): void {
  const current = selection.value;
  if (!current || readOnly.value) return;
  const name = inputText(event).trim();
  if (name.length === 0 || name === current.name) return;
  void store.execute("renameNode", { nodeId: current.nodeId, name }, "重命名节点");
}

function commitTransform(): void {
  const current = selection.value;
  if (!current || readOnly.value) return;
  void store.updateNodeTransform(current.nodeId, {
    translation: transformDraft.translation.map(Number),
    rotation: transformDraft.rotation.map(Number),
    scale: transformDraft.scale.map(Number),
  });
}

function commitLight(property: string, value: unknown): void {
  const current = selection.value;
  if (!current || readOnly.value) return;
  void store.execute("setLightProperty", { nodeId: current.nodeId, property, value }, `修改灯光 ${property}`);
}

function commitCamera(property: string, value: unknown): void {
  const current = selection.value;
  if (!current || readOnly.value) return;
  void store.execute("setCameraProperty", { nodeId: current.nodeId, property, value }, `修改相机 ${property}`);
}

function commitMaterial(property: string, value: unknown): void {
  const current = selection.value;
  if (!current?.material || readOnly.value) return;
  void store.execute("setMaterialProperty", { materialId: current.material.id, property, value }, `修改材质 ${property}`);
}

function commitWorld(): void {
  const hdri = worldDraft.hdri.trim();
  void store.updateWorld({
    ambientIntensity: worldDraft.ambientIntensity,
    exposure: worldDraft.exposure,
    toneMapping: worldDraft.toneMapping,
    hdri: hdri.length > 0 ? hdri : null,
    environmentIntensity: Number(worldDraft.environmentIntensity),
    rotationY: Number(worldDraft.rotationY),
  });
}

function postPayload(): PostSettingsDto | null {
  if (!postDraft.enabled) return null;
  return {
    bloom: postDraft.bloomEnabled
      ? {
          threshold: Number(postDraft.bloomThreshold),
          strength: Number(postDraft.bloomStrength),
          radius: Number(postDraft.bloomRadius),
        }
      : null,
    ao: postDraft.aoEnabled
      ? { enabled: true, radius: Number(postDraft.aoRadius), intensity: Number(postDraft.aoIntensity) }
      : null,
    dof: postDraft.dofEnabled
      ? { enabled: true, focusDistance: 0.02, aperture: 0.0001, focalLength: 50 }
      : null,
    smaa: postDraft.smaa,
    vignette: Number(postDraft.vignette),
    grain: Number(postDraft.grain),
  };
}

function commitPost(): void {
  void store.updateWorld({ post: postPayload() });
}

function togglePost(): void {
  if (postDraft.enabled) {
    postDraft.enabled = false;
  } else {
    postDraft.enabled = true;
    postDraft.bloomEnabled = true;
    postDraft.bloomThreshold = 0.8;
    postDraft.bloomStrength = 0.35;
    postDraft.bloomRadius = 0.4;
    postDraft.aoEnabled = true;
    postDraft.aoRadius = 0.25;
    postDraft.aoIntensity = 1;
    postDraft.dofEnabled = false;
    postDraft.smaa = true;
    postDraft.vignette = 0.08;
    postDraft.grain = 0.02;
  }
  commitPost();
}

function commitPhysics(): void {
  if (!physicsDraft.enabled) {
    void store.execute("setPhysics", { enabled: false }, "关闭物理设置");
    return;
  }
  void store.execute(
    "setPhysics",
    {
      enabled: true,
      gravity: physicsDraft.gravity.map(Number),
      fixedDeltaSeconds: Number(physicsDraft.fixedDeltaSeconds),
    },
    "修改物理设置",
  );
}

function commitPhysicsSolver(): void {
  if (!physicsDraft.enabled) return;
  if (!solverDraft.enabled) {
    void store.execute("setPhysicsSolver", { enabled: false }, "关闭物理求解器");
    return;
  }
  void store.execute(
    "setPhysicsSolver",
    {
      enabled: true,
      velocitySteps: Number(solverDraft.velocitySteps),
      positionSteps: Number(solverDraft.positionSteps),
      baumgarte: Number(solverDraft.baumgarte),
      speculativeContactDistance: Number(solverDraft.speculativeContactDistance),
      penetrationSlop: Number(solverDraft.penetrationSlop),
      minVelocityForRestitution: Number(solverDraft.minVelocityForRestitution),
      timeBeforeSleep: Number(solverDraft.timeBeforeSleep),
      pointVelocitySleepThreshold: Number(solverDraft.pointVelocitySleepThreshold),
    },
    "修改物理求解器设置",
  );
}

function normalizeMask(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(Math.trunc(value), 0), MASK_MAX);
}

function hasLayerBit(mask: number, layer: number): boolean {
  return Math.floor(mask / 2 ** layer) % 2 === 1;
}

function withLayerBit(mask: number, layer: number, enabled: boolean): number {
  const bit = 2 ** layer;
  const current = hasLayerBit(mask, layer);
  if (current === enabled) return mask;
  return enabled ? mask + bit : mask - bit;
}

function commitPhysicsCollisionMatrix(): void {
  if (!physicsDraft.enabled) return;
  if (!matrixDraft.enabled) {
    void store.execute("setPhysicsCollisionMatrix", { enabled: false }, "关闭物理碰撞矩阵");
    return;
  }
  const masks = matrixDraft.masks.map(normalizeMask);
  matrixDraft.masks.splice(0, 32, ...masks);
  void store.execute("setPhysicsCollisionMatrix", { enabled: true, matrix: [...masks] }, "修改物理碰撞矩阵");
}

function commitCollisionMask(index: number): void {
  if (!physicsDraft.enabled || !matrixDraft.enabled) return;
  const masks = matrixDraft.masks.map(normalizeMask);
  const current = masks[index];
  for (let other = 0; other < 32; other++) {
    if (other === index) continue;
    masks[other] = withLayerBit(masks[other], index, hasLayerBit(current, other));
  }
  matrixDraft.masks.splice(0, 32, ...masks);
  void store.execute("setPhysicsCollisionMatrix", { enabled: true, matrix: [...masks] }, "修改物理碰撞矩阵");
}

async function commitPhysicsJoints(): Promise<void> {
  if (!physicsDraft.enabled) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(jointsDraft.text);
  } catch (error) {
    jointsDraft.error = `JSON 解析失败：${error instanceof Error ? error.message : String(error)}`;
    return;
  }
  if (!Array.isArray(parsed)) {
    jointsDraft.error = "约束必须是 JSON 数组。";
    return;
  }
  jointsDraft.error = "";
  const ok = await store.execute("setPhysicsJoints", { joints: parsed }, "修改物理约束");
  if (ok) {
    jointsDraft.dirty = false;
    jointsDraft.text = JSON.stringify(store.state.snapshot?.physics?.joints ?? [], null, 2);
  } else {
    jointsDraft.error = "约束校验失败，场景未修改。";
  }
}

function commitPhysicsBody(): void {  const current = selection.value;
  if (!current || readOnly.value || current.kind !== "mesh") return;
  if (!physicsBodyDraft.enabled) {
    void store.execute("setPhysicsBody", { nodeId: current.nodeId, enabled: false }, "关闭物理体");
    return;
  }
  void store.execute(
    "setPhysicsBody",
    {
      nodeId: current.nodeId,
      enabled: true,
      motion: physicsBodyDraft.motion,
      friction: Number(physicsBodyDraft.friction),
      restitution: Number(physicsBodyDraft.restitution),
      linearDamping: Number(physicsBodyDraft.linearDamping),
      angularDamping: Number(physicsBodyDraft.angularDamping),
      collisionLayer: Number(physicsBodyDraft.collisionLayer),
      trigger: physicsBodyDraft.trigger,
    },
    "修改物理体",
  );
}

function applyPreset(preset: string): void {
  void store.execute("applyLightingPreset", { preset }, `灯光预设 ${preset}`);
}
</script>

<template>
  <aside class="panel details" data-testid="details-panel">
    <header class="panel-header">
      <span class="panel-title">DETAILS</span>
      <span class="panel-subtitle">{{ selection ? "细节" : "World Settings" }}</span>
      <span v-if="selection" class="panel-count">{{ selection.kind }}</span>
    </header>

    <div v-if="!selection" class="details-body" data-testid="details-world">
      <section class="details-block">
        <h3>环境 · Environment</h3>
        <div class="field-row">
          <label for="world-tone">色调映射</label>
          <select id="world-tone" v-model="worldDraft.toneMapping" data-testid="world-tone" @change="commitWorld()">
            <option v-for="option in toneOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </div>
        <div class="field-row">
          <label for="world-exposure">曝光</label>
          <input id="world-exposure" v-model.number="worldDraft.exposure" type="number" step="0.05" data-testid="world-exposure" @change="commitWorld()" />
        </div>
        <div class="field-row">
          <label for="world-ambient">环境光强度</label>
          <input id="world-ambient" v-model.number="worldDraft.ambientIntensity" type="number" step="0.01" data-testid="world-ambient" @change="commitWorld()" />
        </div>
        <div class="field-row">
          <label>背景色</label>
          <span class="readonly-value">{{ world?.backgroundColor.join(", ") ?? "—" }}</span>
        </div>
        <div class="field-row">
          <label for="world-env-intensity">环境贴图强度</label>
          <input id="world-env-intensity" v-model.number="worldDraft.environmentIntensity" type="number" step="0.05" min="0" data-testid="world-environment-intensity" @change="commitWorld()" />
        </div>
        <div class="field-row">
          <label for="world-rotation">环境旋转 (rad)</label>
          <input id="world-rotation" v-model.number="worldDraft.rotationY" type="number" step="0.05" data-testid="world-rotation-y" @change="commitWorld()" />
        </div>
        <div class="field-row">
          <label for="world-hdri">HDRI 资产 ID</label>
          <input id="world-hdri" v-model="worldDraft.hdri" type="text" placeholder="留空表示无 HDRI" data-testid="world-hdri" @change="commitWorld()" />
        </div>
        <div class="field-row">
          <label>当前预设</label>
          <span class="readonly-value" data-testid="world-preset">{{ world?.preset ?? "—" }}</span>
        </div>
      </section>
      <section class="details-block" data-testid="world-post">
        <h3>后处理 · Post</h3>
        <div class="field-row">
          <label>{{ postDraft.enabled ? "后处理已启用" : "后处理未启用" }}</label>
          <button type="button" class="tool-button" data-testid="world-post-toggle" @click="togglePost()">
            {{ postDraft.enabled ? "清除后处理" : "启用后处理（默认）" }}
          </button>
        </div>
        <template v-if="postDraft.enabled">
          <div class="field-row">
            <label>Bloom</label>
            <input v-model="postDraft.bloomEnabled" type="checkbox" data-testid="world-bloom-enabled" @change="commitPost()" />
          </div>
          <template v-if="postDraft.bloomEnabled">
            <div class="field-row">
              <label for="world-bloom-strength">Bloom 强度</label>
              <input id="world-bloom-strength" v-model.number="postDraft.bloomStrength" type="number" step="0.05" min="0" data-testid="world-bloom-strength" @change="commitPost()" />
            </div>
            <div class="field-row">
              <label for="world-bloom-threshold">Bloom 阈值</label>
              <input id="world-bloom-threshold" v-model.number="postDraft.bloomThreshold" type="number" step="0.05" min="0" data-testid="world-bloom-threshold" @change="commitPost()" />
            </div>
          </template>
          <div class="field-row">
            <label>AO 环境光遮蔽</label>
            <input v-model="postDraft.aoEnabled" type="checkbox" data-testid="world-ao-enabled" @change="commitPost()" />
          </div>
          <template v-if="postDraft.aoEnabled">
            <div class="field-row">
              <label for="world-ao-intensity">AO 强度</label>
              <input id="world-ao-intensity" v-model.number="postDraft.aoIntensity" type="number" step="0.05" min="0" data-testid="world-ao-intensity" @change="commitPost()" />
            </div>
          </template>
          <div class="field-row">
            <label>SMAA 抗锯齿</label>
            <input v-model="postDraft.smaa" type="checkbox" data-testid="world-smaa" @change="commitPost()" />
          </div>
          <div class="field-row">
            <label for="world-vignette">暗角 Vignette</label>
            <input id="world-vignette" v-model.number="postDraft.vignette" type="number" step="0.02" min="0" max="1" data-testid="world-vignette" @change="commitPost()" />
          </div>
          <div class="field-row">
            <label for="world-grain">颗粒 Grain</label>
            <input id="world-grain" v-model.number="postDraft.grain" type="number" step="0.01" min="0" max="1" data-testid="world-grain" @change="commitPost()" />
          </div>
        </template>
        <p class="hint-text">后处理在 WebGL2 视口生效：low 档关闭整条链，medium 档保留 Bloom/SMAA/暗角/颗粒并跳过 AO/DOF。</p>
      </section>
      <section class="details-block" data-testid="world-physics">
        <h3>物理 · Physics</h3>
        <div class="field-row">
          <label>物理模拟</label>
          <input v-model="physicsDraft.enabled" type="checkbox" data-testid="world-physics-enabled" @change="commitPhysics()" />
        </div>
        <template v-if="physicsDraft.enabled">
          <div class="vector-row">
            <span class="vector-label">重力</span>
            <input
              v-for="(axis, index) in ['X', 'Y', 'Z']"
              :key="`g-${axis}`"
              v-model.number="physicsDraft.gravity[index]"
              type="number"
              step="0.1"
              :aria-label="`重力 ${axis}`"
              :data-testid="`world-physics-gravity-${index}`"
              @change="commitPhysics()"
            />
          </div>
          <div class="field-row">
            <label for="world-physics-fixed-delta">固定步长 (s)</label>
            <input
              id="world-physics-fixed-delta"
              v-model.number="physicsDraft.fixedDeltaSeconds"
              type="number"
              step="0.005"
              min="0.001"
              max="0.25"
              data-testid="world-physics-fixed-delta"
              @change="commitPhysics()"
            />
          </div>
          <div class="field-row">
            <label>碰撞矩阵</label>
            <input
              v-model="matrixDraft.enabled"
              type="checkbox"
              data-testid="world-physics-collision-matrix-enabled"
              @change="commitPhysicsCollisionMatrix()"
            />
          </div>
          <template v-if="matrixDraft.enabled">
            <div class="collision-matrix-grid" data-testid="world-physics-collision-matrix">
              <label v-for="(_, index) in matrixDraft.masks" :key="index" class="collision-matrix-row">
                <span>层 {{ index }}</span>
                <input
                  v-model.number="matrixDraft.masks[index]"
                  type="number"
                  min="0"
                  max="4294967295"
                  step="1"
                  :aria-label="`碰撞层 ${index} 掩码`"
                  :data-testid="`world-physics-collision-mask-${index}`"
                  @change="commitCollisionMask(index)"
                />
              </label>
            </div>
            <p class="hint-text">每层掩码为无符号 32 位整数（位 N 表示与层 N 碰撞）；修改会自动同步对称位。</p>
          </template>
          <div class="field-row">
            <label>求解器配置</label>
            <input
              v-model="solverDraft.enabled"
              type="checkbox"
              data-testid="world-physics-solver-enabled"
              @change="commitPhysicsSolver()"
            />
          </div>
          <template v-if="solverDraft.enabled">
            <div class="field-row">
              <label for="world-physics-solver-velocity-steps">速度迭代</label>
              <input
                id="world-physics-solver-velocity-steps"
                v-model.number="solverDraft.velocitySteps"
                type="number"
                step="1"
                min="1"
                max="64"
                data-testid="world-physics-solver-velocity-steps"
                @change="commitPhysicsSolver()"
              />
            </div>
            <div class="field-row">
              <label for="world-physics-solver-position-steps">位置迭代</label>
              <input
                id="world-physics-solver-position-steps"
                v-model.number="solverDraft.positionSteps"
                type="number"
                step="1"
                min="0"
                max="32"
                data-testid="world-physics-solver-position-steps"
                @change="commitPhysicsSolver()"
              />
            </div>
            <div class="field-row">
              <label for="world-physics-solver-baumgarte">Baumgarte</label>
              <input
                id="world-physics-solver-baumgarte"
                v-model.number="solverDraft.baumgarte"
                type="number"
                step="0.01"
                min="0"
                max="1"
                data-testid="world-physics-solver-baumgarte"
                @change="commitPhysicsSolver()"
              />
            </div>
            <div class="field-row">
              <label for="world-physics-solver-speculative-contact-distance">投机接触距离</label>
              <input
                id="world-physics-solver-speculative-contact-distance"
                v-model.number="solverDraft.speculativeContactDistance"
                type="number"
                step="0.01"
                min="0"
                max="1"
                data-testid="world-physics-solver-speculative-contact-distance"
                @change="commitPhysicsSolver()"
              />
            </div>
            <div class="field-row">
              <label for="world-physics-solver-penetration-slop">穿透容差</label>
              <input
                id="world-physics-solver-penetration-slop"
                v-model.number="solverDraft.penetrationSlop"
                type="number"
                step="0.01"
                min="0"
                max="1"
                data-testid="world-physics-solver-penetration-slop"
                @change="commitPhysicsSolver()"
              />
            </div>
            <div class="field-row">
              <label for="world-physics-solver-min-velocity-for-restitution">弹性最小速度</label>
              <input
                id="world-physics-solver-min-velocity-for-restitution"
                v-model.number="solverDraft.minVelocityForRestitution"
                type="number"
                step="0.1"
                min="0"
                max="100"
                data-testid="world-physics-solver-min-velocity-for-restitution"
                @change="commitPhysicsSolver()"
              />
            </div>
            <div class="field-row">
              <label for="world-physics-solver-time-before-sleep">休眠延迟 (s)</label>
              <input
                id="world-physics-solver-time-before-sleep"
                v-model.number="solverDraft.timeBeforeSleep"
                type="number"
                step="0.05"
                min="0"
                max="60"
                data-testid="world-physics-solver-time-before-sleep"
                @change="commitPhysicsSolver()"
              />
            </div>
            <div class="field-row">
              <label for="world-physics-solver-point-velocity-sleep-threshold">休眠速度阈值</label>
              <input
                id="world-physics-solver-point-velocity-sleep-threshold"
                v-model.number="solverDraft.pointVelocitySleepThreshold"
                type="number"
                step="0.01"
                min="0"
                max="10"
                data-testid="world-physics-solver-point-velocity-sleep-threshold"
                @change="commitPhysicsSolver()"
              />
            </div>
          </template>
          <div class="field-row">
            <label for="world-physics-joints">物理约束 ({{ physics?.joints.length ?? 0 }})</label>
          </div>
          <textarea
            id="world-physics-joints"
            v-model="jointsDraft.text"
            class="joints-editor"
            rows="7"
            spellcheck="false"
            data-testid="world-physics-joints"
            @input="jointsDraft.dirty = true"
          ></textarea>
          <div class="joints-actions">
            <button type="button" data-testid="world-physics-joints-apply" @click="commitPhysicsJoints()">应用约束</button>
            <span v-if="jointsDraft.error" class="joints-error" role="alert" data-testid="world-physics-joints-error">{{ jointsDraft.error }}</span>
          </div>
          <p class="hint-text">约束数组对应场景 physics.joints（distance/point/hinge/slider/sixdof），节点引用需为已有节点 ID 且两个节点不同；非法输入会被校验回滚。</p>
        </template>
        <div class="field-row">
          <label>物理配置</label>
          <span class="readonly-value" data-testid="world-physics-summary">{{ physicsSummary }}</span>
        </div>
        <p class="hint-text">物理设置写入场景 physics 节点，供运行时 / 查看器固定步长模拟读取；固定步长范围 0.001–0.25 秒，碰撞掩码须为 0–4294967295 且矩阵对称，求解器参数越界或约束非法会被校验回滚。</p>
      </section>
      <section class="details-block">
        <h3>灯光预设</h3>
        <div class="preset-row">
          <button
            v-for="preset in presets"
            :key="preset.id"
            type="button"
            class="tool-button"
            :data-testid="`world-preset-${preset.id}`"
            @click="applyPreset(preset.id)"
          >
            {{ preset.label }}
          </button>
        </div>
        <p class="hint-text">未选中对象时显示 World Settings；在左侧大纲点选节点查看 Details。</p>
      </section>
    </div>

    <div v-else class="details-body" data-testid="details-selection">
      <p v-if="readOnly" class="readonly-banner" data-testid="details-readonly">
        只读：{{ selection.readOnly ? "代码生成节点" : "节点已锁定" }}
      </p>
      <section class="details-block">
        <h3>对象</h3>
        <div class="field-row">
          <label for="details-name">名称</label>
          <input id="details-name" :value="selection.name" type="text" :disabled="readOnly" data-testid="details-name" @change="commitRename" />
        </div>
        <div class="field-row">
          <label>id</label>
          <span class="readonly-value">{{ selection.nodeId }}</span>
        </div>
        <div class="field-row">
          <label>类型</label>
          <span class="readonly-value">{{ selection.kind }}</span>
        </div>
        <div v-if="selection.tags.length > 0" class="field-row">
          <label>tags</label>
          <span class="readonly-value">{{ selection.tags.join(", ") }}</span>
        </div>
      </section>

      <section class="details-block">
        <h3>变换 Transform</h3>
        <div class="vector-row">
          <span class="vector-label">位置</span>
          <input
            v-for="(axis, index) in ['X', 'Y', 'Z']"
            :key="`t-${axis}`"
            v-model.number="transformDraft.translation[index]"
            type="number"
            step="0.1"
            :aria-label="`位置 ${axis}`"
            :disabled="readOnly"
            :data-testid="`transform-translation-${index}`"
            @change="commitTransform()"
          />
        </div>
        <div class="vector-row">
          <span class="vector-label">旋转</span>
          <input
            v-for="index in 4"
            :key="`r-${index}`"
            v-model.number="transformDraft.rotation[index - 1]"
            type="number"
            step="0.05"
            :aria-label="`旋转分量 ${index}`"
            :disabled="readOnly"
            :data-testid="`transform-rotation-${index - 1}`"
            @change="commitTransform()"
          />
        </div>
        <div class="vector-row">
          <span class="vector-label">缩放</span>
          <input
            v-for="(axis, index) in ['X', 'Y', 'Z']"
            :key="`s-${axis}`"
            v-model.number="transformDraft.scale[index]"
            type="number"
            step="0.05"
            :aria-label="`缩放 ${axis}`"
            :disabled="readOnly"
            :data-testid="`transform-scale-${index}`"
            @change="commitTransform()"
          />
        </div>
      </section>

      <section v-if="selection.geometry" class="details-block">
        <h3>几何 Geometry</h3>
        <div class="field-row">
          <label>类型</label>
          <span class="readonly-value">{{ selection.geometry.kind }}</span>
        </div>
        <div class="field-row">
          <label>来源</label>
          <span class="readonly-value">{{ selection.geometry.uri ?? selection.geometry.node ?? "程序化" }}</span>
        </div>
        <div v-if="selection.geometry.size" class="field-row">
          <label>尺寸</label>
          <span class="readonly-value">{{ selection.geometry.size.join(" × ") }}</span>
        </div>
        <div v-if="selection.geometry.radius !== null" class="field-row">
          <label>半径</label>
          <span class="readonly-value">{{ selection.geometry.radius }}</span>
        </div>
      </section>

      <section v-if="selection.kind === 'mesh'" class="details-block" data-testid="details-physics-body">
        <h3>物理体 Physics Body</h3>
        <div class="field-row">
          <label>{{ physicsBodyDraft.enabled ? "物理体已启用" : "物理体未启用" }}</label>
          <input
            v-model="physicsBodyDraft.enabled"
            type="checkbox"
            :disabled="readOnly"
            data-testid="physics-body-enabled"
            @change="commitPhysicsBody()"
          />
        </div>
        <template v-if="physicsBodyDraft.enabled">
          <div class="field-row">
            <label for="physics-body-motion">运动类型</label>
            <select
              id="physics-body-motion"
              v-model="physicsBodyDraft.motion"
              :disabled="readOnly"
              data-testid="physics-body-motion"
              @change="commitPhysicsBody()"
            >
              <option v-for="kind in motionKinds" :key="kind" :value="kind">{{ kind }}</option>
            </select>
          </div>
          <div class="field-row">
            <label>摩擦</label>
            <input
              v-model.number="physicsBodyDraft.friction"
              type="number"
              step="0.05"
              min="0"
              :disabled="readOnly"
              data-testid="physics-body-friction"
              @change="commitPhysicsBody()"
            />
          </div>
          <div class="field-row">
            <label>弹性</label>
            <input
              v-model.number="physicsBodyDraft.restitution"
              type="number"
              step="0.05"
              min="0"
              max="1"
              :disabled="readOnly"
              data-testid="physics-body-restitution"
              @change="commitPhysicsBody()"
            />
          </div>
          <div class="field-row">
            <label>线性阻尼</label>
            <input
              v-model.number="physicsBodyDraft.linearDamping"
              type="number"
              step="0.05"
              min="0"
              max="100"
              :disabled="readOnly"
              data-testid="physics-body-linear-damping"
              @change="commitPhysicsBody()"
            />
          </div>
          <div class="field-row">
            <label>角阻尼</label>
            <input
              v-model.number="physicsBodyDraft.angularDamping"
              type="number"
              step="0.05"
              min="0"
              max="100"
              :disabled="readOnly"
              data-testid="physics-body-angular-damping"
              @change="commitPhysicsBody()"
            />
          </div>
          <div class="field-row">
            <label>碰撞层</label>
            <input
              v-model.number="physicsBodyDraft.collisionLayer"
              type="number"
              step="1"
              min="0"
              max="31"
              :disabled="readOnly"
              data-testid="physics-body-collision-layer"
              @change="commitPhysicsBody()"
            />
          </div>
          <div class="field-row">
            <label>触发器</label>
            <input
              v-model="physicsBodyDraft.trigger"
              type="checkbox"
              :disabled="readOnly"
              data-testid="physics-body-trigger"
              @change="commitPhysicsBody()"
            />
          </div>
        </template>
        <p class="hint-text">物理体参数写入节点 physicsBody；运行时按运动类型与碰撞层参与 Jolt 模拟。</p>
      </section>

      <section v-if="selection.material" class="details-block" data-testid="details-material">
        <h3>材质 · {{ selection.material.name }}</h3>
        <div class="vector-row">
          <span class="vector-label">基础色</span>
          <input
            v-for="index in 4"
            :key="`bc-${index}`"
            v-model.number="materialDraft.baseColor[index - 1]"
            type="number"
            step="0.02"
            min="0"
            max="1"
            :disabled="readOnly"
            :aria-label="`基础色分量 ${index}`"
            :data-testid="`material-baseColor-${index - 1}`"
            @change="commitMaterial('baseColor', materialDraft.baseColor.map(Number))"
          />
        </div>
        <div class="field-row">
          <label>金属度</label>
          <input
            v-model.number="materialDraft.metallic"
            type="number"
            step="0.02"
            min="0"
            max="1"
            :disabled="readOnly"
            data-testid="material-metallic"
            @change="commitMaterial('metallic', Number(materialDraft.metallic))"
          />
        </div>
        <div class="field-row">
          <label>粗糙度</label>
          <input
            v-model.number="materialDraft.roughness"
            type="number"
            step="0.02"
            min="0"
            max="1"
            :disabled="readOnly"
            data-testid="material-roughness"
            @change="commitMaterial('roughness', Number(materialDraft.roughness))"
          />
        </div>
        <div class="field-row">
          <label>自发光强度</label>
          <input
            v-model.number="materialDraft.emissiveStrength"
            type="number"
            step="0.1"
            min="0"
            :disabled="readOnly"
            data-testid="material-emissiveStrength"
            @change="commitMaterial('emissiveStrength', Number(materialDraft.emissiveStrength))"
          />
        </div>
        <div class="field-row">
          <label>清漆 Clearcoat</label>
          <input
            v-model.number="materialDraft.clearcoat"
            type="number"
            step="0.05"
            min="0"
            max="1"
            :disabled="readOnly"
            data-testid="material-clearcoat"
            @change="commitMaterial('clearcoat', Number(materialDraft.clearcoat))"
          />
        </div>
        <div class="field-row">
          <label>清漆粗糙度</label>
          <input
            v-model.number="materialDraft.clearcoatRoughness"
            type="number"
            step="0.05"
            min="0"
            max="1"
            :disabled="readOnly"
            data-testid="material-clearcoatRoughness"
            @change="commitMaterial('clearcoatRoughness', Number(materialDraft.clearcoatRoughness))"
          />
        </div>
        <div class="field-row">
          <label>贴图槽（只读）</label>
          <span class="readonly-value mono" data-testid="material-textures">{{ textureSummary }}</span>
        </div>
        <div class="field-row">
          <label>透明模式</label>
          <select
            v-model="materialDraft.alphaMode"
            :disabled="readOnly"
            data-testid="material-alphaMode"
            @change="commitMaterial('alphaMode', materialDraft.alphaMode)"
          >
            <option v-for="mode in alphaModes" :key="mode" :value="mode">{{ mode }}</option>
          </select>
        </div>
        <div class="field-row">
          <label>双面</label>
          <input
            v-model="materialDraft.doubleSided"
            type="checkbox"
            :disabled="readOnly"
            data-testid="material-doubleSided"
            @change="commitMaterial('doubleSided', materialDraft.doubleSided)"
          />
        </div>
      </section>

      <section v-if="selection.light" class="details-block" data-testid="details-light">
        <h3>灯光 Light</h3>
        <div class="field-row">
          <label>类型</label>
          <select
            v-model="lightDraft.kind"
            :disabled="readOnly"
            data-testid="light-kind"
            @change="commitLight('kind', lightDraft.kind)"
          >
            <option v-for="kind in lightKinds" :key="kind" :value="kind">{{ kind }}</option>
          </select>
        </div>
        <div class="field-row">
          <label>强度</label>
          <input
            v-model.number="lightDraft.intensity"
            type="number"
            step="0.1"
            :disabled="readOnly"
            data-testid="light-intensity"
            @change="commitLight('intensity', Number(lightDraft.intensity))"
          />
        </div>
        <div class="vector-row">
          <span class="vector-label">颜色</span>
          <input
            v-for="index in 3"
            :key="`lc-${index}`"
            v-model.number="lightDraft.color[index - 1]"
            type="number"
            step="0.02"
            :disabled="readOnly"
            :aria-label="`灯光颜色分量 ${index}`"
            :data-testid="`light-color-${index - 1}`"
            @change="commitLight('color', lightDraft.color.map(Number))"
          />
        </div>
        <div class="field-row">
          <label>范围</label>
          <input
            :value="lightDraft.range ?? ''"
            type="number"
            step="0.1"
            placeholder="无"
            :disabled="readOnly"
            data-testid="light-range"
            @change="commitLight('range', inputNumberOrNull($event))"
          />
        </div>
        <template v-if="lightDraft.kind === 'spot'">
          <div class="field-row">
            <label>内锥角</label>
            <input
              :value="lightDraft.innerConeAngle ?? ''"
              type="number"
              step="0.02"
              placeholder="无"
              :disabled="readOnly"
              @change="commitLight('innerConeAngle', inputNumberOrNull($event))"
            />
          </div>
          <div class="field-row">
            <label>外锥角</label>
            <input
              :value="lightDraft.outerConeAngle ?? ''"
              type="number"
              step="0.02"
              placeholder="无"
              :disabled="readOnly"
              @change="commitLight('outerConeAngle', inputNumberOrNull($event))"
            />
          </div>
        </template>
      </section>

      <section v-if="selection.camera" class="details-block" data-testid="details-camera">
        <h3>相机 Camera</h3>
        <div class="field-row">
          <label>类型</label>
          <select
            v-model="cameraDraft.kind"
            :disabled="readOnly"
            data-testid="camera-kind"
            @change="commitCamera('kind', cameraDraft.kind)"
          >
            <option v-for="kind in cameraKinds" :key="kind" :value="kind">{{ kind }}</option>
          </select>
        </div>
        <template v-if="cameraDraft.kind === 'perspective'">
          <div class="field-row">
            <label>宽高比</label>
            <input
              :value="cameraDraft.aspectRatio ?? ''"
              type="number"
              step="0.01"
              placeholder="自动"
              :disabled="readOnly"
              data-testid="camera-aspect"
              @change="commitCamera('aspectRatio', inputNumberOrNull($event))"
            />
          </div>
          <div class="field-row">
            <label>垂直视场角 (rad)</label>
            <input
              :value="cameraDraft.yfov ?? ''"
              type="number"
              step="0.02"
              placeholder="默认"
              :disabled="readOnly"
              data-testid="camera-yfov"
              @change="commitCamera('yfov', inputNumberOrNull($event))"
            />
          </div>
        </template>
        <template v-else>
          <div class="field-row">
            <label>X 放大</label>
            <input
              :value="cameraDraft.xmag ?? ''"
              type="number"
              step="0.1"
              :disabled="readOnly"
              @change="commitCamera('xmag', inputNumberOrNull($event))"
            />
          </div>
          <div class="field-row">
            <label>Y 放大</label>
            <input
              :value="cameraDraft.ymag ?? ''"
              type="number"
              step="0.1"
              :disabled="readOnly"
              @change="commitCamera('ymag', inputNumberOrNull($event))"
            />
          </div>
        </template>
        <div class="field-row">
          <label>近裁剪面</label>
          <input
            :value="cameraDraft.znear ?? ''"
            type="number"
            step="0.01"
            placeholder="默认"
            :disabled="readOnly"
            @change="commitCamera('znear', inputNumberOrNull($event))"
          />
        </div>
        <div class="field-row">
          <label>远裁剪面</label>
          <input
            :value="cameraDraft.zfar ?? ''"
            type="number"
            step="1"
            placeholder="默认"
            :disabled="readOnly"
            @change="commitCamera('zfar', inputNumberOrNull($event))"
          />
        </div>
      </section>
    </div>
  </aside>
</template>
