import { describe, expect, it } from "vitest";
import * as THREE from "../../packages/runtime/src/index";
import {
  chooseCamera,
  normalizeBackendPreference,
  qualitySettings,
  readEnvironment,
  RuntimeError,
  selectRenderer,
  type BackendFactories,
  type ExperienceRenderer,
  type ResolvedQualitySettings,
} from "../../packages/runtime/src/index";

describe("qualitySettings", () => {
  it("defines high, medium and low tiers", () => {
    expect(qualitySettings("high")).toEqual({ maxDpr: 2, antialias: true, shadows: true });
    expect(qualitySettings("medium")).toEqual({ maxDpr: 1.5, antialias: true, shadows: false });
    expect(qualitySettings("low")).toEqual({ maxDpr: 1, antialias: false, shadows: false });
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
const backendSettings: ResolvedQualitySettings = { maxDpr: 1, antialias: false, shadows: false };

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
