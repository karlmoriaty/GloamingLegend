import { describe, expect, it } from "vitest";
import * as THREE from "../../packages/runtime/src/index";
import {
  chooseCamera,
  qualitySettings,
  readEnvironment,
  RuntimeError,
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