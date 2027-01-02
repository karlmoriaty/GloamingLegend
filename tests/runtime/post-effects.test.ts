// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  buildColorLutCube,
  buildColorLutData,
  CINEMATIC_FX_PRESET_IDS,
  CINEMATIC_FX_PRESETS,
  COLOR_LUT_PRESET_IDS,
  COLOR_LUT_SIZE,
  computeCameraMotionVector,
  GRADE_PRESET_PARAMS,
  parseCubeLut,
  postSettingsForFxPreset,
  readEnvironment,
  readPostSettings,
  resolvePostSettings,
  serializeCubeLut,
} from "../../packages/runtime/src/index";

describe("clean-room cinematic post settings", () => {
  it("parses grade and volumetric fields with safe defaults and clamping", () => {
    const parsed = readPostSettings({
      bloom: { threshold: 0.8, strength: 0.3, radius: 0.4 },
      grade: { preset: "teal-orange", intensity: 1.4 },
      volumetric: { enabled: true, intensity: 0.7, decay: 0.9, threshold: 0.4, samples: 31.6, center: [0.3, 1.4] },
    });
    expect(parsed?.grade).toEqual({ preset: "teal-orange", intensity: 1.4 });
    expect(parsed?.volumetric).toEqual({ enabled: true, intensity: 0.7, decay: 0.9, threshold: 0.4, samples: 32, center: [0.3, 1] });

    const defaults = readPostSettings({ grade: { preset: "unknown" }, volumetric: {} });
    expect(defaults?.grade).toEqual({ preset: "warm", intensity: 1 });
    expect(defaults?.volumetric).toEqual({ enabled: true, intensity: 0.5, decay: 0.93, threshold: 0.6, samples: 24, center: [0.5, 0.55] });

    const clamped = readPostSettings({
      grade: { preset: "noir", intensity: 9 },
      volumetric: { intensity: 8, decay: 0.1, threshold: -3, samples: 1, center: [-1, "x"] },
    });
    expect(clamped?.grade).toEqual({ preset: "noir", intensity: 2 });
    expect(clamped?.volumetric).toEqual({ enabled: true, intensity: 3, decay: 0.5, threshold: 0, samples: 4, center: [0.5, 0.55] });
    expect(readPostSettings({ grade: { preset: "warm", intensity: 0 }, volumetric: { enabled: false } })?.grade).toBeUndefined();
    expect(readPostSettings({ volumetric: { enabled: false } })?.volumetric).toBeUndefined();
    expect(readPostSettings({ volumetric: { intensity: 0 } })?.volumetric).toBeUndefined();
    expect(readPostSettings("nope")).toBeUndefined();

    const fog = readPostSettings({
      fog: {
        density: 0.12,
        color: [0.6, 0.7, 5],
        heightFalloff: 0.3,
        baseHeight: -0.5,
        maxDistance: 18,
        steps: 20.4,
        sunDirection: [0, 2, 0],
        sunColor: [1.2, 0.8, 0.5],
      },
    });
    expect(fog?.fog).toEqual({
      enabled: true,
      density: 0.12,
      color: [0.6, 0.7, 4],
      heightFalloff: 0.3,
      baseHeight: -0.5,
      maxDistance: 18,
      steps: 20,
      sunDirection: [0, 1, 0],
      sunColor: [1.2, 0.8, 0.5],
    });
    const fogDefaults = readPostSettings({ fog: { sunDirection: [0, 0, 0] } });
    expect(fogDefaults?.fog).toMatchObject({
      enabled: true,
      density: 0.06,
      color: [0.62, 0.68, 0.8],
      heightFalloff: 0.2,
      baseHeight: 0,
      maxDistance: 14,
      steps: 16,
      sunColor: [1, 0.75, 0.5],
    });
    expect(Math.hypot(...(fogDefaults?.fog?.sunDirection ?? [0, 0, 0]))).toBeCloseTo(1, 5);
    expect(readPostSettings({ fog: { density: 0 } })?.fog).toBeUndefined();
    expect(readPostSettings({ fog: { enabled: false, density: 0.2 } })?.fog).toBeUndefined();
    expect(readPostSettings({ fog: { density: 5, heightFalloff: 9, baseHeight: -500, maxDistance: 0, steps: 100 } })?.fog).toMatchObject({
      density: 1,
      heightFalloff: 2,
      baseHeight: -100,
      maxDistance: 1,
      steps: 48,
    });

    const sky = readPostSettings({
      sky: {
        intensity: 1.3,
        coverage: 0.4,
        density: 0.7,
        speed: 0.5,
        steps: 18.6,
        sunDirection: [0, 2, 0],
        zenithColor: [0.1, 0.2, 3],
        horizonColor: [2, 0.5, -1],
        sunColor: [3, 1, 0.5],
        cloudColor: [1, 2, 0],
      },
    });
    expect(sky?.sky).toEqual({
      enabled: true,
      intensity: 1.3,
      coverage: 0.4,
      density: 0.7,
      speed: 0.5,
      steps: 19,
      sunDirection: [0, 1, 0],
      zenithColor: [0.1, 0.2, 2],
      horizonColor: [2, 0.5, 0],
      sunColor: [2, 1, 0.5],
      cloudColor: [1, 2, 0],
    });
    const skyDefaults = readPostSettings({ sky: {} })?.sky;
    expect(skyDefaults).toMatchObject({
      enabled: true,
      intensity: 1,
      coverage: 0.48,
      density: 0.55,
      speed: 0.15,
      steps: 10,
      zenithColor: [0.14, 0.3, 0.65],
      horizonColor: [0.86, 0.6, 0.42],
      sunColor: [1, 0.78, 0.5],
      cloudColor: [1, 0.97, 0.92],
    });
    expect(Math.hypot(...(skyDefaults?.sunDirection ?? [0, 0, 0]))).toBeCloseTo(1, 5);
    expect(readPostSettings({ sky: { intensity: 0 } })?.sky).toBeUndefined();
    expect(readPostSettings({ sky: { enabled: false, intensity: 1 } })?.sky).toBeUndefined();
    expect(readPostSettings({ sky: { intensity: 9, coverage: 5, density: -1, speed: 9, steps: 100 } })?.sky).toMatchObject({
      intensity: 2,
      coverage: 1,
      density: 0,
      speed: 2,
      steps: 24,
    });

    const anamorphic = readPostSettings({
      anamorphic: { enabled: true, strength: 1.2, threshold: 0.9, tint: [0.2, 0.4, 2], stretch: 0.5 },
    });
    expect(anamorphic?.anamorphic).toEqual({
      enabled: true,
      strength: 1.2,
      threshold: 0.9,
      tint: [0.2, 0.4, 1],
      stretch: 0.5,
    });
    expect(readPostSettings({ anamorphic: {} })?.anamorphic).toEqual({
      enabled: true,
      strength: 0.7,
      threshold: 1,
      tint: [0.35, 0.55, 1],
      stretch: 0.35,
    });
    expect(readPostSettings({ anamorphic: { strength: 9, threshold: 99, tint: "x", stretch: 5 } })?.anamorphic).toEqual({
      enabled: true,
      strength: 2.5,
      threshold: 6,
      tint: [0.35, 0.55, 1],
      stretch: 0.8,
    });
    expect(readPostSettings({ anamorphic: { strength: 5, threshold: -4, stretch: 0 } })?.anamorphic).toMatchObject({
      strength: 2.5,
      threshold: 0.4,
      stretch: 0.05,
    });
    expect(readPostSettings({ anamorphic: { enabled: false, strength: 1 } })?.anamorphic).toBeUndefined();
    expect(readPostSettings({ anamorphic: { strength: 0 } })?.anamorphic).toBeUndefined();

    expect(readPostSettings({ lens: { enabled: true, distortion: 0.4, chromatic: 0.02, center: [0.2, 1.4] } })?.lens).toEqual({
      enabled: true,
      distortion: 0.4,
      chromatic: 0.02,
      center: [0.2, 1],
    });
    expect(readPostSettings({ lens: {} })?.lens).toEqual({
      enabled: true,
      distortion: 0.25,
      chromatic: 0.006,
      center: [0.5, 0.5],
    });
    expect(readPostSettings({ lens: { distortion: 9, chromatic: 9 } })?.lens).toMatchObject({ distortion: 0.8, chromatic: 0.05 });
    expect(readPostSettings({ lens: { distortion: -9, chromatic: -1 } })?.lens).toMatchObject({ distortion: -0.8, chromatic: 0 });
    expect(readPostSettings({ lens: { distortion: 0, chromatic: 0 } })?.lens).toBeUndefined();
    expect(readPostSettings({ lens: { enabled: false, distortion: 0.5 } })?.lens).toBeUndefined();

    expect(readPostSettings({ halation: { enabled: true, strength: 1.1, threshold: 0.8, radius: 0.05, tint: [1.2, 0.3, -1] } })?.halation).toEqual({
      enabled: true,
      strength: 1.1,
      threshold: 0.8,
      radius: 0.05,
      tint: [1, 0.3, 0],
    });
    expect(readPostSettings({ halation: {} })?.halation).toEqual({
      enabled: true,
      strength: 0.6,
      threshold: 1,
      radius: 0.03,
      tint: [1, 0.36, 0.16],
    });
    expect(readPostSettings({ halation: { strength: 9, threshold: 99, radius: 1 } })?.halation).toMatchObject({ strength: 2.5, threshold: 6, radius: 0.1 });
    expect(readPostSettings({ halation: { strength: 5, threshold: -2, radius: 0 } })?.halation).toMatchObject({ strength: 2.5, threshold: 0.4, radius: 0.005 });
    expect(readPostSettings({ halation: { enabled: false, strength: 1 } })?.halation).toBeUndefined();
    expect(readPostSettings({ halation: { strength: 0 } })?.halation).toBeUndefined();

    expect(readPostSettings({ matte: { enabled: true, aspect: 1.85, feather: 0.02, opacity: 0.8 } })?.matte).toEqual({
      enabled: true,
      aspect: 1.85,
      feather: 0.02,
      opacity: 0.8,
    });
    expect(readPostSettings({ matte: {} })?.matte).toEqual({ enabled: true, aspect: 2.39, feather: 0.004, opacity: 1 });
    expect(readPostSettings({ matte: { aspect: 9, feather: 9, opacity: 2 } })?.matte).toEqual({
      enabled: true,
      aspect: 3,
      feather: 0.1,
      opacity: 1,
    });
    expect(readPostSettings({ matte: { aspect: 0.2, feather: -1, opacity: 0.5 } })?.matte).toEqual({
      enabled: true,
      aspect: 1,
      feather: 0,
      opacity: 0.5,
    });
    expect(readPostSettings({ matte: { enabled: false, aspect: 2.39 } })?.matte).toBeUndefined();
    expect(readPostSettings({ matte: { opacity: 0 } })?.matte).toBeUndefined();

    expect(readPostSettings({ motionBlur: { enabled: true, strength: 1.4, samples: 15.6, maxBlur: 0.04 } })?.motionBlur).toEqual({
      enabled: true,
      strength: 1.4,
      samples: 16,
      maxBlur: 0.04,
    });
    expect(readPostSettings({ motionBlur: {} })?.motionBlur).toEqual({ enabled: true, strength: 1, samples: 10, maxBlur: 0.03 });
    expect(readPostSettings({ motionBlur: { depthParallax: 0.5 } })?.motionBlur).toEqual({
      enabled: true,
      strength: 1,
      samples: 10,
      maxBlur: 0.03,
      depthParallax: 0.5,
    });
    expect(readPostSettings({ motionBlur: { depthParallax: 9 } })?.motionBlur).toMatchObject({ depthParallax: 1 });
    expect(readPostSettings({ motionBlur: { depthParallax: -2 } })?.motionBlur).toEqual({
      enabled: true,
      strength: 1,
      samples: 10,
      maxBlur: 0.03,
    });
    expect(readPostSettings({ motionBlur: { depthParallax: "x" } })?.motionBlur).toEqual({
      enabled: true,
      strength: 1,
      samples: 10,
      maxBlur: 0.03,
    });
    expect(readPostSettings({ motionBlur: { strength: 9, samples: 99, maxBlur: 1 } })?.motionBlur).toMatchObject({ strength: 2, samples: 24, maxBlur: 0.08 });
    expect(readPostSettings({ motionBlur: { strength: 5, samples: 1, maxBlur: 0 } })?.motionBlur).toMatchObject({ strength: 2, samples: 2, maxBlur: 0.002 });
    expect(readPostSettings({ motionBlur: { enabled: false, strength: 1 } })?.motionBlur).toBeUndefined();
    expect(readPostSettings({ motionBlur: { strength: 0 } })?.motionBlur).toBeUndefined();

    expect(readPostSettings({ lut: { preset: "moonlight", intensity: 1.3 } })?.lut).toEqual({ preset: "moonlight", intensity: 1.3 });
    expect(readPostSettings({ lut: {} })?.lut).toEqual({ preset: "bleach-bypass", intensity: 1 });
    expect(readPostSettings({ lut: { preset: "unknown", intensity: 9 } })?.lut).toEqual({ preset: "bleach-bypass", intensity: 2 });
    expect(readPostSettings({ lut: { preset: "golden-hour", intensity: -1 } })?.lut).toBeUndefined();
    expect(readPostSettings({ lut: { preset: "golden-hour", intensity: 0 } })?.lut).toBeUndefined();
    const swapValues = [0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1];
    expect(
      readPostSettings({ lut: { custom: { size: 2, title: "Channel Swap", values: swapValues }, intensity: 1.2 } })?.lut,
    ).toEqual({ custom: { size: 2, title: "Channel Swap", values: swapValues }, intensity: 1.2 });
    expect(
      readPostSettings({
        lut: { custom: { size: 2, title: "Clamp", values: swapValues.map((value, index) => (index === 2 ? 5 : index === 0 ? -1 : value)) } },
      })?.lut?.custom?.values.slice(0, 3),
    ).toEqual([0, 0, 1]);
    expect(readPostSettings({ lut: { preset: "golden-hour", custom: { size: 2, values: [1, 2, 3] }, intensity: 1 } })?.lut).toEqual({
      preset: "golden-hour",
      intensity: 1,
    });
    expect(readPostSettings({ lut: { custom: { size: 1, values: [] }, intensity: 1 } })?.lut).toEqual({
      preset: "bleach-bypass",
      intensity: 1,
    });
  });

  it("resolves grade and volumetric passes per quality tier without mutating source settings", () => {
    const post = {
      smaa: true,
      vignette: 0.2,
      grain: 0.03,
      bloom: { threshold: 0.8, strength: 0.3, radius: 0.4 },
      ao: { enabled: true, radius: 0.25, intensity: 1 },
      dof: { enabled: true, focusDistance: 0.02, aperture: 0.0001, focalLength: 50 },
      grade: { preset: "warm" as const, intensity: 0.8 },
      volumetric: { enabled: true, intensity: 0.5, decay: 0.94, threshold: 0.6, samples: 24, center: [0.5, 0.55] as [number, number] },
      fog: {
        enabled: true,
        density: 0.05,
        color: [0.6, 0.7, 0.8] as [number, number, number],
        heightFalloff: 0.1,
        baseHeight: 0,
        maxDistance: 10,
        steps: 12,
        sunDirection: [0, 1, 0] as [number, number, number],
        sunColor: [1, 0.8, 0.6] as [number, number, number],
      },
      anamorphic: {
        enabled: true,
        strength: 0.8,
        threshold: 1,
        tint: [0.35, 0.55, 1] as [number, number, number],
        stretch: 0.4,
      },
      lens: {
        enabled: true,
        distortion: 0.35,
        chromatic: 0.01,
        center: [0.45, 0.55] as [number, number],
      },
      halation: {
        enabled: true,
        strength: 0.7,
        threshold: 1.1,
        radius: 0.04,
        tint: [1, 0.4, 0.2] as [number, number, number],
      },
      matte: { enabled: true, aspect: 2.39, feather: 0.004, opacity: 0.9 },
      lut: { preset: "cross-process" as const, intensity: 0.8 },
      motionBlur: { enabled: true, strength: 0.9, samples: 8, maxBlur: 0.025, depthParallax: 0.6 },
      sky: {
        enabled: true,
        intensity: 0.85,
        coverage: 0.4,
        density: 0.6,
        speed: 0.2,
        steps: 10,
        sunDirection: [0, 1, 0] as [number, number, number],
        zenithColor: [0.1, 0.2, 0.3] as [number, number, number],
        horizonColor: [0.4, 0.5, 0.6] as [number, number, number],
        sunColor: [1, 0.8, 0.5] as [number, number, number],
        cloudColor: [1, 1, 1] as [number, number, number],
      },
    };
    const high = resolvePostSettings({ post }, "high");
    expect(high.enabled).toBe(true);
    expect(high.ao?.enabled).toBe(true);
    expect(high.dof?.enabled).toBe(true);
    expect(high.grade).toEqual({ preset: "warm", intensity: 0.8 });
    expect(high.volumetric?.intensity).toBe(0.5);
    expect(high.fog?.density).toBe(0.05);
    expect(high.fog?.steps).toBe(12);
    expect(high.anamorphic?.strength).toBe(0.8);
    expect(high.anamorphic?.stretch).toBe(0.4);
    expect(high.lens).toEqual({ enabled: true, distortion: 0.35, chromatic: 0.01, center: [0.45, 0.55] });
    expect(high.halation?.strength).toBe(0.7);
    expect(high.halation?.radius).toBe(0.04);
    expect(high.matte).toEqual({ enabled: true, aspect: 2.39, feather: 0.004, opacity: 0.9 });
    expect(high.lut).toEqual({ preset: "cross-process", intensity: 0.8 });
    expect(high.motionBlur).toEqual({ enabled: true, strength: 0.9, samples: 8, maxBlur: 0.025, depthParallax: 0.6 });
    expect(high.sky?.intensity).toBe(0.85);
    expect(high.sky?.steps).toBe(10);

    const medium = resolvePostSettings({ post }, "medium");
    expect(medium.enabled).toBe(true);
    expect(medium.bloom?.strength).toBe(0.3);
    expect(medium.ao).toBeUndefined();
    expect(medium.dof).toBeUndefined();
    expect(medium.grade?.preset).toBe("warm");
    expect(medium.volumetric?.samples).toBe(24);
    medium.volumetric!.center[0] = 0.9;
    expect(post.volumetric.center[0]).toBe(0.5);
    expect(medium.fog?.steps).toBe(12);
    medium.fog!.color[0] = 0.1;
    expect(post.fog.color[0]).toBe(0.6);
    expect(medium.fog!.sunDirection).toEqual([0, 1, 0]);
    expect(medium.anamorphic?.strength).toBe(0.8);
    medium.anamorphic!.tint[2] = 0.05;
    expect(post.anamorphic.tint[2]).toBe(1);
    expect(medium.lens?.distortion).toBe(0.35);
    medium.lens!.center[0] = 0.9;
    expect(post.lens.center[0]).toBe(0.45);
    expect(medium.halation?.threshold).toBe(1.1);
    medium.halation!.tint[0] = 0.1;
    expect(post.halation.tint[0]).toBe(1);
    expect(medium.matte?.opacity).toBe(0.9);
    medium.matte!.aspect = 1.85;
    expect(post.matte.aspect).toBe(2.39);
    expect(medium.lut?.preset).toBe("cross-process");
    medium.lut!.intensity = 2;
    expect(post.lut.intensity).toBe(0.8);
    expect(medium.motionBlur?.samples).toBe(8);
    expect(medium.motionBlur?.depthParallax).toBe(0.6);
    medium.motionBlur!.samples = 2;
    medium.motionBlur!.depthParallax = 0;
    expect(post.motionBlur.samples).toBe(8);
    expect(post.motionBlur.depthParallax).toBe(0.6);
    expect(medium.sky?.coverage).toBe(0.4);
    medium.sky!.zenithColor[0] = 0.9;
    medium.sky!.sunDirection[0] = 0.9;
    expect(post.sky.zenithColor[0]).toBe(0.1);
    expect(post.sky.sunDirection[0]).toBe(0);

    const swapValues = [0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1];
    const customPost = { ...post, lut: { custom: { size: 2, title: "Swap", values: swapValues }, intensity: 1 } };
    const customResolved = resolvePostSettings({ post: customPost }, "medium");
    expect(customResolved.lut?.custom).toEqual({ size: 2, title: "Swap", values: swapValues });
    expect(customResolved.lut?.preset).toBeUndefined();
    customResolved.lut!.custom!.values[5] = 0;
    expect(customPost.lut.custom.values[5]).toBe(1);

    const low = resolvePostSettings({ post }, "low");
    expect(low).toEqual({ enabled: false, smaa: false, vignette: 0, grain: 0 });
    expect(resolvePostSettings({ post: { smaa: true, vignette: 0, grain: 0 } }, "high")).toEqual({
      enabled: true,
      smaa: true,
      vignette: 0,
      grain: 0,
    });
  });

  it("exposes grade presets and viewer FX presets as fresh validated copies", () => {
    expect(Object.keys(GRADE_PRESET_PARAMS).sort()).toEqual(["cool", "neutral", "noir", "teal-orange", "vivid", "warm"]);
    expect(GRADE_PRESET_PARAMS.neutral).toEqual({
      contrast: 1,
      saturation: 1,
      temperature: 0,
      shadowTint: [0, 0, 0],
      highlightTint: [0, 0, 0],
    });
    expect(GRADE_PRESET_PARAMS.noir.saturation).toBeLessThan(0.2);
    expect(GRADE_PRESET_PARAMS.noir.contrast).toBeGreaterThan(1.15);
    expect(GRADE_PRESET_PARAMS.warm.temperature).toBeGreaterThan(0);
    expect(GRADE_PRESET_PARAMS.cool.temperature).toBeLessThan(0);
    expect(GRADE_PRESET_PARAMS["teal-orange"].highlightTint[0]).toBeGreaterThan(0);
    expect(GRADE_PRESET_PARAMS["teal-orange"].shadowTint[2]).toBeGreaterThan(0);

    expect(CINEMATIC_FX_PRESET_IDS).toEqual(["filmic", "warm", "cool", "teal-orange", "noir", "volumetric", "atmosphere", "anamorphic", "fisheye", "halation", "widescreen", "bleach-bypass", "motion-blur", "sky"]);
    expect(Object.keys(CINEMATIC_FX_PRESETS).sort()).toEqual([...CINEMATIC_FX_PRESET_IDS].sort());
    for (const id of CINEMATIC_FX_PRESET_IDS) {
      const normalized = postSettingsForFxPreset(id);
      expect(normalized, id).not.toBeNull();
      expect(normalized?.smaa, id).toBe(true);
      expect(normalized?.bloom?.strength, id).toBeGreaterThan(0);
      expect(normalized?.grade?.intensity, id).toBeGreaterThan(0);
    }
    const volumetric = postSettingsForFxPreset("volumetric");
    expect(volumetric?.volumetric?.enabled).toBe(true);
    expect(volumetric?.volumetric?.samples).toBe(24);
    expect(volumetric?.volumetric?.intensity).toBeGreaterThan(0.4);
    const first = postSettingsForFxPreset("filmic")!;
    first.bloom!.strength = 99;
    first.grade!.preset = "noir";
    expect(postSettingsForFxPreset("filmic")?.bloom?.strength).toBeCloseTo(0.36, 6);
    expect(postSettingsForFxPreset("filmic")?.grade?.preset).toBe("warm");
    const atmosphere = postSettingsForFxPreset("atmosphere");
    expect(atmosphere?.fog).toMatchObject({ enabled: true, density: 0.09, steps: 16, maxDistance: 14 });
    expect(atmosphere?.fog?.color).toEqual([0.62, 0.68, 0.8]);
    expect(atmosphere?.grade?.preset).toBe("warm");
    atmosphere!.fog!.density = 1;
    atmosphere!.fog!.color[0] = 0;
    expect(postSettingsForFxPreset("atmosphere")?.fog?.density).toBeCloseTo(0.09, 6);
    expect(postSettingsForFxPreset("atmosphere")?.fog?.color[0]).toBeCloseTo(0.62, 6);
    const anamorphic = postSettingsForFxPreset("anamorphic");
    expect(anamorphic?.anamorphic).toMatchObject({ enabled: true, strength: 0.9, threshold: 0.95, stretch: 0.4 });
    expect(anamorphic?.anamorphic?.tint).toEqual([0.35, 0.55, 1]);
    expect(anamorphic?.grade).toEqual({ preset: "cool", intensity: 0.55 });
    expect(anamorphic?.fog).toBeUndefined();
    anamorphic!.anamorphic!.strength = 2;
    anamorphic!.anamorphic!.tint[0] = 0;
    expect(postSettingsForFxPreset("anamorphic")?.anamorphic?.strength).toBeCloseTo(0.9, 6);
    expect(postSettingsForFxPreset("anamorphic")?.anamorphic?.tint[0]).toBeCloseTo(0.35, 6);
    const fisheye = postSettingsForFxPreset("fisheye");
    expect(fisheye?.lens).toEqual({ enabled: true, distortion: 0.55, chromatic: 0.012, center: [0.5, 0.5] });
    expect(fisheye?.grade).toEqual({ preset: "warm", intensity: 0.7 });
    expect(fisheye?.fog).toBeUndefined();
    expect(fisheye?.anamorphic).toBeUndefined();
    fisheye!.lens!.distortion = -0.8;
    fisheye!.lens!.center[0] = 0;
    expect(postSettingsForFxPreset("fisheye")?.lens?.distortion).toBeCloseTo(0.55, 6);
    expect(postSettingsForFxPreset("fisheye")?.lens?.center[0]).toBeCloseTo(0.5, 6);
    const halation = postSettingsForFxPreset("halation");
    expect(halation?.halation).toEqual({ enabled: true, strength: 0.85, threshold: 0.9, radius: 0.035, tint: [1, 0.36, 0.16] });
    expect(halation?.grade).toEqual({ preset: "teal-orange", intensity: 0.6 });
    expect(halation?.grain).toBeCloseTo(0.05, 6);
    expect(halation?.anamorphic).toBeUndefined();
    expect(halation?.lens).toBeUndefined();
    halation!.halation!.radius = 0.1;
    halation!.halation!.tint[1] = 0;
    expect(postSettingsForFxPreset("halation")?.halation?.radius).toBeCloseTo(0.035, 6);
    expect(postSettingsForFxPreset("halation")?.halation?.tint[1]).toBeCloseTo(0.36, 6);
    const widescreen = postSettingsForFxPreset("widescreen");
    expect(widescreen?.matte).toEqual({ enabled: true, aspect: 2.39, feather: 0.004, opacity: 1 });
    expect(widescreen?.grade).toEqual({ preset: "warm", intensity: 0.75 });
    expect(widescreen?.halation).toBeUndefined();
    expect(widescreen?.lens).toBeUndefined();
    widescreen!.matte!.aspect = 1;
    widescreen!.matte!.opacity = 0.2;
    expect(postSettingsForFxPreset("widescreen")?.matte?.aspect).toBeCloseTo(2.39, 6);
    expect(postSettingsForFxPreset("widescreen")?.matte?.opacity).toBeCloseTo(1, 6);
    const bleach = postSettingsForFxPreset("bleach-bypass");
    expect(bleach?.lut).toEqual({ preset: "bleach-bypass", intensity: 1 });
    expect(bleach?.grade).toEqual({ preset: "warm", intensity: 0.35 });
    expect(bleach?.grain).toBeCloseTo(0.045, 6);
    expect(bleach?.matte).toBeUndefined();
    bleach!.lut!.intensity = 2;
    expect(postSettingsForFxPreset("bleach-bypass")?.lut?.intensity).toBeCloseTo(1, 6);
    const motionPreset = postSettingsForFxPreset("motion-blur");
    expect(motionPreset?.motionBlur).toEqual({ enabled: true, strength: 1.25, samples: 12, maxBlur: 0.035, depthParallax: 0.65 });
    expect(motionPreset?.grade).toEqual({ preset: "warm", intensity: 0.7 });
    expect(motionPreset?.lut).toBeUndefined();
    motionPreset!.motionBlur!.samples = 2;
    expect(postSettingsForFxPreset("motion-blur")?.motionBlur?.samples).toBe(12);
    const skyPreset = postSettingsForFxPreset("sky");
    expect(skyPreset?.sky).toMatchObject({
      enabled: true,
      intensity: 1.05,
      coverage: 0.52,
      density: 0.6,
      speed: 0.14,
      steps: 12,
      zenithColor: [0.14, 0.3, 0.65],
      horizonColor: [0.86, 0.6, 0.42],
      sunColor: [1, 0.78, 0.5],
      cloudColor: [1, 0.97, 0.92],
    });
    expect(skyPreset?.grade).toEqual({ preset: "warm", intensity: 0.6 });
    skyPreset!.sky!.coverage = 0;
    skyPreset!.sky!.zenithColor[0] = 0;
    expect(postSettingsForFxPreset("sky")?.sky?.coverage).toBe(0.52);
    expect(postSettingsForFxPreset("sky")?.sky?.zenithColor[0]).toBe(0.14);
    expect(postSettingsForFxPreset("off")).toBeNull();
    expect(postSettingsForFxPreset("does-not-exist")).toBeNull();
  });

  it("reads grade and volumetric settings from GLB environment extras", () => {
    const group = new THREE.Group();
    group.userData = {
      gloamingLegend: {
        environment: {
          backgroundColor: [0.02, 0.02, 0.03],
          ambientColor: [1, 1, 1],
          ambientIntensity: 0.3,
          post: {
            smaa: true,
            vignette: 0.3,
            grain: 0.04,
            grade: { preset: "cool", intensity: 0.6 },
            volumetric: { enabled: true, intensity: 0.45, samples: 16, center: [0.4, 0.5] },
            fog: { enabled: true, density: 0.08, color: [0.5, 0.6, 0.7], steps: 12 },
            anamorphic: { enabled: true, strength: 0.65, threshold: 1.05, tint: [0.3, 0.5, 0.95], stretch: 0.3 },
            lens: { enabled: true, distortion: -0.2, chromatic: 0.008, center: [0.48, 0.52] },
            halation: { enabled: true, strength: 0.55, threshold: 0.95, radius: 0.025, tint: [1, 0.4, 0.2] },
            matte: { enabled: true, aspect: 2.2, feather: 0.01, opacity: 0.95 },
            lut: { preset: "moonlight", intensity: 0.7 },
            motionBlur: { enabled: true, strength: 0.8, samples: 6, maxBlur: 0.02, depthParallax: 0.4 },
            sky: {
              enabled: true,
              intensity: 0.9,
              coverage: 0.5,
              density: 0.55,
              speed: 0.15,
              steps: 10,
              sunDirection: [0, 1, 0],
              zenithColor: [0.14, 0.3, 0.65],
              horizonColor: [0.86, 0.6, 0.42],
              sunColor: [1, 0.78, 0.5],
              cloudColor: [1, 0.97, 0.92],
            },
          },
        },
      },
    };
    const environment = readEnvironment(group);
    expect(environment.post?.grade).toEqual({ preset: "cool", intensity: 0.6 });
    expect(environment.post?.volumetric).toMatchObject({ enabled: true, intensity: 0.45, samples: 16, center: [0.4, 0.5] });
    expect(environment.post?.fog).toMatchObject({ enabled: true, density: 0.08, color: [0.5, 0.6, 0.7], steps: 12 });
    expect(environment.post?.anamorphic).toMatchObject({
      enabled: true,
      strength: 0.65,
      threshold: 1.05,
      tint: [0.3, 0.5, 0.95],
      stretch: 0.3,
    });
    expect(environment.post?.lens).toEqual({ enabled: true, distortion: -0.2, chromatic: 0.008, center: [0.48, 0.52] });
    expect(environment.post?.halation).toEqual({ enabled: true, strength: 0.55, threshold: 0.95, radius: 0.025, tint: [1, 0.4, 0.2] });
    expect(environment.post?.matte).toEqual({ enabled: true, aspect: 2.2, feather: 0.01, opacity: 0.95 });
    expect(environment.post?.lut).toEqual({ preset: "moonlight", intensity: 0.7 });
    expect(environment.post?.motionBlur).toEqual({ enabled: true, strength: 0.8, samples: 6, maxBlur: 0.02, depthParallax: 0.4 });
    expect(environment.post?.sky).toMatchObject({ enabled: true, intensity: 0.9, coverage: 0.5, steps: 10 });
  });

  it("bakes deterministic 17^3 clean-room color LUT atlases", () => {
    expect(COLOR_LUT_PRESET_IDS).toEqual(["bleach-bypass", "golden-hour", "moonlight", "cross-process"]);
    expect(COLOR_LUT_SIZE).toBe(17);
    const size = COLOR_LUT_SIZE;
    const voxel = (data: Uint8Array, r: number, g: number, b: number) => {
      const index = ((b * size + g) * size + r) * 4;
      return [data[index]!, data[index + 1]!, data[index + 2]!, data[index + 3]!] as const;
    };
    const luts = COLOR_LUT_PRESET_IDS.map((preset) => buildColorLutData(preset));
    for (const lut of luts) {
      expect(lut.size).toBe(size);
      expect(lut.data).toBeInstanceOf(Uint8Array);
      expect(lut.data.length).toBe(size * size * size * 4);
      for (let i = 3; i < lut.data.length; i += 4) expect(lut.data[i]).toBe(255);
    }
    expect(new Set(luts.map((lut) => lut.data.join(","))).size).toBe(4);
    expect(buildColorLutData("bleach-bypass").data).toEqual(buildColorLutData("bleach-bypass").data);
    expect(buildColorLutData("golden-hour").data).toEqual(buildColorLutData("golden-hour").data);

    const [bleach, golden, moon, cross] = luts as [
      { data: Uint8Array },
      { data: Uint8Array },
      { data: Uint8Array },
      { data: Uint8Array },
    ];
    const mid = size >> 1;
    const goldenGray = voxel(golden.data, mid, mid, mid);
    expect(goldenGray[0]).toBeGreaterThan(goldenGray[2] + 20);
    const moonGray = voxel(moon.data, mid, mid, mid);
    expect(moonGray[2]).toBeGreaterThan(moonGray[0] + 20);
    expect(voxel(moon.data, size - 1, size - 1, size - 1)[2]).toBe(255);

    const bleachRed = voxel(bleach.data, size - 1, 0, 0);
    expect(bleachRed[0]).toBeLessThan(230);
    expect(bleachRed[1]).toBeGreaterThan(0);
    const bleachMid = voxel(bleach.data, mid, mid, mid);
    expect(bleachMid[2]).toBeGreaterThan(bleachMid[0]);

    const crossBlack = voxel(cross.data, 0, 0, 0);
    expect(crossBlack[2]).toBeGreaterThan(crossBlack[0] + 15);
    const crossWhite = voxel(cross.data, size - 1, size - 1, size - 1);
    expect(crossWhite[0]).toBeGreaterThan(crossWhite[2] + 10);
  });

  it("parses, serializes and bakes .cube 3D LUT documents", () => {
    const swapValues = [0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1];
    const swapRows = ["0 0 0", "0 0 1", "0 1 0", "0 1 1", "1 0 0", "1 0 1", "1 1 0", "1 1 1"].join("\n");
    expect(parseCubeLut(`\uFEFF# Channel swap\r\nTITLE "Channel Swap"\r\nLUT_3D_SIZE 2\r\nDOMAIN_MIN 0 0 0\r\nDOMAIN_MAX 1 1 1\r\n\r\n${swapRows}\r\n`)).toEqual({
      size: 2,
      title: "Channel Swap",
      values: swapValues,
    });
    expect(parseCubeLut(`title Golden\nlut_3d_size 2\n${swapRows}\n`)).toEqual({ size: 2, title: "Golden", values: swapValues });

    const cube = buildColorLutCube("golden-hour");
    expect(cube).toContain("LUT_3D_SIZE 17");
    expect(cube).toContain("DOMAIN_MAX 1 1 1");
    const parsed = parseCubeLut(cube);
    const golden = buildColorLutData("golden-hour");
    expect(parsed.size).toBe(17);
    expect(parsed.title).toContain("golden-hour");
    expect(parsed.values.length).toBe(17 * 17 * 17 * 3);
    for (let index = 0; index < parsed.values.length; index += 1) {
      const expected = golden.data[Math.floor(index / 3) * 4 + (index % 3)]! / 255;
      expect(Math.abs(parsed.values[index]! - expected)).toBeLessThan(2e-6);
    }
    expect(parseCubeLut(buildColorLutCube("cross-process")).size).toBe(17);

    const serialized = serializeCubeLut({ size: 2, title: "Channel Swap", values: swapValues });
    expect(serialized).toContain('TITLE "Channel Swap"');
    const reparsed = parseCubeLut(serialized);
    expect(reparsed.title).toBe("Channel Swap");
    expect(reparsed.values).toEqual(swapValues);

    const badDocuments = [
      "",
      "TITLE nope",
      `LUT_3D_SIZE 2\n${"0 0 0\n".repeat(7)}`,
      "LUT_1D_SIZE 16\n0 0 0",
      `LUT_3D_SIZE 2\n${"0 0 0\n".repeat(9)}`,
      `LUT_3D_SIZE 2\nDOMAIN_MIN 0.1 0 0\n${"0 0 0\n".repeat(8)}`,
      `LUT_3D_SIZE 2\nDOMAIN_MAX 1 1 2\n${"0 0 0\n".repeat(8)}`,
      "LUT_3D_SIZE 1\n0 0 0",
      "LUT_3D_SIZE 66\n",
      `LUT_3D_SIZE 2\n0 0 x\n${"0 0 0\n".repeat(7)}`,
      `FOO bar\nLUT_3D_SIZE 2\n${"0 0 0\n".repeat(8)}`,
      `0 0 0\nLUT_3D_SIZE 2\n${"0 0 0\n".repeat(8)}`,
      `LUT_3D_SIZE 2\nLUT_3D_SIZE 2\n${"0 0 0\n".repeat(8)}`,
      `LUT_3D_SIZE 2\nLUT_3D_INPUT_RANGE 0 1\n${"0 0 0\n".repeat(8)}`,
      `LUT_3D_SIZE 2\n${"0 0 0 0\n".repeat(8)}`,
    ];
    for (const document of badDocuments) {
      expect(() => parseCubeLut(document), document.slice(0, 32)).toThrow();
    }
    expect(() => serializeCubeLut({ size: 2, values: [0, 0, 0] })).toThrow();
    expect(() => serializeCubeLut({ size: 1, values: [] })).toThrow();
    expect(() => serializeCubeLut({ size: 2, values: [...swapValues.slice(0, 23), Number.NaN] })).toThrow();
  });

  it("computes bounded camera motion blur vectors from camera transforms", () => {
    const sample = (
      position: [number, number, number] = [0, 0, 0],
      quaternion: [number, number, number, number] = [0, 0, 0, 1],
      fov = 50,
      aspect = 16 / 9,
    ) => ({ position, quaternion, fov, aspect });
    const axisQuat = (x: number, y: number, z: number, angle: number): [number, number, number, number] => {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(x, y, z), angle);
      return [q.x, q.y, q.z, q.w];
    };

    expect(computeCameraMotionVector(sample(), sample(), 0.035)).toEqual({ velocity: [0, 0], zoom: 0, rotation: 0 });

    const yaw = computeCameraMotionVector(sample(), sample([0, 0, 0], axisQuat(0, 1, 0, 0.01)), 0.08);
    expect(Math.abs(yaw.velocity[0])).toBeGreaterThan(0.02);
    expect(Math.abs(yaw.velocity[1])).toBeLessThan(1e-6);
    expect(Math.abs(yaw.zoom)).toBeLessThan(1e-6);

    const pitch = computeCameraMotionVector(sample(), sample([0, 0, 0], axisQuat(1, 0, 0, 0.01)), 0.08);
    expect(Math.abs(pitch.velocity[1])).toBeGreaterThan(0.02);
    expect(Math.abs(pitch.velocity[0])).toBeLessThan(1e-6);

    const roll = computeCameraMotionVector(sample(), sample([0, 0, 0], axisQuat(0, 0, 1, 0.01)), 0.08);
    expect(Math.abs(roll.rotation)).toBeGreaterThan(0.02);

    const dolly = computeCameraMotionVector(sample(), sample([0, 0, -0.1]), 0.08);
    expect(dolly.zoom).toBeCloseTo(0.06, 6);
    expect(Math.abs(dolly.velocity[0])).toBeLessThan(1e-6);
    expect(Math.abs(dolly.velocity[1])).toBeLessThan(1e-6);

    const strafe = computeCameraMotionVector(sample(), sample([0.2, 0, 0]), 0.08);
    expect(Math.abs(strafe.velocity[0])).toBeGreaterThan(0.02);
    expect(Math.abs(strafe.velocity[1])).toBeLessThan(1e-6);
    expect(Math.abs(strafe.zoom)).toBeLessThan(1e-6);

    const narrow = computeCameraMotionVector(sample([0, 0, 0], [0, 0, 0, 1], 25), sample([0, 0, 0], axisQuat(0, 1, 0, 0.004), 25), 0.08);
    const wide = computeCameraMotionVector(sample([0, 0, 0], [0, 0, 0, 1], 50), sample([0, 0, 0], axisQuat(0, 1, 0, 0.004), 50), 0.08);
    expect(Math.abs(narrow.velocity[0])).toBeGreaterThan(Math.abs(wide.velocity[0]) * 1.5);
    const square = computeCameraMotionVector(sample([0, 0, 0], [0, 0, 0, 1], 50, 1), sample([0.2, 0, 0], [0, 0, 0, 1], 50, 1), 0.08);
    const wideAspect = computeCameraMotionVector(sample([0, 0, 0], [0, 0, 0, 1], 50, 2), sample([0.2, 0, 0], [0, 0, 0, 1], 50, 2), 0.08);
    expect(Math.abs(square.velocity[0])).toBeGreaterThan(Math.abs(wideAspect.velocity[0]) * 1.5);

    const clamped = computeCameraMotionVector(sample(), sample([10, 5, -10]), 0.03);
    expect(Math.max(Math.abs(clamped.velocity[0]), Math.abs(clamped.velocity[1]), Math.abs(clamped.zoom), Math.abs(clamped.rotation))).toBeLessThanOrEqual(0.03 + 1e-9);
    expect(Math.abs(clamped.zoom)).toBeCloseTo(0.03, 6);
    const floorClamped = computeCameraMotionVector(sample(), sample([10, 0, 0]), 0.0001);
    expect(Math.abs(floorClamped.velocity[0])).toBeLessThanOrEqual(0.002 + 1e-9);
    expect(Math.abs(floorClamped.velocity[0])).toBeCloseTo(0.002, 6);
  });
});
