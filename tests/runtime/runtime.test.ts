import { describe, expect, it } from "vitest";
import * as THREE from "../../packages/runtime/src/index";
import {
  AnimationController,
  applyLightingToScene,
  applyMaterialExtensions,
  applyShadows,
  chooseCamera,
  isWebGPUBackendActive,
  normalizeBackendPreference,
  qualitySettings,
  readEnvironment,
  readMaterialExtensions,
  readToneMapping,
  resolvePostSettings,
  RuntimeError,
  selectRenderer,
  shouldUseImageBasedLighting,
  type BackendFactories,
  type ExperienceRenderer,
  type LightingUpdate,
  type ResolvedQualitySettings,
} from "../../packages/runtime/src/index";

describe("qualitySettings", () => {
  it("defines high, medium and low tiers", () => {
    expect(qualitySettings("high")).toEqual({
      maxDpr: 2,
      antialias: true,
      shadows: true,
      shadowMapSize: 2048,
      shadowType: THREE.PCFSoftShadowMap,
      shadowRadius: 6,
    });
    expect(qualitySettings("medium")).toEqual({
      maxDpr: 1.5,
      antialias: true,
      shadows: true,
      shadowMapSize: 1024,
      shadowType: THREE.PCFShadowMap,
      shadowRadius: 1,
    });
    expect(qualitySettings("low")).toEqual({
      maxDpr: 1,
      antialias: false,
      shadows: false,
      shadowMapSize: 512,
      shadowType: THREE.BasicShadowMap,
      shadowRadius: 0,
    });
  });

  it("applies shadow map size and filter tiers to lights and meshes", () => {
    const root = new THREE.Group();
    const sun = new THREE.DirectionalLight();
    const spot = new THREE.SpotLight();
    const point = new THREE.PointLight();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    root.add(sun, spot, point, mesh);

    applyShadows(root, qualitySettings("high"));
    expect(sun.castShadow).toBe(true);
    expect(spot.castShadow).toBe(true);
    expect(point.castShadow).toBe(false);
    expect(sun.shadow.mapSize.toArray()).toEqual([2048, 2048]);
    expect(spot.shadow.mapSize.toArray()).toEqual([2048, 2048]);
    expect(sun.shadow.radius).toBe(6);
    expect(spot.shadow.radius).toBe(6);
    expect(point.shadow.radius).toBe(0);
    expect(mesh.castShadow).toBe(true);
    expect(mesh.receiveShadow).toBe(true);

    applyShadows(root, qualitySettings("medium"));
    expect(sun.shadow.mapSize.toArray()).toEqual([1024, 1024]);
    expect(spot.shadow.mapSize.toArray()).toEqual([1024, 1024]);
    expect(sun.shadow.radius).toBe(1);
    expect(sun.castShadow).toBe(true);

    applyShadows(root, qualitySettings("low"));
    expect(sun.castShadow).toBe(false);
    expect(spot.castShadow).toBe(false);
    expect(sun.shadow.radius).toBe(0);
    expect(spot.shadow.radius).toBe(0);
    expect(mesh.castShadow).toBe(false);
    expect(mesh.receiveShadow).toBe(false);

    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  });

  it("installs the PCSS shadow shader chunk", () => {
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    expect(chunk).toContain("Gloaming PCSS");
    expect(chunk).toContain("blockerCount");
    expect(chunk).toContain("filterRadius");
    expect(chunk).toContain("shadowRadius > 0.001");
  });

  it("rejects unknown quality tiers with GLR1005", () => {
    expect(() => qualitySettings("ultra" as never)).toThrowError(
      expect.objectContaining({ code: "GLR1005" }),
    );
  });
});

describe("readEnvironment", () => {
  it("falls back when extras are absent", () => {
    expect(readEnvironment(new THREE.Group())).toEqual({
      backgroundColor: [0.02, 0.022, 0.025],
      ambientColor: [1, 1, 1],
      ambientIntensity: 0.2,
    });
  });

  it("reads tone mapping, exposure and preset extras", () => {
    const group = new THREE.Group();
    group.userData.gloamingLegend = {
      environment: { toneMapping: "aces", exposure: 1.1, preset: "sunset" },
    };
    expect(readEnvironment(group)).toMatchObject({
      toneMapping: THREE.ACESFilmicToneMapping,
      exposure: 1.1,
      preset: "sunset",
    });
  });

  it("reads valid extras and ignores malformed values", () => {
    const group = new THREE.Group();
    group.userData.gloamingLegend = {
      environment: {
        backgroundColor: [0.1, 0.2, 0.3],
        ambientColor: "invalid",
        ambientIntensity: Number.NaN,
      },
    };
    expect(readEnvironment(group)).toEqual({
      backgroundColor: [0.1, 0.2, 0.3],
      ambientColor: [1, 1, 1],
      ambientIntensity: 0.2,
    });
  });
});

describe("schema v2 environment and materials", () => {
  it("reads hdri, environment intensity, rotation and post settings", () => {
    const group = new THREE.Group();
    group.userData.gloamingLegend = {
      environment: {
        toneMapping: "agx",
        hdri: "studio-hdri",
        environmentIntensity: 1.4,
        rotationY: 0.5,
        post: {
          bloom: { threshold: 0.9, strength: 0.5, radius: 0.6 },
          ao: { enabled: true, radius: 0.3, intensity: 1.2 },
          dof: { enabled: true, focusDistance: 0.05, aperture: 0.0002, focalLength: 60 },
          smaa: true,
          vignette: 0.25,
          grain: 0.1,
        },
      },
    };
    const environment = readEnvironment(group);
    expect(environment.toneMapping).toBe(THREE.AgXToneMapping);
    expect(environment.hdri).toBe("studio-hdri");
    expect(environment.environmentIntensity).toBe(1.4);
    expect(environment.rotationY).toBe(0.5);
    expect(environment.post).toEqual({
      bloom: { threshold: 0.9, strength: 0.5, radius: 0.6 },
      ao: { enabled: true, radius: 0.3, intensity: 1.2 },
      dof: { enabled: true, focusDistance: 0.05, aperture: 0.0002, focalLength: 60 },
      smaa: true,
      vignette: 0.25,
      grain: 0.1,
    });
  });

  it("falls back to post defaults and ignores malformed v2 extras", () => {
    const group = new THREE.Group();
    group.userData.gloamingLegend = {
      environment: {
        toneMapping: "agx",
        hdri: 42,
        environmentIntensity: "bright",
        rotationY: Number.NaN,
        post: { bloom: { threshold: 0.7 }, ao: "nope", smaa: false, vignette: 0.4 },
      },
    };
    const environment = readEnvironment(group);
    expect(environment.toneMapping).toBe(THREE.AgXToneMapping);
    expect(environment.hdri).toBeUndefined();
    expect(environment.environmentIntensity).toBeUndefined();
    expect(environment.rotationY).toBeUndefined();
    expect(environment.post).toEqual({
      bloom: { threshold: 0.7, strength: 0.35, radius: 0.4 },
      smaa: false,
      vignette: 0.4,
      grain: 0,
    });
  });

  it("maps tone mapping names including agx", () => {
    expect(readToneMapping("agx")).toBe(THREE.AgXToneMapping);
    expect(readToneMapping("aces")).toBe(THREE.ACESFilmicToneMapping);
    expect(readToneMapping("reinhard")).toBe(THREE.ReinhardToneMapping);
    expect(readToneMapping("linear")).toBe(THREE.LinearToneMapping);
    expect(readToneMapping("unknown")).toBe(THREE.LinearToneMapping);
  });

  it("decides when image based lighting is enabled", () => {
    expect(shouldUseImageBasedLighting({ preset: "custom" })).toBe(false);
    expect(shouldUseImageBasedLighting({ preset: "studio" })).toBe(true);
    expect(shouldUseImageBasedLighting({ preset: "custom", hdri: "studio-hdri" })).toBe(true);
    expect(shouldUseImageBasedLighting({ preset: "custom", toneMapping: "aces" })).toBe(true);
    expect(shouldUseImageBasedLighting({ preset: "custom", toneMapping: "agx" })).toBe(true);
    expect(shouldUseImageBasedLighting({ preset: "custom", post: { smaa: true, vignette: 0, grain: 0 } })).toBe(true);
  });

  it("reads material extensions and upgrades standard materials to physical clearcoat", async () => {
    const material = new THREE.MeshStandardMaterial({ name: "oak", roughness: 0.6, metalness: 0.1 });
    material.userData.gloamingLegend = {
      id: "oak",
      name: "Oak",
      emissiveStrength: 3,
      clearcoat: 0.7,
      clearcoatRoughness: 0.2,
      textures: {
        baseColor: { assetId: "oak-albedo", uvSet: 1 },
        normal: { assetId: "oak-normal" },
        emissive: { assetId: "", uvSet: 2 },
      },
    };
    expect(readMaterialExtensions(material)).toEqual({
      emissiveStrength: 3,
      clearcoat: 0.7,
      clearcoatRoughness: 0.2,
      textures: {
        baseColor: { assetId: "oak-albedo", uvSet: 1 },
        normal: { assetId: "oak-normal", uvSet: 0 },
      },
    });

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    const root = new THREE.Group();
    root.add(mesh);
    await applyMaterialExtensions(root);
    const upgraded = mesh.material as THREE.MeshPhysicalMaterial;
    expect(upgraded).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(upgraded.name).toBe("oak");
    expect(upgraded.roughness).toBe(0.6);
    expect(upgraded.clearcoat).toBe(0.7);
    expect(upgraded.clearcoatRoughness).toBe(0.2);
    expect(upgraded.emissiveIntensity).toBe(3);

    const plain = new THREE.MeshStandardMaterial({ name: "linen" });
    plain.userData.gloamingLegend = { emissiveStrength: 2 };
    const plainMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), plain);
    await applyMaterialExtensions(plainMesh);
    expect(plainMesh.material).toBe(plain);
    expect((plainMesh.material as THREE.MeshStandardMaterial).emissiveIntensity).toBe(2);
  });
});

describe("resolvePostSettings", () => {
  const fullPost = {
    bloom: { threshold: 0.8, strength: 0.35, radius: 0.4 },
    ao: { enabled: true, radius: 0.25, intensity: 1 },
    dof: { enabled: true, focusDistance: 0.02, aperture: 0.0001, focalLength: 50 },
    smaa: true,
    vignette: 0.2,
    grain: 0.1,
  };

  it("disables post when absent or on low quality", () => {
    expect(resolvePostSettings({ post: undefined }, "high")).toEqual({ enabled: false, smaa: false, vignette: 0, grain: 0 });
    expect(resolvePostSettings({ post: fullPost }, "low")).toEqual({ enabled: false, smaa: false, vignette: 0, grain: 0 });
  });

  it("keeps bloom, SMAA, vignette and grain on medium while dropping AO and DOF", () => {
    const medium = resolvePostSettings({ post: fullPost }, "medium");
    expect(medium).toEqual({ enabled: true, bloom: fullPost.bloom, smaa: true, vignette: 0.2, grain: 0.1 });
    expect(medium.ao).toBeUndefined();
    expect(medium.dof).toBeUndefined();
  });

  it("enables configured AO and DOF passes on high", () => {
    const high = resolvePostSettings({ post: fullPost }, "high");
    expect(high.enabled).toBe(true);
    expect(high.ao).toEqual(fullPost.ao);
    expect(high.dof).toEqual(fullPost.dof);
    const disabled = resolvePostSettings(
      { post: { ...fullPost, ao: { ...fullPost.ao, enabled: false }, dof: { ...fullPost.dof, enabled: false } } },
      "high",
    );
    expect(disabled.ao).toBeUndefined();
    expect(disabled.dof).toBeUndefined();
  });
});

describe("chooseCamera", () => {
  it("chooses camera-main before an arbitrary first camera", () => {
    const root = new THREE.Group();
    const first = new THREE.PerspectiveCamera();
    first.name = "other";
    const main = new THREE.PerspectiveCamera();
    main.userData.gloamingLegend = { id: "camera-main" };
    root.add(first, main);
    expect(chooseCamera(root)).toBe(main);
  });

  it("chooses an explicit glTF extras id", () => {
    const root = new THREE.Group();
    const plan = new THREE.OrthographicCamera();
    plan.userData.gloamingLegend = { id: "camera-plan" };
    root.add(plan);
    expect(chooseCamera(root, "camera-plan")).toBe(plan);
  });

  it("returns GLR1004 for missing requested camera and empty root", () => {
    expect(() => chooseCamera(new THREE.Group(), "camera-plan")).toThrowError(
      expect.objectContaining({ code: "GLR1004" }),
    );
    expect(() => chooseCamera(new THREE.Group())).toThrowError(RuntimeError);
  });
});
const backendSettings: ResolvedQualitySettings = {
  maxDpr: 1,
  antialias: false,
  shadows: false,
  shadowMapSize: 512,
  shadowType: THREE.BasicShadowMap,
  shadowRadius: 0,
};

function fakeRenderer(kind: string): ExperienceRenderer {
  return { kind } as unknown as ExperienceRenderer;
}

function fakeFactories(overrides: Partial<BackendFactories> = {}): BackendFactories {
  return {
    hasWebGPU: () => true,
    createWebGPU: async () => fakeRenderer("webgpu"),
    createWebGL2: () => fakeRenderer("webgl2"),
    ...overrides,
  };
}

describe("normalizeBackendPreference", () => {
  it("keeps known preferences and maps unknown values to auto", () => {
    expect(normalizeBackendPreference("auto")).toBe("auto");
    expect(normalizeBackendPreference("webgpu")).toBe("webgpu");
    expect(normalizeBackendPreference("webgl2")).toBe("webgl2");
    expect(normalizeBackendPreference("metal")).toBe("auto");
    expect(normalizeBackendPreference(undefined)).toBe("auto");
  });
});

describe("isWebGPUBackendActive", () => {
  it("accepts only renderers backed by WebGPUBackend", () => {
    expect(isWebGPUBackendActive({ backend: { isWebGPUBackend: true } })).toBe(true);
    expect(isWebGPUBackendActive({ backend: { isWebGPUBackend: false, isWebGLBackend: true } })).toBe(false);
    expect(isWebGPUBackendActive({ backend: {} })).toBe(false);
    expect(isWebGPUBackendActive({})).toBe(false);
    expect(isWebGPUBackendActive(null)).toBe(false);
    expect(isWebGPUBackendActive(undefined)).toBe(false);
  });
});

describe("selectRenderer", () => {
  it("uses WebGPU when auto and available", async () => {
    const result = await selectRenderer(fakeFactories(), backendSettings, "auto");
    expect(result.backend).toBe("webgpu");
    expect(result.fallbackReason).toBeUndefined();
    expect((result.renderer as unknown as { kind: string }).kind).toBe("webgpu");
  });

  it("falls back to WebGL2 when navigator.gpu is missing", async () => {
    const createWebGPU = async () => {
      throw new Error("should not be called");
    };
    const result = await selectRenderer(
      fakeFactories({ hasWebGPU: () => false, createWebGPU }),
      backendSettings,
      "auto",
    );
    expect(result.backend).toBe("webgl2");
    expect(result.fallbackReason).toBe("WebGPU is not available in this browser.");
    expect((result.renderer as unknown as { kind: string }).kind).toBe("webgl2");
  });

  it("falls back to WebGL2 when WebGPU initialization throws", async () => {
    const createWebGPU = async () => {
      throw new Error("adapter lost");
    };
    const result = await selectRenderer(fakeFactories({ createWebGPU }), backendSettings, "auto");
    expect(result.backend).toBe("webgl2");
    expect(result.fallbackReason).toBe("WebGPU initialization failed.");
  });

  it("treats unknown preferences as auto", async () => {
    const result = await selectRenderer(fakeFactories(), backendSettings, "vulkan");
    expect(result.backend).toBe("webgpu");
  });

  it("forced webgl2 never touches WebGPU", async () => {
    let webgpuCalls = 0;
    const result = await selectRenderer(
      fakeFactories({
        createWebGPU: async () => {
          webgpuCalls += 1;
          return fakeRenderer("webgpu");
        },
      }),
      backendSettings,
      "webgl2",
    );
    expect(result.backend).toBe("webgl2");
    expect(result.fallbackReason).toBeUndefined();
    expect(webgpuCalls).toBe(0);
  });

  it("forced webgpu throws GLR3001 when unavailable", async () => {
    await expect(
      selectRenderer(fakeFactories({ hasWebGPU: () => false }), backendSettings, "webgpu"),
    ).rejects.toMatchObject({ code: "GLR3001" });
  });

  it("forced webgpu throws GLR3002 when initialization fails", async () => {
    const createWebGPU = async () => {
      throw new Error("init failed");
    };
    await expect(
      selectRenderer(fakeFactories({ createWebGPU }), backendSettings, "webgpu"),
    ).rejects.toMatchObject({ code: "GLR3002" });
  });
});
describe("AnimationController", () => {
  it("plays, seeks and pauses a translation clip", () => {
    const root = new THREE.Group();
    const track = new THREE.VectorKeyframeTrack(".position", [0, 1], [0, 0, 0, 10, 0, 0]);
    const controller = new AnimationController(root, [new THREE.AnimationClip("move", 1, [track])]);

    expect(controller.playClip("move")).toBe(true);
    controller.update(0.5);
    expect(root.position.x).toBeCloseTo(5, 3);
    controller.seek(1);
    expect(root.position.x).toBeCloseTo(10, 3);
    controller.pause();
    controller.update(1);
    expect(root.position.x).toBeCloseTo(10, 3);
    controller.resume();
    controller.stop();
    expect(controller.currentClip).toBeNull();
  });

  it("returns false for an unknown clip", () => {
    const controller = new AnimationController(new THREE.Group(), []);
    expect(controller.playClip("missing")).toBe(false);
  });

  it("lists the names of every loaded clip", () => {
    const controller = new AnimationController(new THREE.Group(), [
      new THREE.AnimationClip("idle", 1, []),
      new THREE.AnimationClip("walk", 2, []),
    ]);
    expect(controller.clipNames).toEqual(["idle", "walk"]);
    expect(new AnimationController(new THREE.Group(), []).clipNames).toEqual([]);
  });

  it("reports clip durations and pause state for director controls", () => {
    const controller = new AnimationController(new THREE.Group(), [
      new THREE.AnimationClip("idle", 1, []),
      new THREE.AnimationClip("walk", 2, []),
    ]);
    expect(controller.listClips()).toEqual([{ id: "idle", duration: 1 }, { id: "walk", duration: 2 }]);
    expect(controller.duration).toBe(0);
    expect(controller.isPaused).toBe(false);
    expect(controller.playClip("walk")).toBe(true);
    expect(controller.duration).toBe(2);
    expect(controller.isPaused).toBe(false);
    controller.pause();
    expect(controller.isPaused).toBe(true);
    controller.resume();
    expect(controller.isPaused).toBe(false);
    controller.stop();
    expect(controller.duration).toBe(0);
    expect(controller.listClips()).toHaveLength(2);
  });
});

describe("applyLightingToScene", () => {
  it("replaces existing lights with ambient and preset lights", () => {
    const scene = new THREE.Scene();
    const previous = new THREE.PointLight();
    scene.add(previous);
    const update: LightingUpdate = {
      environment: {
        backgroundColor: [0.1, 0.2, 0.3],
        ambientColor: [1, 1, 1],
        ambientIntensity: 0.5,
        preset: "studio",
      },
      lights: [{ id: "key", kind: "directional", color: [1, 1, 1], intensity: 2, rotation: [0, 0, 0, 1] }],
    };

    applyLightingToScene(scene, update);

    expect(previous.parent).toBeNull();
    const lights = scene.children.filter((child) => child instanceof THREE.Light);
    expect(lights).toHaveLength(2);
    expect(scene.background).toBeInstanceOf(THREE.Color);
  });
});
