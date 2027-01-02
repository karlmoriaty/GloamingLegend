// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
/**
 * Interactive Merry Christmas diorama layered on the interior viewer (`?demo=christmas`).
 *
 * A deterministic runtime scene physics playback (Jolt WASM) drives 12 gift boxes and 14 candy spheres onto a
 * decorated room floor while a static trigger bowl counts candies passing through. Keyboard controls (B/Space burst,
 * G zero-G, E wireframe, R reset, H HUD handled by App) drive a synthesised Web Audio chime and update the snapshot.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  Object3D,
  PointLight,
  Points,
  PointsMaterial,
  PlaneGeometry,
  Raycaster,
  RepeatWrapping,
  SRGBColorSpace,
  SphereGeometry,
  Texture,
  TextureLoader,
  TorusGeometry,
  Vector2,
  Vector3,
  createScenePhysicsPlayback,
  type Camera,
  type Scene,
  type ScenePhysicsPlayback,
} from "@gloaminglegend/runtime";
import {
  XMAS_BOWL_CENTER,
  XMAS_CANDY_COUNT,
  XMAS_FIXED_DELTA,
  XMAS_GIFT_COUNT,
  XMAS_GRAVITY_Y,
  buildChristmasPhysicsDescriptors,
  buildChristmasPhysicsScene,
  type XmasPhysicsBodyDescriptor,
} from "./xmasPhysicsScene";

export { XMAS_CANDY_COUNT, XMAS_GIFT_COUNT };
const FIXED_DELTA = XMAS_FIXED_DELTA;
const GRAVITY_Y = XMAS_GRAVITY_Y;
const ROOT_NAME = "gloaming-xmas-root";
const GIFT_START = 1;
const CANDY_START = GIFT_START + XMAS_GIFT_COUNT;
const SENSOR_INDEX = CANDY_START + XMAS_CANDY_COUNT;
const BOWL_CENTER = XMAS_BOWL_CENTER;
const DRAWER_COUNT = 3;
const DESK_CENTER = { x: 2.65, z: 1.15, yaw: 0.35 };
const DRAWER_OPEN_DISTANCE = 0.26;
const DRAWER_SPRING_STIFFNESS = 160;
const DRAWER_SPRING_DAMPING = 24;
const VINYL_CENTER = { x: -3.05, z: 1.85, yaw: 0.65 };
const VINYL_IDLE_ARM = -0.35;
const VINYL_PLAY_ARM = -0.98;
const AIRLOCK_CENTER = { x: 0.95, y: 1.5, z: -4.08 };
const AIRLOCK_CLICKS_TO_OPEN = 3;
const AIRLOCK_WHEEL_STEP = (Math.PI * 2) / AIRLOCK_CLICKS_TO_OPEN;

export interface ChristmasDemoSnapshot {
  active: boolean;
  stepIndex: number;
  elapsedSeconds: number;
  gifts: number;
  candies: number;
  candiesHit: number;
  triggerEnterCount: number;
  triggerStayCount: number;
  triggerExitCount: number;
  burstCount: number;
  zeroGravity: boolean;
  wireframe: boolean;
  paused: boolean;
  lightsOn: boolean;
  musicOn: boolean;
  /** Zero-based index of the selected procedural music track. */
  musicTrack: number;
  /** Display name of the selected procedural music track. */
  musicTrackName: string;
  bellsRung: number;
  /** Open/closed target state of the three desk drawers, top to bottom. */
  drawers: boolean[];
  /** Whether the bed blanket corner is lifted to reveal the postcard. */
  postcardRevealed: boolean;
  /** Whether the walnut vinyl record player is spinning and its crackle loop is active. */
  vinylPlaying: boolean;
  /** Whether the aft-cabin airlock hatch is swung open. */
  airlockOpen: boolean;
  /** Number of 120° handwheel detents turned in the current seal cycle (0..3). */
  airlockTurns: number;
  /** IDs of procedurally generated PBR texture sets loaded for the diorama. */
  materials: string[];
  /** Last object hit by a pointer pick, e.g. `gift-3`, `candy-7` or `drawer-1`, or null before the first pick. */
  lastHit: string | null;
}

export interface ChristmasDemoHandle {
  snapshot(): ChristmasDemoSnapshot;
  burst(): void;
  /** Raycasts a screen position against gifts/candies/drawers and bursts or toggles the first hit; returns its label or null. */
  pickAndBurst(clientX: number, clientY: number, camera: Camera, element: HTMLElement): string | null;
  /** Toggles the drawer at `index` (0..2) with a damped spring; returns its new open state. */
  toggleDrawer(index: number): boolean;
  toggleZeroGravity(): boolean;
  toggleWireframe(): boolean;
  togglePaused(): boolean;
  toggleLights(): boolean;
  toggleMusic(): boolean;
  /** Selects the next procedural music track, restarting it when music is playing; returns the new index. */
  cycleMusicTrack(): number;
  /** Shakes the tree/bells for 0.9s and gently jolts gifts/candies; returns the total bell-ring count. */
  shakeTree(): number;
  /** Lifts/lowers the bed blanket corner to reveal/hide the postcard; returns the new revealed state. */
  toggleBedCover(): boolean;
  /** Starts/stops the vinyl record player and its procedural crackle loop; returns the new playing state. */
  toggleVinyl(): boolean;
  /** Turns the airlock handwheel one 120° detent; opens on the third turn and closes on the next click. */
  turnAirlockWheel(): boolean;
  reset(): Promise<void>;
  dispose(): void;
}

interface VisualEntry {
  mesh: Mesh;
  index: number;
}

interface PbrTextureSet {
  map: Texture;
  normalMap: Texture;
  roughnessMap: Texture;
  metalnessMap: Texture;
  aoMap: Texture;
}

type PbrKey = "oak" | "pine" | "brass" | "marble" | "velvet" | "giftRed" | "giftGreen" | "plaster" | "stone" | "terracotta" | "linen" | "walnut" | "leather" | "ceramic" | "knit" | "brick" | "snow" | "frost";
type PbrLibrary = Partial<Record<PbrKey, PbrTextureSet>>;

const PBR_FILES: Array<{ key: PbrKey; id: string; repeatX: number; repeatY: number }> = [
  { key: "oak", id: "oak", repeatX: 1, repeatY: 2 },
  { key: "pine", id: "pine", repeatX: 1, repeatY: 1 },
  { key: "brass", id: "brass", repeatX: 2, repeatY: 1 },
  { key: "marble", id: "marble", repeatX: 1, repeatY: 1 },
  { key: "velvet", id: "velvet", repeatX: 4, repeatY: 4 },
  { key: "giftRed", id: "gift-red", repeatX: 2, repeatY: 2 },
  { key: "giftGreen", id: "gift-green", repeatX: 2, repeatY: 2 },
  { key: "plaster", id: "plaster", repeatX: 1, repeatY: 1 },
  { key: "stone", id: "stone", repeatX: 2, repeatY: 2 },
  { key: "terracotta", id: "terracotta", repeatX: 1, repeatY: 1 },
  { key: "linen", id: "linen", repeatX: 3, repeatY: 3 },
  { key: "walnut", id: "walnut", repeatX: 1, repeatY: 2 },
  { key: "leather", id: "leather", repeatX: 1, repeatY: 1 },
  { key: "ceramic", id: "ceramic", repeatX: 1, repeatY: 1 },
  { key: "knit", id: "knit", repeatX: 3, repeatY: 3 },
  { key: "brick", id: "brick", repeatX: 2, repeatY: 2 },
  { key: "snow", id: "snow", repeatX: 2, repeatY: 2 },
  { key: "frost", id: "frost", repeatX: 2, repeatY: 2 },
];

async function loadPbrSet(id: string, repeatX: number, repeatY: number): Promise<PbrTextureSet | null> {
  try {
    const loader = new TextureLoader();
    const base = new URL(`assets/materials/${id}/`, document.baseURI).href;
    // ORM packing (R = AO, G = roughness, B = metallic) lets one texture feed aoMap/roughnessMap/metalnessMap,
    // cutting uploaded textures per material from five to three (albedo, normal, orm).
    const [map, normalMap, ormMap] = await Promise.all([
      loader.loadAsync(`${base}albedo.png`),
      loader.loadAsync(`${base}normal.png`),
      loader.loadAsync(`${base}orm.png`),
    ]);
    map.colorSpace = SRGBColorSpace;
    for (const texture of [normalMap, ormMap]) texture.colorSpace = NoColorSpace;
    for (const texture of [map, normalMap, ormMap]) {
      texture.wrapS = RepeatWrapping;
      texture.wrapT = RepeatWrapping;
      texture.repeat.set(repeatX, repeatY);
      texture.anisotropy = 4;
      texture.needsUpdate = true;
    }
    return { map, normalMap, roughnessMap: ormMap, metalnessMap: ormMap, aoMap: ormMap };
  } catch {
    return null;
  }
}

async function loadMaterialLibrary(): Promise<{ sets: PbrLibrary; ids: string[] }> {
  const loaded = await Promise.all(PBR_FILES.map(async (entry) => ({
    entry,
    set: await loadPbrSet(entry.id, entry.repeatX, entry.repeatY),
  })));
  const sets: PbrLibrary = {};
  const ids: string[] = [];
  for (const item of loaded) {
    if (!item.set) continue;
    sets[item.entry.key] = item.set;
    ids.push(item.entry.id);
  }
  return { sets, ids };
}

function withPbr(material: MeshStandardMaterial, set: PbrTextureSet | undefined, tint = 0xffffff): MeshStandardMaterial {
  if (!set) return material;
  material.color.setHex(tint);
  material.map = set.map;
  material.normalMap = set.normalMap;
  material.roughnessMap = set.roughnessMap;
  material.metalnessMap = set.metalnessMap;
  material.aoMap = set.aoMap;
  material.aoMapIntensity = 0.7;
  material.roughness = 1;
  material.metalness = 1;
  material.needsUpdate = true;
  return material;
}

function ensureUv1(geometry: BufferGeometry): BufferGeometry {
  if (!geometry.getAttribute("uv1")) {
    const uv = geometry.getAttribute("uv");
    if (uv) geometry.setAttribute("uv1", uv);
  }
  return geometry;
}

interface DrawerDesk {
  group: Group;
  drawerGroups: Group[];
  pickLookup: Map<Mesh, number>;
}

function createDrawerDesk(pbr: PbrLibrary): DrawerDesk {
  const desk = new Group();
  desk.name = "xmas-drawer-desk";
  desk.position.set(DESK_CENTER.x, 0, DESK_CENTER.z);
  desk.rotation.y = DESK_CENTER.yaw;
  const drawerGroups: Group[] = [];
  const pickLookup = new Map<Mesh, number>();
  const addBox = (
    parent: Group,
    name: string,
    size: [number, number, number],
    position: [number, number, number],
    material: MeshStandardMaterial,
  ): Mesh => {
    const mesh = new Mesh(ensureUv1(new BoxGeometry(size[0], size[1], size[2])), material);
    mesh.name = name;
    mesh.position.set(position[0], position[1], position[2]);
    parent.add(mesh);
    return mesh;
  };
  addBox(
    desk,
    "xmas-desk-top",
    [1.24, 0.055, 0.64],
    [0, 0.82, 0],
    withPbr(new MeshStandardMaterial({ color: 0x5b3721, roughness: 0.62 }), pbr.walnut),
  );
  for (const side of [-1, 1]) {
    addBox(
      desk,
      `xmas-desk-side-${side < 0 ? 0 : 1}`,
      [0.055, 0.78, 0.6],
      [side * 0.59, 0.42, 0],
      withPbr(new MeshStandardMaterial({ color: 0x5b3721, roughness: 0.62 }), pbr.walnut),
    );
  }
  addBox(
    desk,
    "xmas-desk-back",
    [1.13, 0.72, 0.04],
    [0, 0.46, -0.28],
    withPbr(new MeshStandardMaterial({ color: 0x4b2d1a, roughness: 0.7 }), pbr.walnut),
  );
  addBox(
    desk,
    "xmas-desk-base",
    [1.13, 0.04, 0.56],
    [0, 0.05, 0],
    withPbr(new MeshStandardMaterial({ color: 0x4b2d1a, roughness: 0.7 }), pbr.walnut),
  );
  const drawerYs = [0.67, 0.43, 0.19];
  for (let index = 0; index < DRAWER_COUNT; index += 1) {
    const group = new Group();
    group.name = `xmas-drawer-group-${index}`;
    group.position.set(0, drawerYs[index]!, 0);
    const register = (mesh: Mesh) => {
      pickLookup.set(mesh, index);
      return mesh;
    };
    register(addBox(
      group,
      `xmas-drawer-face-${index}`,
      [0.96, 0.195, 0.035],
      [0, 0, 0.285],
      withPbr(new MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.55 }), pbr.oak),
    ));
    register(addBox(
      group,
      `xmas-drawer-tray-${index}`,
      [0.9, 0.15, 0.42],
      [0, -0.02, 0.03],
      withPbr(new MeshStandardMaterial({ color: 0x4b2d1a, roughness: 0.7 }), pbr.walnut),
    ));
    register(addBox(
      group,
      `xmas-drawer-handle-${index}`,
      [0.2, 0.028, 0.03],
      [0, 0, 0.322],
      withPbr(new MeshStandardMaterial({ color: 0xd9a52c, roughness: 0.3 }), pbr.brass, 0xd9a52c),
    ));
    if (index === 0) {
      const polaroid = register(addBox(
        group,
        "xmas-drawer-polaroid",
        [0.22, 0.016, 0.26],
        [0.05, 0.07, 0.02],
        new MeshStandardMaterial({ color: 0xf3ead8, roughness: 0.55 }),
      ));
      polaroid.rotation.y = -0.18;
      const photo = register(addBox(
        group,
        "xmas-drawer-polaroid-photo",
        [0.17, 0.004, 0.18],
        [0.05, 0.081, 0.01],
        new MeshStandardMaterial({ color: 0x2b2f3a, roughness: 0.35 }),
      ));
      photo.rotation.y = polaroid.rotation.y;
    } else if (index === 1) {
      const cane = register(new Mesh(
        ensureUv1(new CylinderGeometry(0.02, 0.02, 0.34, 10)),
        new MeshStandardMaterial({ color: 0xf5efe2, roughness: 0.35 }),
      ));
      cane.name = "xmas-drawer-candy-cane";
      cane.position.set(0, 0.07, 0.03);
      cane.rotation.z = Math.PI / 2;
      group.add(cane);
      for (const [stripeIndex, offset] of [-0.11, -0.02, 0.07].entries()) {
        const stripe = register(new Mesh(
          ensureUv1(new TorusGeometry(0.021, 0.007, 5, 10)),
          new MeshStandardMaterial({ color: 0xc0392b, roughness: 0.4 }),
        ));
        stripe.name = `xmas-drawer-candy-stripe-${stripeIndex}`;
        stripe.position.set(offset, 0.07, 0.03);
        stripe.rotation.y = Math.PI / 2;
        group.add(stripe);
      }
    } else {
      register(addBox(
        group,
        "xmas-drawer-mini-gift",
        [0.16, 0.14, 0.16],
        [0, 0.06, 0.03],
        withPbr(new MeshStandardMaterial({ color: 0xc0392b, roughness: 0.42 }), pbr.giftRed),
      ));
      register(addBox(
        group,
        "xmas-drawer-mini-ribbon-a",
        [0.17, 0.145, 0.032],
        [0, 0.06, 0.03],
        new MeshStandardMaterial({ color: 0xd4a017, roughness: 0.35, metalness: 0.4 }),
      ));
      register(addBox(
        group,
        "xmas-drawer-mini-ribbon-b",
        [0.032, 0.145, 0.17],
        [0, 0.06, 0.03],
        new MeshStandardMaterial({ color: 0xd4a017, roughness: 0.35, metalness: 0.4 }),
      ));
    }
    desk.add(group);
    drawerGroups.push(group);
  }
  return { group: desk, drawerGroups, pickLookup };
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createEarthTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    const ocean = context.createLinearGradient(0, 0, 0, 256);
    ocean.addColorStop(0, "#123c68");
    ocean.addColorStop(0.5, "#1d5b94");
    ocean.addColorStop(1, "#0d2c50");
    context.fillStyle = ocean;
    context.fillRect(0, 0, 512, 256);
    const random = seededRandom(20261224);
    const landColors = ["#2f6b3a", "#3f7d45", "#6b7a3a", "#8a7145"];
    for (let index = 0; index < 26; index += 1) {
      const cx = random() * 512;
      const cy = 52 + random() * 152;
      const rx = 18 + random() * 58;
      const ry = 12 + random() * 34;
      context.fillStyle = landColors[index % landColors.length]!;
      context.beginPath();
      context.ellipse(cx, cy, rx, ry, random() * Math.PI, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = "rgba(236, 246, 255, 0.9)";
    context.fillRect(0, 0, 512, 16);
    context.fillRect(0, 240, 512, 16);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

function createCloudTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    const random = seededRandom(20261225);
    for (let index = 0; index < 44; index += 1) {
      const cx = random() * 512;
      const cy = 24 + random() * 208;
      const rx = 20 + random() * 54;
      const ry = 8 + random() * 20;
      const alpha = 0.18 + random() * 0.38;
      const gradient = context.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
      gradient.addColorStop(0, `rgba(255,255,255,${alpha})`);
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      context.fillStyle = gradient;
      context.beginPath();
      context.ellipse(cx, cy, rx, ry, random() * Math.PI, 0, Math.PI * 2);
      context.fill();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

function createMoonTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (context) {
    const base = context.createLinearGradient(0, 0, 0, 128);
    base.addColorStop(0, "#d7d4cc");
    base.addColorStop(0.55, "#a9a69e");
    base.addColorStop(1, "#7d7a73");
    context.fillStyle = base;
    context.fillRect(0, 0, 256, 128);
    const random = seededRandom(19690720);
    for (let index = 0; index < 34; index += 1) {
      const cx = random() * 256;
      const cy = random() * 128;
      const radius = 2 + random() * 11;
      context.fillStyle = random() > 0.4 ? "rgba(88, 86, 80, 0.45)" : "rgba(225, 223, 215, 0.4)";
      context.beginPath();
      context.arc(cx, cy, radius, 0, Math.PI * 2);
      context.fill();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

interface SpaceEnvironment {
  group: Group;
  earth: Mesh;
  clouds: Mesh;
  moon: Mesh;
  stars: Points;
}

function buildPointCloud(root: Group): Points | null {
  root.updateMatrixWorld(true);
  const positions: number[] = [];
  const colors: number[] = [];
  const point = new Vector3();
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const position = object.geometry.getAttribute("position");
    if (!position) return;
    for (let index = 0; index < position.count; index += 3) {
      point.fromBufferAttribute(position, index).applyMatrix4(object.matrixWorld);
      positions.push(point.x, point.y, point.z);
      const mix = Math.max(0, Math.min(1, (point.y + 0.5) / 4.5));
      colors.push(0.45 + mix * 0.55, 0.75 + mix * 0.2, 0.95);
    }
  });
  if (positions.length === 0) return null;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  const cloud = new Points(
    geometry,
    new PointsMaterial({
      size: 0.045,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  cloud.name = "xmas-point-cloud";
  return cloud;
}

function createSpaceEnvironment(): SpaceEnvironment {
  const group = new Group();
  group.name = "xmas-space";

  const starCount = 1600;
  const positions = new Float32Array(starCount * 3);
  const colors = new Float32Array(starCount * 3);
  const random = seededRandom(77123);
  for (let index = 0; index < starCount; index += 1) {
    const radius = 64 + random() * 46;
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(2 * random() - 1);
    positions[index * 3] = Math.sin(phi) * Math.cos(theta) * radius;
    positions[index * 3 + 1] = Math.cos(phi) * radius;
    positions[index * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius;
    const warmth = random();
    colors[index * 3] = 0.72 + warmth * 0.28;
    colors[index * 3 + 1] = 0.76 + random() * 0.22;
    colors[index * 3 + 2] = 0.85 + random() * 0.15;
  }
  const starGeometry = new BufferGeometry();
  starGeometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  starGeometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  const stars = new Points(
    starGeometry,
    new PointsMaterial({
      size: 0.55,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  stars.name = "xmas-space-stars";
  stars.frustumCulled = false;
  group.add(stars);

  const earthMap = createEarthTexture();
  const earth = new Mesh(
    new SphereGeometry(8.2, 48, 32),
    new MeshStandardMaterial({
      map: earthMap,
      emissive: 0x3a5f8f,
      emissiveMap: earthMap,
      emissiveIntensity: 0.4,
      roughness: 0.82,
      metalness: 0,
    }),
  );
  earth.name = "xmas-space-earth";
  earth.position.set(12, 6.5, -25);
  earth.rotation.z = 0.32;
  group.add(earth);

  const cloudMap = createCloudTexture();
  const clouds = new Mesh(
    new SphereGeometry(8.48, 40, 28),
    new MeshStandardMaterial({
      map: cloudMap,
      emissive: 0xffffff,
      emissiveMap: cloudMap,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      roughness: 1,
      metalness: 0,
    }),
  );
  clouds.name = "xmas-space-clouds";
  clouds.position.copy(earth.position);
  clouds.rotation.z = 0.32;
  group.add(clouds);

  const moonMap = createMoonTexture();
  const moon = new Mesh(
    new SphereGeometry(3.4, 36, 24),
    new MeshStandardMaterial({
      map: moonMap,
      emissive: 0x8b8a86,
      emissiveMap: moonMap,
      emissiveIntensity: 0.32,
      roughness: 0.95,
      metalness: 0,
    }),
  );
  moon.name = "xmas-space-moon";
  moon.position.set(-18, 9, -24);
  group.add(moon);

  return { group, earth, clouds, moon, stars };
}

interface BedNook {
  group: Group;
  flapPivot: Group;
  flap: Mesh;
  pickLookup: Set<Mesh>;
}

function createPostcardTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 192;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#f6efe2";
    context.fillRect(0, 0, 256, 192);
    context.strokeStyle = "#c9b79d";
    context.lineWidth = 4;
    context.strokeRect(6, 6, 244, 180);
    context.strokeStyle = "#b78f6a";
    context.lineWidth = 2;
    for (let line = 0; line < 4; line += 1) {
      context.beginPath();
      context.moveTo(26, 104 + line * 16);
      context.lineTo(150, 104 + line * 16);
      context.stroke();
    }
    context.strokeStyle = "#b03a3a";
    context.lineWidth = 3;
    context.strokeRect(188, 22, 42, 50);
    context.fillStyle = "#b03a3a";
    context.beginPath();
    context.arc(203, 48, 7, 0, Math.PI * 2);
    context.arc(215, 48, 7, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.moveTo(195, 53);
    context.lineTo(209, 66);
    context.lineTo(223, 53);
    context.closePath();
    context.fill();
    context.fillStyle = "#8a6a4a";
    context.font = "bold 22px serif";
    context.fillText("Merry Christmas", 24, 62);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

interface VinylPlayer {
  group: Group;
  platter: Group;
  tonearm: Group;
  pickLookup: Set<Mesh>;
}

function createVinylFaceTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#141417";
    context.fillRect(0, 0, 256, 256);
    for (let radius = 124; radius > 52; radius -= 6) {
      context.beginPath();
      context.arc(128, 128, radius, 0, Math.PI * 2);
      context.strokeStyle = radius % 12 === 0 ? "rgba(105,105,116,0.55)" : "rgba(54,54,62,0.55)";
      context.lineWidth = 2;
      context.stroke();
    }
    context.beginPath();
    context.arc(128, 128, 48, 0, Math.PI * 2);
    context.fillStyle = "#b3262e";
    context.fill();
    context.strokeStyle = "#e8c15a";
    context.lineWidth = 4;
    context.stroke();
    context.fillStyle = "#f3d77a";
    context.beginPath();
    context.moveTo(128, 96);
    context.lineTo(134, 110);
    context.lineTo(149, 112);
    context.lineTo(138, 122);
    context.lineTo(141, 137);
    context.lineTo(128, 129);
    context.lineTo(115, 137);
    context.lineTo(118, 122);
    context.lineTo(107, 112);
    context.lineTo(122, 110);
    context.closePath();
    context.fill();
    context.font = "bold 13px serif";
    context.textAlign = "center";
    context.fillStyle = "#f4e7c3";
    context.fillText("NOEL", 128, 158);
    context.beginPath();
    context.arc(128, 128, 6, 0, Math.PI * 2);
    context.fillStyle = "#0c0c0e";
    context.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createVinylPlayer(pbr: PbrLibrary): VinylPlayer {
  const group = new Group();
  group.name = "xmas-vinyl-player";
  group.position.set(VINYL_CENTER.x, 0, VINYL_CENTER.z);
  group.rotation.y = VINYL_CENTER.yaw;
  const pickLookup = new Set<Mesh>();
  const walnutMat = withPbr(new MeshStandardMaterial({ color: 0x5b3721, roughness: 0.62 }), pbr.walnut);
  const darkWalnutMat = withPbr(new MeshStandardMaterial({ color: 0x4b2d1a, roughness: 0.7 }), pbr.walnut);
  const brassMat = withPbr(new MeshStandardMaterial({ color: 0xd9a52c, roughness: 0.3, metalness: 0.7 }), pbr.brass, 0xd9a52c);
  const addBox = (
    parent: Group,
    name: string,
    size: [number, number, number],
    position: [number, number, number],
    material: MeshStandardMaterial,
  ): Mesh => {
    const mesh = new Mesh(ensureUv1(new BoxGeometry(size[0], size[1], size[2])), material);
    mesh.name = name;
    mesh.position.set(position[0], position[1], position[2]);
    parent.add(mesh);
    return mesh;
  };
  addBox(group, "xmas-vinyl-cabinet", [0.98, 0.48, 0.64], [0, 0.3, 0], walnutMat);
  addBox(group, "xmas-vinyl-top", [1.04, 0.06, 0.7], [0, 0.57, 0], darkWalnutMat);
  addBox(
    group,
    "xmas-vinyl-deck",
    [0.76, 0.055, 0.54],
    [0, 0.625, 0],
    new MeshStandardMaterial({ color: 0x232327, roughness: 0.45, metalness: 0.25 }),
  );
  const platter = new Group();
  platter.name = "xmas-vinyl-platter";
  platter.position.set(-0.06, 0.665, 0);
  group.add(platter);
  const record = new Mesh(
    ensureUv1(new CylinderGeometry(0.3, 0.3, 0.018, 40)),
    new MeshStandardMaterial({ color: 0x121215, roughness: 0.32, metalness: 0.15 }),
  );
  record.name = "xmas-vinyl-record";
  platter.add(record);
  pickLookup.add(record);
  const faceMap = createVinylFaceTexture();
  const grooves = new Mesh(
    new CircleGeometry(0.29, 48),
    new MeshStandardMaterial({ map: faceMap, roughness: 0.38, metalness: 0.2 }),
  );
  grooves.name = "xmas-vinyl-grooves";
  grooves.rotation.x = -Math.PI / 2;
  grooves.position.y = 0.0105;
  platter.add(grooves);
  pickLookup.add(grooves);
  const spindle = new Mesh(
    ensureUv1(new CylinderGeometry(0.014, 0.014, 0.06, 12)),
    new MeshStandardMaterial({ color: 0xd8dde4, roughness: 0.25, metalness: 0.85 }),
  );
  spindle.name = "xmas-vinyl-spindle";
  spindle.position.y = 0.02;
  platter.add(spindle);
  const tonearm = new Group();
  tonearm.name = "xmas-vinyl-tonearm";
  tonearm.position.set(0.36, 0.68, -0.23);
  tonearm.rotation.y = VINYL_IDLE_ARM;
  group.add(tonearm);
  const armPivot = new Mesh(
    ensureUv1(new CylinderGeometry(0.05, 0.055, 0.05, 16)),
    brassMat,
  );
  armPivot.name = "xmas-vinyl-arm-pivot";
  armPivot.position.y = 0.015;
  tonearm.add(armPivot);
  const arm = addBox(
    tonearm,
    "xmas-vinyl-arm",
    [0.022, 0.02, 0.48],
    [0, 0.03, 0.24],
    new MeshStandardMaterial({ color: 0xc7ccd3, roughness: 0.3, metalness: 0.8 }),
  );
  pickLookup.add(arm);
  const cartridge = addBox(
    tonearm,
    "xmas-vinyl-cartridge",
    [0.05, 0.028, 0.07],
    [0, 0.03, 0.5],
    new MeshStandardMaterial({ color: 0x26262a, roughness: 0.4, metalness: 0.3 }),
  );
  pickLookup.add(cartridge);
  addBox(
    tonearm,
    "xmas-vinyl-counterweight",
    [0.06, 0.045, 0.06],
    [0, 0.03, -0.05],
    new MeshStandardMaterial({ color: 0x3b3b40, roughness: 0.35, metalness: 0.5 }),
  );
  return { group, platter, tonearm, pickLookup };
}

interface Airlock {
  group: Group;
  hinge: Group;
  wheel: Group;
  lamp: Mesh;
  pickLookup: Set<Mesh>;
}

function createAirlock(pbr: PbrLibrary): Airlock {
  const group = new Group();
  group.name = "xmas-airlock";
  group.position.set(AIRLOCK_CENTER.x, AIRLOCK_CENTER.y, AIRLOCK_CENTER.z);
  const pickLookup = new Set<Mesh>();
  const bulkheadMat = withPbr(new MeshStandardMaterial({ color: 0x4b2d1a, roughness: 0.68 }), pbr.walnut);
  const brassMat = withPbr(new MeshStandardMaterial({ color: 0xc99b4a, roughness: 0.3, metalness: 0.72 }), pbr.brass, 0xc99b4a);
  const doorMat = new MeshStandardMaterial({ color: 0x59616b, roughness: 0.4, metalness: 0.68 });
  const frameMat = withPbr(new MeshStandardMaterial({ color: 0xc99b4a, roughness: 0.3, metalness: 0.72 }), pbr.brass, 0xc99b4a);
  const bulkhead = new Mesh(ensureUv1(new BoxGeometry(1.95, 1.95, 0.08)), bulkheadMat);
  bulkhead.name = "xmas-airlock-bulkhead";
  bulkhead.position.z = -0.03;
  group.add(bulkhead);
  const frame = new Mesh(new TorusGeometry(0.68, 0.07, 12, 40), frameMat);
  frame.name = "xmas-airlock-frame";
  frame.position.z = 0.06;
  group.add(frame);
  const hinge = new Group();
  hinge.name = "xmas-airlock-hinge";
  hinge.position.set(-0.62, 0, 0.1);
  group.add(hinge);
  const door = new Mesh(ensureUv1(new CylinderGeometry(0.62, 0.62, 0.09, 36)), doorMat);
  door.name = "xmas-airlock-door";
  door.rotation.x = Math.PI / 2;
  door.position.set(0.62, 0, 0.02);
  hinge.add(door);
  const doorRing = new Mesh(new TorusGeometry(0.5, 0.025, 8, 36), brassMat);
  doorRing.name = "xmas-airlock-door-ring";
  doorRing.position.set(0.62, 0, 0.075);
  hinge.add(doorRing);
  const wheel = new Group();
  wheel.name = "xmas-airlock-wheel";
  wheel.position.set(0.62, 0, 0.13);
  hinge.add(wheel);
  const wheelRim = new Mesh(new TorusGeometry(0.3, 0.032, 10, 32), brassMat);
  wheelRim.name = "xmas-airlock-wheel-rim";
  wheel.add(wheelRim);
  pickLookup.add(wheelRim);
  for (let index = 0; index < 3; index += 1) {
    const spoke = new Mesh(ensureUv1(new BoxGeometry(0.62, 0.032, 0.032)), brassMat);
    spoke.name = `xmas-airlock-spoke-${index}`;
    spoke.rotation.z = (index * Math.PI) / 3;
    wheel.add(spoke);
    pickLookup.add(spoke);
  }
  const hub = new Mesh(ensureUv1(new CylinderGeometry(0.085, 0.095, 0.06, 20)), doorMat);
  hub.name = "xmas-airlock-hub";
  hub.rotation.x = Math.PI / 2;
  hub.position.z = 0.01;
  wheel.add(hub);
  pickLookup.add(hub);
  const lamp = new Mesh(
    new SphereGeometry(0.065, 16, 12),
    new MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff3b30, emissiveIntensity: 1.1, roughness: 0.3 }),
  );
  lamp.name = "xmas-airlock-lamp";
  lamp.position.set(-0.5, 0.85, 0.14);
  group.add(lamp);
  return { group, hinge, wheel, lamp, pickLookup };
}

function createWrinkledPlane(width: number, height: number, seed: number, amplitude: number): PlaneGeometry {
  const geometry = new PlaneGeometry(width, height, 16, 20);
  const position = geometry.getAttribute("position");
  const random = seededRandom(seed);
  const offset = random() * Math.PI * 2;
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const wrinkle = Math.sin(x * 7.5 + y * 4.2 + offset) * amplitude
      + Math.sin(x * 17 - y * 9 + offset * 0.5) * amplitude * 0.45
      + Math.cos(y * 12.5 + x * 3) * amplitude * 0.3;
    const dent = Math.exp(-((x - 0.2) ** 2 + (y - 0.35) ** 2) * 4) * amplitude * -1.6;
    position.setZ(index, wrinkle + dent);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function createBedNook(pbr: PbrLibrary): BedNook {
  const group = new Group();
  group.name = "xmas-bed";
  group.position.set(3.55, 0, -1.95);
  group.rotation.y = -0.25;
  const pickLookup = new Set<Mesh>();
  const addBox = (
    name: string,
    size: [number, number, number],
    position: [number, number, number],
    material: MeshStandardMaterial,
  ): Mesh => {
    const mesh = new Mesh(ensureUv1(new BoxGeometry(size[0], size[1], size[2])), material);
    mesh.name = name;
    mesh.position.set(position[0], position[1], position[2]);
    group.add(mesh);
    return mesh;
  };
  addBox(
    "xmas-bed-frame",
    [1.9, 0.26, 2.3],
    [0, 0.2, 0],
    withPbr(new MeshStandardMaterial({ color: 0x5b3721, roughness: 0.64 }), pbr.walnut),
  );
  for (const [index, x, z] of [[0, -0.82, -0.95], [1, 0.82, -0.95], [2, -0.82, 0.95], [3, 0.82, 0.95]] as const) {
    addBox(
      `xmas-bed-leg-${index}`,
      [0.12, 0.18, 0.12],
      [x, 0.08, z],
      withPbr(new MeshStandardMaterial({ color: 0x4b2d1a, roughness: 0.7 }), pbr.walnut),
    );
  }
  addBox(
    "xmas-bed-headboard",
    [1.9, 0.7, 0.08],
    [0, 0.55, -1.12],
    withPbr(new MeshStandardMaterial({ color: 0x4b2d1a, roughness: 0.68 }), pbr.walnut),
  );
  addBox(
    "xmas-frost-window",
    [1.15, 0.55, 0.05],
    [0, 1.18, -1.14],
    withPbr(new MeshStandardMaterial({ color: 0xcfe6f5, roughness: 0.3, metalness: 0.05 }), pbr.frost),
  );
  addBox(
    "xmas-bed-mattress",
    [1.78, 0.24, 2.12],
    [0, 0.45, 0],
    withPbr(new MeshStandardMaterial({ color: 0xd8ccb9, roughness: 0.92 }), pbr.linen),
  );
  addBox(
    "xmas-bed-pillow",
    [0.78, 0.16, 0.38],
    [-0.12, 0.65, -0.78],
    withPbr(new MeshStandardMaterial({ color: 0xe7ddcb, roughness: 0.94 }), pbr.linen),
  );
  const blanket = new Mesh(
    ensureUv1(createWrinkledPlane(1.76, 2.0, 31415, 0.028)),
    withPbr(new MeshStandardMaterial({ color: 0x8a1f26, roughness: 0.9, side: DoubleSide }), pbr.knit),
  );
  blanket.name = "xmas-bed-blanket";
  blanket.rotation.x = -Math.PI / 2;
  blanket.position.set(0, 0.605, 0.02);
  group.add(blanket);

  const postcardMap = createPostcardTexture();
  const postcard = addBox(
    "xmas-postcard",
    [0.34, 0.012, 0.24],
    [0.52, 0.634, 0.5],
    new MeshStandardMaterial({
      map: postcardMap,
      emissive: 0x554433,
      emissiveMap: postcardMap,
      emissiveIntensity: 0.18,
      roughness: 0.86,
      metalness: 0,
    }),
  );
  postcard.rotation.y = -0.14;

  const flapPivot = new Group();
  flapPivot.name = "xmas-bed-flap-pivot";
  flapPivot.position.set(0.14, 0.656, 0.14);
  group.add(flapPivot);
  const flap = new Mesh(
    ensureUv1(createWrinkledPlane(0.68, 0.64, 27182, 0.012)),
    withPbr(new MeshStandardMaterial({ color: 0x9c2830, roughness: 0.9, side: DoubleSide }), pbr.knit),
  );
  flap.name = "xmas-bed-flap";
  flap.rotation.x = -Math.PI / 2;
  flap.position.set(0.34, 0, 0.32);
  flapPivot.add(flap);
  pickLookup.add(flap);
  pickLookup.add(postcard);
  return { group, flapPivot, flap, pickLookup };
}

function buildWorld(pbr: PbrLibrary, physicsBodies: XmasPhysicsBodyDescriptor[]): {
  visuals: VisualEntry[];
  decorGroup: Group;
  treeGroup: Group;
  bellMeshes: Mesh[];
  lights: PointLight[];
  drawerGroups: Group[];
  drawerPickLookup: Map<Mesh, number>;
  space: SpaceEnvironment;
  bed: BedNook;
  vinyl: VinylPlayer;
  airlock: Airlock;
} {
  const visuals: VisualEntry[] = [];
  const decorGroup = new Group();
  const treeGroup = new Group();
  decorGroup.add(treeGroup);
  const bellMeshes: Mesh[] = [];
  const lights: PointLight[] = [];
  const giftColors = [0xc0392b, 0x1e7a4b, 0xd4a017, 0xe9e2d0, 0x8e2f3c];
  for (let index = 0; index < XMAS_GIFT_COUNT; index += 1) {
    const descriptor = physicsBodies[GIFT_START + index]!;
    const [hx, hy, hz] = descriptor.params as [number, number, number];
    const geometry = ensureUv1(new BoxGeometry(hx * 2, hy * 2, hz * 2));
    const material = new MeshStandardMaterial({
      color: giftColors[index % giftColors.length]!,
      roughness: 0.42,
      metalness: 0.18,
    });
    const useGreenWrap = index % 5 === 1 || index % 5 === 2;
    withPbr(material, useGreenWrap ? pbr.giftGreen : pbr.giftRed);
    const mesh = new Mesh(geometry, material);
    mesh.name = `xmas-gift-${index}`;
    visuals.push({ mesh, index: GIFT_START + index });
  }
  const candyColors = [0xf4f1e8, 0xe14b4b, 0x43a36b, 0xf2c14e, 0xe8a0b4];
  for (let index = 0; index < XMAS_CANDY_COUNT; index += 1) {
    const radius = physicsBodies[CANDY_START + index]!.params[0]!;
    const geometry = new SphereGeometry(radius, 12, 10);
    const material = new MeshStandardMaterial({
      color: candyColors[index % candyColors.length]!,
      roughness: 0.3,
      metalness: 0.05,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = `xmas-candy-${index}`;
    visuals.push({ mesh, index: CANDY_START + index });
  }

  // Christmas tree: trunk, three layered cones, golden topper and small emissive ornaments.
  const treeX = -1.55;
  const treeZ = -0.45;
  const addDecor = (mesh: Mesh) => {
    treeGroup.add(mesh);
    return mesh;
  };
  const trunk = new Mesh(
    ensureUv1(new CylinderGeometry(0.16, 0.2, 0.55, 12)),
    withPbr(new MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.85 }), pbr.oak),
  );
  trunk.position.set(treeX, 0.28, treeZ);
  addDecor(trunk);
  const pot = new Mesh(
    ensureUv1(new CylinderGeometry(0.26, 0.32, 0.36, 18)),
    withPbr(new MeshStandardMaterial({ color: 0x8a4326, roughness: 0.45, metalness: 0.05 }), pbr.terracotta),
  );
  pot.name = "xmas-terracotta-pot";
  pot.position.set(treeX, 0.2, treeZ);
  addDecor(pot);
  const layers: Array<[number, number, number, number]> = [
    [0.98, 1.05, 1.02, 0x1d5a38],
    [0.74, 0.95, 1.62, 0x236843],
    [0.5, 0.82, 2.18, 0x2b774d],
  ];
  for (const [radius, height, y, color] of layers) {
    const cone = new Mesh(
      ensureUv1(new ConeGeometry(radius, height, 20)),
      withPbr(new MeshStandardMaterial({ color, roughness: 0.72 }), pbr.pine),
    );
    cone.position.set(treeX, y, treeZ);
    addDecor(cone);
  }
  const topper = new Mesh(
    ensureUv1(new SphereGeometry(0.14, 10, 8)),
    withPbr(
      new MeshStandardMaterial({ color: 0xffd45a, emissive: 0xffb300, emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.4 }),
      pbr.brass,
    ),
  );
  topper.position.set(treeX, 2.72, treeZ);
  addDecor(topper);
  const ornamentColors = [0xe74c3c, 0xf1c40f, 0x5dade2, 0xffffff, 0xe67e22];
  for (let index = 0; index < 10; index += 1) {
    const band = index % 3;
    const radius = [0.7, 0.5, 0.32][band]!;
    const y = [1.25, 1.82, 2.32][band]!;
    const angle = index * 1.9 + band * 0.7;
    const ornament = new Mesh(
      new SphereGeometry(0.055, 8, 6),
      new MeshStandardMaterial({
        color: ornamentColors[index % ornamentColors.length]!,
        emissive: ornamentColors[index % ornamentColors.length]!,
        emissiveIntensity: 0.55,
        roughness: 0.25,
        metalness: 0.3,
      }),
    );
    ornament.position.set(treeX + Math.cos(angle) * radius, y, treeZ + Math.sin(angle) * radius);
    addDecor(ornament);
  }
  // Two brass bells hanging near the tree.
  for (const [index, x, y, z] of [[0, -0.95, 2.05, -0.95], [1, -2.12, 2.1, -0.25]] as const) {
    const bell = new Mesh(
      ensureUv1(new CylinderGeometry(0.08, 0.15, 0.24, 12, 1, true)),
      withPbr(new MeshStandardMaterial({ color: 0xd9a52c, metalness: 0.75, roughness: 0.3, side: DoubleSide }), pbr.brass),
    );
    bell.position.set(x, y, z);
    bell.name = `xmas-bell-${index}`;
    addDecor(bell);
    bellMeshes.push(bell);
  }
  // Candy bowl visual (the matching physics body is the static trigger above it).
  const bowl = new Mesh(
    ensureUv1(new CylinderGeometry(0.58, 0.46, 0.2, 20)),
    withPbr(new MeshStandardMaterial({ color: 0xd8d0c2, roughness: 0.35, metalness: 0.1 }), pbr.marble),
  );
  bowl.position.set(BOWL_CENTER.x, 0.1, BOWL_CENTER.z);
  decorGroup.add(bowl);
  // Honed limestone hearth slab, velvet rug and linen gift mat showcase the expanded PBR sets.
  const hearth = new Mesh(
    ensureUv1(new CylinderGeometry(1.3, 1.34, 0.03, 40)),
    withPbr(new MeshStandardMaterial({ color: 0x8f8677, roughness: 0.7, metalness: 0 }), pbr.stone),
  );
  hearth.name = "xmas-stone-hearth";
  hearth.position.set(treeX, 0.015, treeZ);
  decorGroup.add(hearth);
  const rug = new Mesh(
    ensureUv1(new CylinderGeometry(1.02, 1.06, 0.025, 36)),
    withPbr(new MeshStandardMaterial({ color: 0x6e1f2a, roughness: 0.86, metalness: 0 }), pbr.velvet),
  );
  rug.name = "xmas-velvet-rug";
  rug.position.set(treeX, 0.043, treeZ);
  decorGroup.add(rug);
  const giftMat = new Mesh(
    ensureUv1(new BoxGeometry(1.5, 0.01, 1.15)),
    withPbr(new MeshStandardMaterial({ color: 0xcdbfa8, roughness: 0.85, metalness: 0 }), pbr.linen),
  );
  giftMat.name = "xmas-linen-mat";
  giftMat.position.set(0.2, 0.022, 0.3);
  decorGroup.add(giftMat);
  // Two plaster pillar candles with emissive flames on the hearth side.
  for (const [index, x, z, height] of [[0, -0.42, -1.02, 0.26], [1, -0.14, -1.18, 0.44]] as const) {
    const candle = new Mesh(
      ensureUv1(new CylinderGeometry(0.065, 0.075, height, 14)),
      withPbr(new MeshStandardMaterial({ color: 0xd9ceb8, roughness: 0.82, metalness: 0 }), pbr.plaster),
    );
    candle.name = `xmas-plaster-candle-${index}`;
    candle.position.set(x, height / 2 + 0.02, z);
    addDecor(candle);
    const flame = new Mesh(
      new SphereGeometry(0.032, 8, 6),
      new MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffa726, emissiveIntensity: 1.6, roughness: 0.3 }),
    );
    flame.name = `xmas-candle-flame-${index}`;
    flame.position.set(x, height + 0.075, z);
    addDecor(flame);
  }
  // Dark walnut yule logs resting on the hearth edge.
  for (const [index, x, y, z, rotY] of [[0, -0.86, 0.16, -0.92, 0.3], [1, -0.84, 0.37, -0.95, 0.12], [2, -0.88, 0.15, -0.62, 1.1]] as const) {
    const log = new Mesh(
      ensureUv1(new CylinderGeometry(0.11, 0.12, 0.72, 14)),
      withPbr(new MeshStandardMaterial({ color: 0x4b2d1a, roughness: 0.72, metalness: 0 }), pbr.walnut),
    );
    log.name = `xmas-walnut-log-${index}`;
    log.position.set(x, y, z);
    log.rotation.set(0, rotY, Math.PI / 2);
    decorGroup.add(log);
  }
  // Two leather-bound carol books beside the gift mat.
  for (const [index, x, y, z, w, h, d, rotY] of [
    [0, 0.98, 0.048, -0.28, 0.3, 0.055, 0.22, 0.28],
    [1, 0.96, 0.113, -0.26, 0.26, 0.048, 0.2, -0.2],
  ] as const) {
    const book = new Mesh(
      ensureUv1(new BoxGeometry(w, h, d)),
      withPbr(new MeshStandardMaterial({ color: 0x7a4527, roughness: 0.6, metalness: 0 }), pbr.leather),
    );
    book.name = `xmas-leather-book-${index}`;
    book.position.set(x, y, z);
    book.rotation.y = rotY;
    decorGroup.add(book);
  }
  // Speckled indigo ceramic mug with a handle near the hearth.
  const mug = new Mesh(
    ensureUv1(new CylinderGeometry(0.075, 0.068, 0.15, 16)),
    withPbr(new MeshStandardMaterial({ color: 0x2c5b7a, roughness: 0.25, metalness: 0.05 }), pbr.ceramic),
  );
  mug.name = "xmas-ceramic-mug";
  mug.position.set(0.75, 0.095, -0.95);
  decorGroup.add(mug);
  const mugHandle = new Mesh(
    ensureUv1(new TorusGeometry(0.048, 0.013, 8, 16, Math.PI * 1.25)),
    withPbr(new MeshStandardMaterial({ color: 0x2c5b7a, roughness: 0.25, metalness: 0.05 }), pbr.ceramic),
  );
  mugHandle.name = "xmas-ceramic-mug-handle";
  mugHandle.position.set(0.848, 0.1, -0.95);
  mugHandle.rotation.z = -Math.PI * 0.55;
  decorGroup.add(mugHandle);
  // Folded Nordic knit throw draped over the rug edge.
  for (const [index, x, y, z, w, h, d, rotY] of [
    [0, -0.95, 0.083, 0.22, 0.52, 0.055, 0.4, 0.2],
    [1, -0.95, 0.135, 0.22, 0.48, 0.05, 0.36, -0.1],
  ] as const) {
    const throwFold = new Mesh(
      ensureUv1(new BoxGeometry(w, h, d)),
      withPbr(new MeshStandardMaterial({ color: 0x8a1f26, roughness: 0.86, metalness: 0 }), pbr.knit),
    );
    throwFold.name = `xmas-knit-throw-${index}`;
    throwFold.position.set(x, y, z);
    throwFold.rotation.y = rotY;
    decorGroup.add(throwFold);
  }
  // Weathered brick fireplace surround behind the tree, with snow drifts near the airlock.
  const fireplace = new Mesh(
    ensureUv1(new BoxGeometry(1.9, 1.05, 0.28)),
    withPbr(new MeshStandardMaterial({ color: 0x8f3f2e, roughness: 0.86, metalness: 0 }), pbr.brick),
  );
  fireplace.name = "xmas-brick-fireplace";
  fireplace.position.set(treeX, 0.54, -2.12);
  decorGroup.add(fireplace);
  for (const [index, x, y, z, sx, sy, sz] of [
    [0, 0.1, 0.05, -3.55, 0.55, 0.12, 0.38],
    [1, 1.85, 0.04, -3.7, 0.42, 0.1, 0.3],
  ] as const) {
    const drift = new Mesh(
      new SphereGeometry(1, 18, 12),
      withPbr(new MeshStandardMaterial({ color: 0xeef4fb, roughness: 0.72, metalness: 0 }), pbr.snow),
    );
    drift.name = `xmas-snow-drift-${index}`;
    drift.position.set(x, y, z);
    drift.scale.set(sx, sy, sz);
    decorGroup.add(drift);
  }
  // Three-layer damped drawer desk with polaroid, candy cane and mini gift inside.
  const drawerDesk = createDrawerDesk(pbr);
  decorGroup.add(drawerDesk.group);
  // Warm fairy lights.
  for (const [x, y, z, intensity, color] of [[-0.4, 2.65, 0.6, 16, 0xffc46b], [1.5, 1.7, 0.5, 10, 0xff9d4d], [-1.55, 2.7, -0.45, 8, 0xffdf8a]] as const) {
    const light = new PointLight(color, intensity, 7, 2);
    light.position.set(x, y, z);
    lights.push(light);
  }
  const space = createSpaceEnvironment();
  decorGroup.add(space.group);
  const bed = createBedNook(pbr);
  decorGroup.add(bed.group);
  const vinyl = createVinylPlayer(pbr);
  decorGroup.add(vinyl.group);
  const airlock = createAirlock(pbr);
  decorGroup.add(airlock.group);
  return {
    visuals,
    decorGroup,
    treeGroup,
    bellMeshes,
    lights,
    drawerGroups: drawerDesk.drawerGroups,
    drawerPickLookup: drawerDesk.pickLookup,
    space,
    bed,
    vinyl,
    airlock,
  };
}

interface MusicTrack {
  name: string;
  stepMs: number;
  melody: readonly number[];
  bass: readonly number[];
  harmony: readonly number[];
}

const MUSIC_TRACKS: readonly MusicTrack[] = [
  {
    name: "Jingle Bells",
    stepMs: 240,
    melody: [
      659.25, 659.25, 659.25, 0,
      659.25, 659.25, 659.25, 0,
      659.25, 783.99, 523.25, 587.25,
      659.25, 0, 0, 0,
    ],
    bass: [
      130.81, 0, 0, 0,
      130.81, 0, 0, 0,
      174.61, 0, 0, 0,
      196, 0, 0, 0,
    ],
    harmony: [
      523.25, 0, 0, 0,
      523.25, 0, 0, 0,
      392, 0, 0, 0,
      440, 0, 0, 0,
    ],
  },
  {
    name: "Silent Night",
    stepMs: 300,
    melody: [
      392, 440, 392, 329.63, 392, 440, 392, 329.63,
      587.33, 587.33, 493.88, 0, 523.25, 523.25, 392, 0,
      392, 392, 493.88, 440, 392, 440, 392, 329.63,
      392, 440, 392, 329.63, 523.25, 493.88, 440, 392,
    ],
    bass: [
      130.81, 0, 0, 0, 130.81, 0, 0, 0,
      98, 0, 0, 0, 98, 0, 0, 0,
      130.81, 0, 0, 0, 130.81, 0, 0, 0,
      98, 0, 0, 0, 130.81, 0, 0, 0,
    ],
    harmony: [
      261.63, 0, 0, 0, 261.63, 0, 0, 0,
      196, 0, 0, 0, 196, 0, 0, 0,
      261.63, 0, 0, 0, 261.63, 0, 0, 0,
      196, 0, 0, 0, 261.63, 0, 0, 0,
    ],
  },
  {
    name: "Deck the Halls",
    stepMs: 320,
    melody: [
      587.33, 587.33, 587.33, 440, 523.25, 523.25, 523.25, 392,
      587.33, 587.33, 587.33, 440, 523.25, 523.25, 523.25, 392,
      440, 493.88, 523.25, 587.33, 523.25, 493.88, 440, 392,
      440, 493.88, 523.25, 587.33, 523.25, 493.88, 440, 0,
    ],
    bass: [
      196, 0, 0, 0, 196, 0, 0, 0,
      146.83, 0, 0, 0, 146.83, 0, 0, 0,
      196, 0, 0, 0, 196, 0, 0, 0,
      146.83, 0, 0, 0, 196, 0, 0, 0,
    ],
    harmony: [
      293.66, 0, 0, 0, 293.66, 0, 0, 0,
      220, 0, 0, 0, 220, 0, 0, 0,
      293.66, 0, 0, 0, 293.66, 0, 0, 0,
      220, 0, 0, 0, 293.66, 0, 0, 0,
    ],
  },
];

function scheduleVoice(
  context: AudioContext,
  frequency: number,
  type: OscillatorType,
  peak: number,
  at: number,
  decay: number,
): void {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(at);
  oscillator.stop(at + decay + 0.02);
}

function playChime(): void {
  try {
    const Ctor = window.AudioContext;
    if (!Ctor) return;
    const context = new Ctor();
    const now = context.currentTime;
    [659.25, 987.77, 1318.51].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      const start = now + index * 0.06;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.07, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.36);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.4);
    });
    window.setTimeout(() => { void context.close().catch(() => undefined); }, 700);
  } catch {
    // Audio is an optional enhancement; headless or blocked audio contexts must not break the demo.
  }
}

function resetMetadataPose(
  nodes: Map<string, Object3D>,
  descriptors: XmasPhysicsBodyDescriptor[],
): void {
  for (const descriptor of descriptors) {
    const node = nodes.get(descriptor.id);
    if (!node) continue;
    node.position.set(descriptor.position.x, descriptor.position.y, descriptor.position.z);
    node.quaternion.set(descriptor.rotation.x, descriptor.rotation.y, descriptor.rotation.z, descriptor.rotation.w);
  }
}

function syncVisuals(visuals: VisualEntry[], nodes: Map<string, Object3D>): void {
  for (const visual of visuals) {
    const node = nodes.get(visual.mesh.name);
    if (!node) continue;
    visual.mesh.position.copy(node.position);
    visual.mesh.quaternion.copy(node.quaternion);
  }
}

/** Builds the diorama meshes, starts the runtime scene physics playback and rAF loop, and returns a handle. */
export async function attachChristmasDemo(scene: Scene): Promise<ChristmasDemoHandle> {
  const pbr = await loadMaterialLibrary();
  const physicsBodies = buildChristmasPhysicsDescriptors();
  const { visuals, decorGroup, treeGroup, bellMeshes, lights, drawerGroups, drawerPickLookup, space, bed, vinyl, airlock } = buildWorld(pbr.sets, physicsBodies);
  const physicsRoot = buildChristmasPhysicsScene(physicsBodies);
  const physicsNodes = new Map<string, Object3D>();
  for (const descriptor of physicsBodies) {
    const node = physicsRoot.getObjectByName(descriptor.id);
    if (!node) throw new Error(`Merry Christmas physics node '${descriptor.id}' is missing.`);
    physicsNodes.set(descriptor.id, node);
  }
  const initialPlayback = await createScenePhysicsPlayback(physicsRoot);
  if (!initialPlayback) throw new Error("Merry Christmas physics metadata did not assemble any bodies.");
  let playback: ScenePhysicsPlayback = initialPlayback;

  const root = new Group();
  root.name = ROOT_NAME;
  for (const visual of visuals) root.add(visual.mesh);
  root.add(decorGroup);
  for (const light of lights) root.add(light);
  root.add(physicsRoot);
  scene.add(root);
  syncVisuals(visuals, physicsNodes);

  let stepIndex = 0;
  let elapsedSeconds = 0;
  let burstCount = 0;
  let zeroGravity = false;
  let wireframe = false;
  let pointCloud: Points | null = null;
  let paused = false;
  let lightsOn = true;
  let musicOn = false;
  let musicTrackIndex = 0;
  let bellsRung = 0;
  let shakeRemaining = 0;
  let postcardRevealed = false;
  let coverLift = 0;
  let vinylPlaying = false;
  let vinylSpin = 0;
  let vinylSpinVelocity = 0;
  let airlockOpen = false;
  let airlockTurns = 0;
  let airlockWheelTarget = 0;
  let airlockWheelAngle = 0;
  let airlockOpenProgress = 0;
  let lastHit: string | null = null;
  let disposed = false;
  const drawerTargets = Array.from({ length: DRAWER_COUNT }, () => 0);
  const drawerPositions = Array.from({ length: DRAWER_COUNT }, () => 0);
  const drawerVelocities = Array.from({ length: DRAWER_COUNT }, () => 0);
  const toggleDrawer = (index: number): boolean => {
    if (index < 0 || index >= DRAWER_COUNT) return false;
    drawerTargets[index] = drawerTargets[index]! > 0.5 ? 0 : 1;
    return drawerTargets[index] === 1;
  };
  const updateDrawers = (delta: number) => {
    const step = Math.min(delta, 0.05);
    for (let index = 0; index < DRAWER_COUNT; index += 1) {
      const target = drawerTargets[index]!;
      const displacement = target - drawerPositions[index]!;
      drawerVelocities[index]! += (displacement * DRAWER_SPRING_STIFFNESS - drawerVelocities[index]! * DRAWER_SPRING_DAMPING) * step;
      drawerPositions[index]! += drawerVelocities[index]! * step;
      if (Math.abs(target - drawerPositions[index]!) < 0.0005 && Math.abs(drawerVelocities[index]!) < 0.001) {
        drawerPositions[index] = target;
        drawerVelocities[index] = 0;
      }
      drawerGroups[index]!.position.z = drawerPositions[index]! * DRAWER_OPEN_DISTANCE;
    }
  };
  const baseLightIntensities = lights.map((light) => light.intensity);
  let musicContext: AudioContext | null = null;
  let musicTimer: number | null = null;
  let musicStep = 0;
  const currentMusicTrack = (): MusicTrack => MUSIC_TRACKS[musicTrackIndex % MUSIC_TRACKS.length]!;
  const stopMusic = () => {
    musicOn = false;
    if (musicTimer !== null) {
      window.clearInterval(musicTimer);
      musicTimer = null;
    }
    if (musicContext) {
      const context = musicContext;
      musicContext = null;
      void context.close().catch(() => undefined);
    }
  };
  const tickMusic = () => {
    const context = musicContext;
    if (!context) return;
    const track = currentMusicTrack();
    const step = musicStep;
    musicStep += 1;
    try {
      const at = context.currentTime;
      const melody = track.melody[step % track.melody.length] ?? 0;
      if (melody > 0) scheduleVoice(context, melody, "triangle", 0.045, at, 0.24);
      const bass = track.bass[step % track.bass.length] ?? 0;
      if (bass > 0) scheduleVoice(context, bass, "sine", 0.055, at, 0.7);
      const harmony = track.harmony[step % track.harmony.length] ?? 0;
      if (harmony > 0) scheduleVoice(context, harmony, "sine", 0.022, at, 0.32);
    } catch {
      // Optional audio enhancement; keep stepping silently on failure.
    }
  };
  const startMusicTimer = () => {
    if (musicTimer !== null) {
      window.clearInterval(musicTimer);
      musicTimer = null;
    }
    musicStep = 0;
    tickMusic();
    musicTimer = window.setInterval(tickMusic, currentMusicTrack().stepMs);
  };
  let vinylContext: AudioContext | null = null;
  let vinylSource: AudioBufferSourceNode | null = null;
  const stopVinylAudio = () => {
    const source = vinylSource;
    const context = vinylContext;
    vinylSource = null;
    vinylContext = null;
    if (source) {
      try {
        source.stop();
      } catch {
        // Already stopped or never started.
      }
      try {
        source.disconnect();
      } catch {
        // Ignore disconnect on a closed context.
      }
    }
    if (context) void context.close().catch(() => undefined);
  };
  const startVinylAudio = () => {
    try {
      const Ctor = window.AudioContext;
      if (!Ctor) return;
      const context = new Ctor();
      if (context.state === "suspended") void context.resume().catch(() => undefined);
      const length = Math.floor(context.sampleRate * 2);
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const data = buffer.getChannelData(0);
      let seed = 20261225;
      for (let index = 0; index < length; index += 1) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const noise = (seed / 4294967295) * 2 - 1;
        data[index] = noise * (index % 4800 < 8 ? 0.7 : 0.08);
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 2400;
      const gain = context.createGain();
      gain.gain.value = 0.03;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(context.destination);
      source.start();
      vinylContext = context;
      vinylSource = source;
    } catch {
      vinylContext = null;
      vinylSource = null;
    }
  };
  const toggleVinylState = (): boolean => {
    if (disposed) return vinylPlaying;
    vinylPlaying = !vinylPlaying;
    if (vinylPlaying) startVinylAudio();
    else stopVinylAudio();
    return vinylPlaying;
  };
  const setAirlockLamp = (open: boolean) => {
    const material = airlock.lamp.material;
    if (!(material instanceof MeshStandardMaterial)) return;
    material.color.setHex(open ? 0x45d483 : 0xff3b30);
    material.emissive.setHex(open ? 0x2ecc71 : 0xff3b30);
    material.emissiveIntensity = open ? 1.8 : 1.1;
  };
  const turnAirlockWheelState = (): boolean => {
    if (disposed) return airlockOpen;
    if (airlockOpen) {
      airlockOpen = false;
      airlockTurns = 0;
      airlockWheelTarget = 0;
    } else {
      airlockTurns = Math.min(AIRLOCK_CLICKS_TO_OPEN, airlockTurns + 1);
      airlockWheelTarget += AIRLOCK_WHEEL_STEP;
      if (airlockTurns >= AIRLOCK_CLICKS_TO_OPEN) airlockOpen = true;
    }
    setAirlockLamp(airlockOpen);
    return airlockOpen;
  };
  let resetting = false;
  const candiesHit = new Set<string>();
  let triggerEnterCount = 0;
  let triggerStayCount = 0;
  let triggerExitCount = 0;
  let last = performance.now();
  let raf: number | null = null;

  const frame = (now: number) => {
    if (disposed) return;
    const delta = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    space.earth.rotation.y += delta * 0.02;
    space.clouds.rotation.y += delta * 0.034;
    space.moon.rotation.y += delta * 0.012;
    space.stars.rotation.y += delta * 0.003;
    coverLift += ((postcardRevealed ? 1 : 0) - coverLift) * Math.min(1, delta * 7);
    if (Math.abs((postcardRevealed ? 1 : 0) - coverLift) < 0.001) coverLift = postcardRevealed ? 1 : 0;
    bed.flapPivot.rotation.x = -coverLift * 1.15;
    if (shakeRemaining > 0) {
      shakeRemaining = Math.max(0, shakeRemaining - delta);
      const envelope = shakeRemaining / 0.9;
      const elapsed = 0.9 - shakeRemaining;
      treeGroup.rotation.z = Math.sin(elapsed * 26) * 0.055 * envelope;
      bellMeshes.forEach((bell, index) => {
        bell.rotation.z = Math.sin(elapsed * 30 + index * 0.8) * 0.35 * envelope;
      });
    } else if (treeGroup.rotation.z !== 0) {
      treeGroup.rotation.z = 0;
      for (const bell of bellMeshes) bell.rotation.z = 0;
    }
    updateDrawers(delta);
    vinylSpinVelocity += ((vinylPlaying ? 3.4 : 0) - vinylSpinVelocity) * Math.min(1, delta * 3.5);
    vinylSpin += vinylSpinVelocity * delta;
    vinyl.platter.rotation.y = vinylSpin;
    const vinylArmTarget = vinylPlaying ? VINYL_PLAY_ARM : VINYL_IDLE_ARM;
    vinyl.tonearm.rotation.y += (vinylArmTarget - vinyl.tonearm.rotation.y) * Math.min(1, delta * 5);
    airlockWheelAngle += (airlockWheelTarget - airlockWheelAngle) * Math.min(1, delta * 9);
    airlock.wheel.rotation.z = airlockWheelAngle;
    airlockOpenProgress += ((airlockOpen ? 1 : 0) - airlockOpenProgress) * Math.min(1, delta * 4.5);
    airlock.hinge.rotation.y = -airlockOpenProgress * 1.15;
    if (!resetting && !paused) {
      try {
        const stepped = playback.advance(delta);
        stepIndex = playback.stepIndex;
        elapsedSeconds = stepIndex * FIXED_DELTA;
        for (const event of playback.drainEvents()) {
          if (event.kind !== "trigger") continue;
          if (event.type === "enter") triggerEnterCount += 1;
          else if (event.type === "stay") triggerStayCount += 1;
          else if (event.type === "exit") triggerExitCount += 1;
          if (event.type !== "enter") continue;
          const other = event.bodyA === "xmas-bowl-trigger" ? event.bodyB : event.bodyB === "xmas-bowl-trigger" ? event.bodyA : null;
          if (other?.startsWith("xmas-candy-")) candiesHit.add(other);
        }
        if (stepped > 0) syncVisuals(visuals, physicsNodes);
      } catch {
        // Physics step failures keep the last rendered frame; the caller can reset.
      }
    }
    raf = window.requestAnimationFrame(frame);
  };
  raf = window.requestAnimationFrame(frame);

  return {
    snapshot() {
      return {
        active: !disposed,
        stepIndex,
        elapsedSeconds,
        gifts: XMAS_GIFT_COUNT,
        candies: XMAS_CANDY_COUNT,
        candiesHit: candiesHit.size,
        triggerEnterCount,
        triggerStayCount,
        triggerExitCount,
        burstCount,
        zeroGravity,
        wireframe,
        paused,
        lightsOn,
        musicOn,
        musicTrack: musicTrackIndex,
        musicTrackName: currentMusicTrack().name,
        bellsRung,
        drawers: drawerTargets.map((target) => target > 0.5),
        postcardRevealed,
        vinylPlaying,
        airlockOpen,
        airlockTurns,
        materials: [...pbr.ids],
        lastHit,
      };
    },
    pickAndBurst(clientX, clientY, camera, element) {
      if (disposed || resetting) return null;
      root.updateMatrixWorld(true);
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const pointer = new Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      const raycaster = new Raycaster();
      raycaster.setFromCamera(pointer, camera);
      const pickTargets = [
        ...visuals.map((visual) => visual.mesh),
        ...Array.from(drawerPickLookup.keys()),
        ...bed.pickLookup,
        ...vinyl.pickLookup,
        ...airlock.pickLookup,
      ];
      const hits = raycaster.intersectObjects(pickTargets, false);
      const hit = hits[0];
      if (!hit) return null;
      if (hit.object instanceof Mesh) {
        const drawerIndex = drawerPickLookup.get(hit.object);
        if (drawerIndex !== undefined) {
          toggleDrawer(drawerIndex);
          lastHit = `drawer-${drawerIndex}`;
          playChime();
          return lastHit;
        }
        if (bed.pickLookup.has(hit.object)) {
          postcardRevealed = !postcardRevealed;
          lastHit = "bed-cover";
          playChime();
          return lastHit;
        }
        if (vinyl.pickLookup.has(hit.object)) {
          toggleVinylState();
          lastHit = "vinyl";
          playChime();
          return lastHit;
        }
        if (airlock.pickLookup.has(hit.object)) {
          turnAirlockWheelState();
          lastHit = "airlock";
          playChime();
          return lastHit;
        }
      }
      const visual = visuals.find((entry) => entry.mesh === hit.object);
      if (!visual) return null;
      const isGift = visual.index >= GIFT_START && visual.index < CANDY_START;
      const label = `${isGift ? "gift" : "candy"}-${isGift ? visual.index - GIFT_START : visual.index - CANDY_START}`;
      lastHit = label;
      burstCount += 1;
      const angle = visual.index * 2.399963;
      const horizontal = (isGift ? 2.8 : 2.4) + (visual.index % 3) * 0.35;
      const upward = (isGift ? 4.8 : 5.2) + (visual.index % 4) * 0.3;
      const nodeId = physicsBodies[visual.index]?.id;
      if (nodeId) {
        playback.setVelocity(nodeId, {
          x: Math.cos(angle) * horizontal,
          y: upward,
          z: Math.sin(angle) * horizontal,
        });
      }
      playChime();
      return label;
    },
    toggleDrawer(index) {
      if (disposed || resetting) return false;
      return toggleDrawer(index);
    },
    burst() {
      if (disposed || resetting) return;
      burstCount += 1;
      for (let index = 1; index < physicsBodies.length; index += 1) {
        if (index === SENSOR_INDEX) continue;
        const isGift = index >= GIFT_START && index < CANDY_START;
        const angle = index * 2.399963;
        const horizontal = (isGift ? 2.4 : 2.1) + (index % 4) * 0.38;
        const upward = (isGift ? 3.9 : 4.4) + (index % 5) * 0.34;
        playback.setVelocity(physicsBodies[index]!.id, {
          x: Math.cos(angle) * horizontal,
          y: upward,
          z: Math.sin(angle) * horizontal,
        });
      }
      playChime();
    },
    toggleZeroGravity() {
      if (disposed) return zeroGravity;
      zeroGravity = !zeroGravity;
      playback.setGravity({ x: 0, y: zeroGravity ? 0 : GRAVITY_Y, z: 0 });
      return zeroGravity;
    },
    toggleWireframe() {
      wireframe = !wireframe;
      if (wireframe && !pointCloud) {
        pointCloud = buildPointCloud(root);
        if (pointCloud) root.add(pointCloud);
      }
      if (pointCloud) pointCloud.visible = wireframe;
      root.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          if ("wireframe" in material) (material as MeshStandardMaterial).wireframe = wireframe;
        }
      });
      return wireframe;
    },
    togglePaused() {
      if (disposed) return paused;
      paused = !paused;
      return paused;
    },
    toggleLights() {
      if (disposed) return lightsOn;
      lightsOn = !lightsOn;
      for (let index = 0; index < lights.length; index += 1) {
        lights[index]!.intensity = lightsOn ? (baseLightIntensities[index] ?? 10) : 0;
      }
      return lightsOn;
    },
    toggleMusic() {
      if (disposed) return musicOn;
      if (musicOn) {
        stopMusic();
        return false;
      }
      try {
        const Ctor = window.AudioContext;
        if (!Ctor) return false;
        const context = new Ctor();
        if (context.state === "suspended") void context.resume().catch(() => undefined);
        musicContext = context;
        musicOn = true;
        startMusicTimer();
      } catch {
        musicOn = false;
        musicContext = null;
      }
      return musicOn;
    },
    cycleMusicTrack() {
      if (disposed) return musicTrackIndex;
      musicTrackIndex = (musicTrackIndex + 1) % MUSIC_TRACKS.length;
      if (musicOn) startMusicTimer();
      return musicTrackIndex;
    },
    shakeTree() {
      if (disposed || resetting) return bellsRung;
      bellsRung += 1;
      shakeRemaining = 0.9;
      for (let index = GIFT_START; index < SENSOR_INDEX; index += 1) {
        const isGift = index < CANDY_START;
        const angle = index * 2.399963;
        playback.setVelocity(physicsBodies[index]!.id, {
          x: Math.cos(angle) * (isGift ? 0.45 : 0.9),
          y: isGift ? 0.8 : 2.2,
          z: Math.sin(angle) * (isGift ? 0.45 : 0.9),
        });
      }
      playChime();
      return bellsRung;
    },
    toggleBedCover() {
      if (disposed) return postcardRevealed;
      postcardRevealed = !postcardRevealed;
      return postcardRevealed;
    },
    toggleVinyl() {
      return toggleVinylState();
    },
    turnAirlockWheel() {
      return turnAirlockWheelState();
    },
    async reset() {
      if (disposed || resetting) return;
      resetting = true;
      try {
        resetMetadataPose(physicsNodes, physicsBodies);
        const nextPlayback = await createScenePhysicsPlayback(physicsRoot);
        if (!nextPlayback) throw new Error("Merry Christmas physics metadata did not assemble any bodies.");
        if (disposed) {
          nextPlayback.dispose();
          return;
        }
        playback.dispose();
        playback = nextPlayback;
        stepIndex = 0;
        elapsedSeconds = 0;
        burstCount = 0;
        zeroGravity = false;
        paused = false;
        shakeRemaining = 0;
        postcardRevealed = false;
        coverLift = 0;
        bed.flapPivot.rotation.x = 0;
        if (vinylPlaying) {
          stopVinylAudio();
          vinylPlaying = false;
        }
        vinylSpin = 0;
        vinylSpinVelocity = 0;
        vinyl.platter.rotation.y = 0;
        vinyl.tonearm.rotation.y = VINYL_IDLE_ARM;
        airlockOpen = false;
        airlockTurns = 0;
        airlockWheelTarget = 0;
        airlockWheelAngle = 0;
        airlockOpenProgress = 0;
        airlock.wheel.rotation.z = 0;
        airlock.hinge.rotation.y = 0;
        setAirlockLamp(false);
        treeGroup.rotation.z = 0;
        for (const bell of bellMeshes) bell.rotation.z = 0;
        lastHit = null;
        candiesHit.clear();
        triggerEnterCount = 0;
        triggerStayCount = 0;
        triggerExitCount = 0;
        for (let index = 0; index < DRAWER_COUNT; index += 1) {
          drawerTargets[index] = 0;
          drawerPositions[index] = 0;
          drawerVelocities[index] = 0;
          drawerGroups[index]!.position.z = 0;
        }
        syncVisuals(visuals, physicsNodes);
      } finally {
        resetting = false;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopMusic();
      stopVinylAudio();
      if (raf !== null) window.cancelAnimationFrame(raf);
      raf = null;
      scene.remove(root);
      const textures = new Set<Texture>();
      root.traverse((object) => {
        if (object instanceof Mesh || object instanceof Points) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of materials) {
            for (const value of Object.values(material)) {
              if (value instanceof Texture) textures.add(value);
            }
            material.dispose();
          }
        }
      });
      textures.forEach((texture) => texture.dispose());
      playback.dispose();
    },
  };
}
