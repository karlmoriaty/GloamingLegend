// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";
import { nextTick } from "vue";
import App from "../src/App.vue";
import { createDemoTransport } from "../src/bridge/demoHost";
import { createWorkbenchStore, type WorkbenchStore } from "../src/state/workbench";

const wrappers: VueWrapper[] = [];

async function settle(rounds = 8): Promise<void> {
  for (let index = 0; index < rounds; index++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function mountWorkbench(): Promise<{ store: WorkbenchStore; wrapper: VueWrapper }> {
  const store = createWorkbenchStore(createDemoTransport());
  const wrapper = mount(App, { props: { store }, attachTo: document.body });
  wrappers.push(wrapper);
  await flushPromises();
  await settle();
  return { store, wrapper };
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
});

describe("App shell", () => {
  it("renders the complete workbench layout and connects on mount", async () => {
    const { store, wrapper } = await mountWorkbench();
    expect(wrapper.find('[data-testid="menubar"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="main-toolbar"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="world-outliner"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="place-actors"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="viewport-host"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="details-panel"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="bottom-panel"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="status-bar"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="viewport-demo"]').exists()).toBe(true);

    const menubar = wrapper.find('[data-testid="menubar"]').text();
    for (const label of ["文件", "编辑", "视图", "场景", "资产", "Blender", "构建", "窗口", "帮助"]) {
      expect(menubar).toContain(label);
    }
    expect(wrapper.find('[data-testid="outliner-node-table"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="outliner-node-camera-main"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="outliner-count"]').text()).toBe("8/8");
    expect(wrapper.find('[data-testid="status-backend"]').text()).toContain("DEMO");
    expect(wrapper.find('[data-testid="status-host"]').text()).toContain("演示宿主");
    expect(store.state.ui.connected).toBe(true);
  });

  it("selects a node in the outliner, shows details and renames it with undo", async () => {
    const { wrapper } = await mountWorkbench();
    expect(wrapper.find('[data-testid="details-world"]').exists()).toBe(true);

    await wrapper.find('[data-testid="outliner-node-table"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="details-selection"]').exists()).toBe(true);
    const nameInput = wrapper.find('[data-testid="details-name"]');
    expect((nameInput.element as HTMLInputElement).value).toBe("table");
    expect(wrapper.find('[data-testid="details-readonly"]').exists()).toBe(false);

    await nameInput.setValue("coffee-table");
    await nameInput.trigger("change");
    await settle();
    expect(wrapper.find('[data-testid="outliner-node-table"]').text()).toContain("coffee-table");
    expect(wrapper.find('[data-testid="status-dirty"]').text()).toContain("未保存");
    expect(wrapper.find('[data-testid="tool-undo"]').attributes("disabled")).toBeUndefined();

    await wrapper.find('[data-testid="tool-undo"]').trigger("click");
    await settle();
    const reverted = wrapper.find('[data-testid="outliner-node-table"]').text();
    expect(reverted).toContain("table");
    expect(reverted).not.toContain("coffee-table");
  });

  it("marks code-generated nodes read-only in details", async () => {
    const { wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="outliner-node-room"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="details-readonly"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="details-name"]').attributes("disabled")).toBeDefined();
    expect(wrapper.find('[data-testid="transform-translation-0"]').attributes("disabled")).toBeDefined();
  });

  it("places an actor from the Place Actors panel and edits light properties", async () => {
    const { store, wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="place-point-light"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="outliner-node-lamp-1"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="details-light"]').exists()).toBe(true);
    expect((wrapper.find('[data-testid="light-intensity"]').element as HTMLInputElement).value).toBe("20");

    const intensity = wrapper.find('[data-testid="light-intensity"]');
    await intensity.setValue(33);
    await intensity.trigger("change");
    await settle();
    expect(store.state.snapshot?.selection?.light?.intensity).toBe(33);

    const kind = wrapper.find('[data-testid="light-kind"]');
    await kind.setValue("directional");
    await kind.trigger("change");
    await settle();
    expect(store.state.snapshot?.selection?.light?.kind).toBe("directional");
  });

  it("shows World Settings when nothing is selected and applies edits and presets", async () => {
    const { store, wrapper } = await mountWorkbench();
    const exposure = wrapper.find('[data-testid="world-exposure"]');
    await exposure.setValue(1.3);
    await exposure.trigger("change");
    await settle();
    expect(store.state.snapshot?.world.exposure).toBe(1.3);

    await wrapper.find('[data-testid="world-preset-sunset"]').trigger("click");
    await settle();
    expect(store.state.snapshot?.world.preset).toBe("sunset");
    expect(store.state.snapshot?.world.toneMapping).toBe("aces");
    expect(wrapper.find('[data-testid="world-preset"]').text()).toBe("sunset");
  });

  it("edits schema v2 material and world settings fields", async () => {
    const { store, wrapper } = await mountWorkbench();
    const tone = wrapper.find('[data-testid="world-tone"]');
    await tone.setValue("agx");
    await tone.trigger("change");
    const envIntensity = wrapper.find('[data-testid="world-environment-intensity"]');
    await envIntensity.setValue("1.4");
    await envIntensity.trigger("change");
    const rotation = wrapper.find('[data-testid="world-rotation-y"]');
    await rotation.setValue("0.5");
    await rotation.trigger("change");
    const hdri = wrapper.find('[data-testid="world-hdri"]');
    await hdri.setValue("studio-hdri");
    await hdri.trigger("change");
    await settle();
    expect(store.state.snapshot?.world).toMatchObject({
      toneMapping: "agx",
      environmentIntensity: 1.4,
      rotationY: 0.5,
      hdri: "studio-hdri",
    });

    await wrapper.find('[data-testid="outliner-node-table"]').trigger("click");
    await settle();
    const clearcoat = wrapper.find('[data-testid="material-clearcoat"]');
    await clearcoat.setValue("0.6");
    await clearcoat.trigger("change");
    await settle();
    const clearcoatRoughness = wrapper.find('[data-testid="material-clearcoatRoughness"]');
    await clearcoatRoughness.setValue("0.25");
    await clearcoatRoughness.trigger("change");
    await settle();
    const emissiveStrength = wrapper.find('[data-testid="material-emissiveStrength"]');
    await emissiveStrength.setValue("3");
    await emissiveStrength.trigger("change");
    await settle();
    expect(store.state.snapshot?.selection?.material).toMatchObject({
      clearcoat: 0.6,
      clearcoatRoughness: 0.25,
      emissiveStrength: 3,
    });
    expect(wrapper.find('[data-testid="material-textures"]').text()).toContain("无");
  });

  it("edits post-processing parameters from World Settings", async () => {
    const { store, wrapper } = await mountWorkbench();
    expect(wrapper.find('[data-testid="world-post"]').exists()).toBe(true);
    expect(store.state.snapshot?.world.post?.bloom?.strength).toBe(0.35);

    const bloom = wrapper.find('[data-testid="world-bloom-strength"]');
    await bloom.setValue("0.6");
    await bloom.trigger("change");
    await settle();
    expect(store.state.snapshot?.world.post?.bloom?.strength).toBe(0.6);

    await wrapper.find('[data-testid="world-ao-enabled"]').setValue(false);
    await settle();
    expect(store.state.snapshot?.world.post?.ao).toBeNull();

    await wrapper.find('[data-testid="world-smaa"]').setValue(false);
    await settle();
    expect(store.state.snapshot?.world.post?.smaa).toBe(false);

    await wrapper.find('[data-testid="world-post-toggle"]').trigger("click");
    await settle();
    expect(store.state.snapshot?.world.post).toBeNull();
    expect(wrapper.find('[data-testid="world-bloom-strength"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="world-post"]').text()).toContain("启用后处理");

    await wrapper.find('[data-testid="world-post-toggle"]').trigger("click");
    await settle();
    expect(store.state.snapshot?.world.post?.bloom?.strength).toBe(0.35);
    expect(store.state.snapshot?.world.post?.ao?.enabled).toBe(true);
    expect(store.state.snapshot?.world.post?.smaa).toBe(true);
  });

  it("edits physics settings and mesh physics body from Details", async () => {
    const { store, wrapper } = await mountWorkbench();
    expect(wrapper.find('[data-testid="world-physics"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="world-physics-fixed-delta"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="world-physics-solver-enabled"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="world-physics-collision-matrix-enabled"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="world-physics-joint-add-distance"]').exists()).toBe(false);

    await wrapper.find('[data-testid="world-physics-enabled"]').setValue(true);
    await settle();
    expect(store.state.snapshot?.physics.enabled).toBe(true);
    expect(wrapper.find('[data-testid="world-physics-fixed-delta"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="world-physics-solver-enabled"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="world-physics-collision-matrix-enabled"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="world-physics-collision-mask-0"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="world-physics-solver-velocity-steps"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="world-physics-joint-add-distance"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="world-physics-joints-empty"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="world-physics-joint-0"]').exists()).toBe(false);

    const gravityY = wrapper.find('[data-testid="world-physics-gravity-1"]');
    await gravityY.setValue("-12");
    await gravityY.trigger("change");
    await settle();
    expect(store.state.snapshot?.physics.gravity).toEqual([0, -12, 0]);

    const delta = wrapper.find('[data-testid="world-physics-fixed-delta"]');
    await delta.setValue("0.02");
    await delta.trigger("change");
    await settle();
    expect(store.state.snapshot?.physics.fixedDeltaSeconds).toBe(0.02);

    await wrapper.find('[data-testid="world-physics-solver-enabled"]').setValue(true);
    await settle();
    expect(store.state.snapshot?.physics.hasSolver).toBe(true);
    expect(store.state.snapshot?.physics.solver).toEqual({
      velocitySteps: 10,
      positionSteps: 2,
      baumgarte: 0.2,
      speculativeContactDistance: 0.02,
      penetrationSlop: 0.02,
      minVelocityForRestitution: 1,
      timeBeforeSleep: 0.5,
      pointVelocitySleepThreshold: 0.03,
    });
    const velocitySteps = wrapper.find('[data-testid="world-physics-solver-velocity-steps"]');
    await velocitySteps.setValue("16");
    await velocitySteps.trigger("change");
    await settle();
    const baumgarte = wrapper.find('[data-testid="world-physics-solver-baumgarte"]');
    await baumgarte.setValue("0.25");
    await baumgarte.trigger("change");
    await settle();
    expect(store.state.snapshot?.physics.solver).toMatchObject({ velocitySteps: 16, baumgarte: 0.25, timeBeforeSleep: 0.5 });

    await wrapper.find('[data-testid="world-physics-solver-enabled"]').setValue(false);
    await settle();
    expect(store.state.snapshot?.physics.hasSolver).toBe(false);
    expect(store.state.snapshot?.physics.solver).toBeNull();
    await wrapper.find('[data-testid="tool-undo"]').trigger("click");
    await settle();
    expect(store.state.snapshot?.physics.solver).toMatchObject({ velocitySteps: 16, baumgarte: 0.25 });

    await wrapper.find('[data-testid="world-physics-collision-matrix-enabled"]').setValue(true);
    await settle();
    expect(store.state.snapshot?.physics.hasCollisionMatrix).toBe(true);
    expect(store.state.snapshot?.physics.collisionMatrix).toEqual(Array.from({ length: 32 }, () => 0xffffffff));
    const mask0 = wrapper.find('[data-testid="world-physics-collision-mask-0"]');
    await mask0.setValue("3");
    await mask0.trigger("change");
    await settle();
    let collisionMatrix = store.state.snapshot?.physics.collisionMatrix;
    expect(collisionMatrix).toHaveLength(32);
    expect(collisionMatrix?.[0]).toBe(3);
    expect(collisionMatrix?.[1]).toBe(0xffffffff);
    expect(collisionMatrix?.slice(2).every((mask) => mask === 0xfffffffe)).toBe(true);

    await wrapper.find('[data-testid="world-physics-collision-matrix-enabled"]').setValue(false);
    await settle();
    expect(store.state.snapshot?.physics.hasCollisionMatrix).toBe(false);
    expect(store.state.snapshot?.physics.collisionMatrix).toBeNull();
    await wrapper.find('[data-testid="tool-undo"]').trigger("click");
    await settle();
    collisionMatrix = store.state.snapshot?.physics.collisionMatrix;
    expect(collisionMatrix?.[0]).toBe(3);
    expect(collisionMatrix?.[2]).toBe(0xfffffffe);

    await wrapper.find('[data-testid="world-physics-joint-add-distance"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="world-physics-joints-empty"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="world-physics-joint-0"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="world-physics-joints-dirty"]').exists()).toBe(true);
    await wrapper.find('[data-testid="world-physics-joint-0-id"]').setValue("rope");
    await wrapper.find('[data-testid="world-physics-joint-0-bodyA"]').setValue("floor");
    await wrapper.find('[data-testid="world-physics-joint-0-bodyB"]').setValue("table");
    await wrapper.find('[data-testid="world-physics-joint-0-pointA-1"]').setValue("1");
    await wrapper.find('[data-testid="world-physics-joint-0-spring"]').setValue(true);
    await wrapper.find('[data-testid="world-physics-joint-0-spring-frequency"]').setValue("abc");
    await wrapper.find('[data-testid="world-physics-joints-apply"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="world-physics-joints-error"]').text()).toContain("非法数字");
    expect(store.state.snapshot?.physics.joints).toEqual([]);

    await wrapper.find('[data-testid="world-physics-joint-0-spring-frequency"]').setValue("4");
    await wrapper.find('[data-testid="world-physics-joint-0-spring-damping"]').setValue("0.5");
    await wrapper.find('[data-testid="world-physics-joints-apply"]').trigger("click");
    await settle();
    expect(store.state.snapshot?.physics.jointCount).toBe(1);
    expect(store.state.snapshot?.physics.joints).toEqual([
      {
        id: "rope",
        kind: "distance",
        bodyA: "floor",
        bodyB: "table",
        pointA: [0, 1, 0],
        pointB: [0, 0, 0],
        axis: null,
        min: 0,
        max: 2,
        springFrequency: 4,
        springDamping: 0.5,
        axisX: null,
        axisY: null,
        axisX2: null,
        axisY2: null,
        linearLimits: null,
        angularLimits: null,
      },
    ]);
    expect(wrapper.find('[data-testid="world-physics-joints-error"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="world-physics-joints-dirty"]').exists()).toBe(false);

    const undoBefore = store.state.snapshot?.history.undoCount;
    await wrapper.find('[data-testid="world-physics-joint-0-min"]').setValue("3");
    await wrapper.find('[data-testid="world-physics-joint-0-max"]').setValue("2");
    await wrapper.find('[data-testid="world-physics-joints-apply"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="world-physics-joints-error"]').text()).toContain("约束校验失败");
    expect(store.state.snapshot?.physics.joints).toHaveLength(1);
    expect(store.state.snapshot?.physics.joints[0].bodyA).toBe("floor");
    expect(store.state.snapshot?.history.undoCount).toBe(undoBefore);

    await wrapper.find('[data-testid="world-physics-joints-reset"]').trigger("click");
    await settle();
    expect((wrapper.find('[data-testid="world-physics-joint-0-min"]').element as HTMLInputElement).value).toBe("0");
    expect(wrapper.find('[data-testid="world-physics-joints-dirty"]').exists()).toBe(false);

    await wrapper.find('[data-testid="world-physics-joint-0-delete"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="world-physics-joints-empty"]').exists()).toBe(true);
    await wrapper.find('[data-testid="world-physics-joints-apply"]').trigger("click");
    await settle();
    expect(store.state.snapshot?.physics.jointCount).toBe(0);
    expect(store.state.snapshot?.physics.joints).toEqual([]);
    await wrapper.find('[data-testid="tool-undo"]').trigger("click");
    await settle();
    expect(store.state.snapshot?.physics.joints).toHaveLength(1);
    expect(store.state.snapshot?.physics.joints[0].id).toBe("rope");

    await wrapper.find('[data-testid="outliner-node-table"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="details-physics-body"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="physics-body-motion"]').exists()).toBe(false);

    await wrapper.find('[data-testid="outliner-node-room"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="details-physics-body"]').exists()).toBe(false);

    await wrapper.find('[data-testid="outliner-node-table"]').trigger("click");
    await settle();
    await wrapper.find('[data-testid="physics-body-enabled"]').setValue(true);
    await settle();
    expect(store.state.snapshot?.selection?.physicsBody).toEqual({
      motion: "static",
      friction: 0.5,
      restitution: 0,
      linearDamping: 0.05,
      angularDamping: 0.05,
      collisionLayer: 0,
      trigger: false,
    });

    const motion = wrapper.find('[data-testid="physics-body-motion"]');
    await motion.setValue("dynamic");
    await motion.trigger("change");
    await settle();
    const friction = wrapper.find('[data-testid="physics-body-friction"]');
    await friction.setValue("0.7");
    await friction.trigger("change");
    await settle();
    const layer = wrapper.find('[data-testid="physics-body-collision-layer"]');
    await layer.setValue("5");
    await layer.trigger("change");
    await settle();
    await wrapper.find('[data-testid="physics-body-trigger"]').setValue(true);
    await settle();
    expect(store.state.snapshot?.selection?.physicsBody).toMatchObject({
      motion: "dynamic",
      friction: 0.7,
      collisionLayer: 5,
      trigger: true,
    });

    store.toggleLock("table");
    await nextTick();
    expect(wrapper.find('[data-testid="physics-body-friction"]').attributes("disabled")).toBeDefined();
    store.toggleLock("table");
    await nextTick();

    await wrapper.find('[data-testid="physics-body-enabled"]').setValue(false);
    await settle();
    expect(store.state.snapshot?.selection?.physicsBody).toBeNull();
    expect(wrapper.find('[data-testid="physics-body-motion"]').exists()).toBe(false);

    await wrapper.find('[data-testid="tool-undo"]').trigger("click");
    await settle();
    expect(store.state.snapshot?.selection?.physicsBody).toMatchObject({ friction: 0.7, collisionLayer: 5 });

    const shape = wrapper.find('[data-testid="physics-body-shape"]');
    await shape.setValue("convex");
    await nextTick();
    const points = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1];
    await wrapper.find('[data-testid="physics-body-shape-points"]').setValue(points.join(", "));
    await wrapper.find('[data-testid="physics-body-shape-apply"]').trigger("click");
    await settle();
    expect(store.state.snapshot?.selection?.physicsBody).toMatchObject({ shape: "convex", params: [], points });

    await shape.setValue("box");
    await nextTick();
    await wrapper.find('[data-testid="physics-body-shape-params"]').setValue("not-a-number");
    await wrapper.find('[data-testid="physics-body-shape-apply"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="physics-body-shape-error"]').exists()).toBe(true);
    expect(store.state.snapshot?.selection?.physicsBody?.shape).toBe("convex");

    await shape.setValue("");
    await nextTick();
    await wrapper.find('[data-testid="physics-body-shape-apply"]').trigger("click");
    await settle();
    expect(store.state.snapshot?.selection?.physicsBody?.shape).toBeUndefined();
  });

  it("edits sixdof joints with graphical axis and limit fields", async () => {
    const { store, wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="world-physics-enabled"]').setValue(true);
    await settle();
    await wrapper.find('[data-testid="world-physics-joint-add-sixdof"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="world-physics-joint-0-axis-0"]').exists()).toBe(false);
    await wrapper.find('[data-testid="world-physics-joint-0-id"]').setValue("arm");
    await wrapper.find('[data-testid="world-physics-joint-0-bodyA"]').setValue("floor");
    await wrapper.find('[data-testid="world-physics-joint-0-bodyB"]').setValue("table");
    await wrapper.find('[data-testid="world-physics-joint-0-pointB-0"]').setValue("0.2");
    await wrapper.find('[data-testid="world-physics-joint-0-spring"]').setValue(true);
    await wrapper.find('[data-testid="world-physics-joint-0-spring-frequency"]').setValue("2");
    await wrapper.find('[data-testid="world-physics-joint-0-spring-damping"]').setValue("0.1");
    await wrapper.find('[data-testid="world-physics-joint-0-linear-limits-0-mode"]').setValue("limited");
    await wrapper.find('[data-testid="world-physics-joint-0-linear-limits-0-min"]').setValue("-1");
    await wrapper.find('[data-testid="world-physics-joint-0-linear-limits-0-max"]').setValue("1");
    await wrapper.find('[data-testid="world-physics-joint-0-angular-limits-1-mode"]').setValue("limited");
    await wrapper.find('[data-testid="world-physics-joint-0-angular-limits-1-min"]').setValue("-0.5");
    await wrapper.find('[data-testid="world-physics-joint-0-angular-limits-1-max"]').setValue("0.5");
    await wrapper.find('[data-testid="world-physics-joints-apply"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="world-physics-joints-error"]').exists()).toBe(false);
    expect(store.state.snapshot?.physics.joints).toEqual([
      {
        id: "arm",
        kind: "sixdof",
        bodyA: "floor",
        bodyB: "table",
        pointA: [0, 0, 0],
        pointB: [0.2, 0, 0],
        axis: null,
        min: null,
        max: null,
        springFrequency: 2,
        springDamping: 0.1,
        axisX: [1, 0, 0],
        axisY: [0, 1, 0],
        axisX2: [1, 0, 0],
        axisY2: [0, 1, 0],
        linearLimits: [
          { mode: "limited", min: -1, max: 1 },
          { mode: "free", min: null, max: null },
          { mode: "free", min: null, max: null },
        ],
        angularLimits: [
          { mode: "free", min: null, max: null },
          { mode: "limited", min: -0.5, max: 0.5 },
          { mode: "free", min: null, max: null },
        ],
      },
    ]);
  });

  it("supports play, pause, stop and physics preview in the main toolbar", async () => {
    const { wrapper } = await mountWorkbench();
    expect(wrapper.find('[data-testid="tool-pause"]').attributes("disabled")).toBeDefined();
    expect(wrapper.find('[data-testid="viewport-physics-preview"]').exists()).toBe(false);
    await wrapper.find('[data-testid="tool-play"]').trigger("click");
    expect(wrapper.find('[data-testid="viewport-play-state"]').text()).toBe("运行中");
    expect(wrapper.find('[data-testid="tool-pause"]').attributes("disabled")).toBeUndefined();

    await wrapper.find('[data-testid="tool-physics-preview"]').trigger("click");
    expect(wrapper.find('[data-testid="viewport-physics-preview"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="tool-physics-preview"]').text()).toBe("物理预览中");
    await wrapper.find('[data-testid="tool-physics-preview"]').trigger("click");
    expect(wrapper.find('[data-testid="viewport-physics-preview"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="viewport-play-state"]').text()).toBe("运行中");

    await wrapper.find('[data-testid="tool-pause"]').trigger("click");
    expect(wrapper.find('[data-testid="viewport-play-state"]').text()).toBe("已暂停");

    await wrapper.find('[data-testid="tool-stop"]').trigger("click");
    expect(wrapper.find('[data-testid="viewport-play-state"]').exists()).toBe(false);

    await wrapper.find('[data-testid="tool-physics-preview"]').trigger("click");
    expect(wrapper.find('[data-testid="viewport-play-state"]').text()).toBe("运行中");
    expect(wrapper.find('[data-testid="viewport-physics-preview"]').exists()).toBe(true);
    await wrapper.find('[data-testid="tool-stop"]').trigger("click");
    expect(wrapper.find('[data-testid="viewport-play-state"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="viewport-physics-preview"]').exists()).toBe(false);
  });

  it("switches bottom tabs and shows materials, logs, timeline, blender and problems", async () => {
    const { store, wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="tab-content"]').trigger("click");
    expect(wrapper.find('[data-testid="content-drawer"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="content-drawer"]').text()).toContain("walnut");

    await wrapper.find('[data-testid="tab-output"]').trigger("click");
    expect(wrapper.find('[data-testid="output-log"]').text()).toContain("工作台已连接");

    await wrapper.find('[data-testid="tab-timeline"]').trigger("click");
    const timeline = wrapper.find('[data-testid="timeline-view"]');
    expect(timeline.text()).toContain("Lamp pulse");
    expect(timeline.text()).toContain("lamp-pulse");
    expect(timeline.text()).toContain("lamp · translation");
    expect(wrapper.findAll('.timeline-key')).toHaveLength(3);
    expect(wrapper.find('[data-testid="timeline-empty"]').exists()).toBe(false);

    await wrapper.find('[data-testid="tab-blender"]').trigger("click");
    expect(wrapper.find('[data-testid="blender-view"]').text()).toContain("Blender 基线 4.5 LTS");

    await wrapper.find('[data-testid="tab-problems"]').trigger("click");
    expect(wrapper.find('[data-testid="problems-view"]').text()).toContain("没有发现问题");
    expect(store.state.ui.bottomTab).toBe("problems");
  });

  it("edits keyframes and trims clip ranges from the timeline panel", async () => {
    const { store, wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="tab-timeline"]').trigger("click");
    await wrapper.find('[data-testid="timeline-key-lamp-pulse-0-1"]').trigger("click");
    expect(wrapper.find('[data-testid="keyframe-editor"]').exists()).toBe(true);
    await wrapper.find('[data-testid="keyframe-time"]').setValue("3");
    await wrapper.find('[data-testid="keyframe-apply"]').trigger("click");
    await settle();
    expect(store.state.snapshot?.animations[0].tracks[0].keyframes.map((keyframe) => keyframe.time)).toEqual([0, 3, 4]);
    expect(wrapper.find('[data-testid="keyframe-editor"]').exists()).toBe(false);
    expect(store.state.ui.logs.some((entry) => entry.text.includes("移动关键帧 lamp-pulse[0:1]"))).toBe(true);

    await wrapper.find('[data-testid="clip-range-lamp-pulse"]').trigger("click");
    expect(wrapper.find('[data-testid="clip-range-editor"]').exists()).toBe(true);
    await wrapper.find('[data-testid="clip-range-start"]').setValue("1");
    await wrapper.find('[data-testid="clip-range-end"]').setValue("4");
    await wrapper.find('[data-testid="clip-range-apply"]').trigger("click");
    await settle();
    const clip = store.state.snapshot?.animations[0];
    expect(clip?.duration).toBe(3);
    expect(clip?.tracks).toHaveLength(1);
    expect(clip?.tracks[0].keyframes.map((keyframe) => keyframe.time)).toEqual([2, 3]);
    expect(wrapper.find('[data-testid="clip-range-editor"]').exists()).toBe(false);
    expect(store.state.ui.logs.some((entry) => entry.text.includes("裁剪动画 lamp-pulse"))).toBe(true);
  });

  it("creates and restores snapshots and shows command audit from the bottom panel", async () => {
    const { store, wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="outliner-node-table"]').trigger("click");
    await settle();
    const nameInput = wrapper.find('[data-testid="details-name"]');
    await nameInput.setValue("coffee-table");
    await nameInput.trigger("change");
    await settle();

    await wrapper.find('[data-testid="tab-snapshots"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="snapshot-view"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="snapshot-empty"]').exists()).toBe(true);

    await wrapper.find('[data-testid="snapshot-create"]').trigger("click");
    await settle();
    expect(store.state.ui.snapshots).toHaveLength(1);
    const snapshotId = store.state.ui.snapshots[0].id;
    expect(wrapper.find(`[data-testid="snapshot-row-${snapshotId}"]`).exists()).toBe(true);
    expect(wrapper.find('[data-testid="snapshot-view"]').text()).toContain("Manual");

    const renamed = wrapper.find('[data-testid="details-name"]');
    await renamed.setValue("coffee-table-2");
    await renamed.trigger("change");
    await settle();

    await wrapper.find('[data-testid="tab-audit"]').trigger("click");
    await settle();
    const auditView = wrapper.find('[data-testid="audit-view"]');
    expect(auditView.exists()).toBe(true);
    expect(store.state.ui.auditEntries).toHaveLength(2);
    expect(auditView.text()).toContain("renameNode");
    expect(auditView.text()).toContain("#2");

    await wrapper.find('[data-testid="tab-snapshots"]').trigger("click");
    await settle();
    await wrapper.find(`[data-testid="snapshot-restore-${snapshotId}"]`).trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="outliner-node-table"]').text()).toContain("coffee-table");
    expect(wrapper.find('[data-testid="outliner-node-table"]').text()).not.toContain("coffee-table-2");
    expect(store.state.ui.snapshots.length).toBe(2);
    expect(wrapper.find('[data-testid="output-log"]').exists() || store.state.ui.logs.some((entry) => entry.text.includes("已恢复快照"))).toBe(
      true,
    );
  });

  it("opens the command palette with Ctrl+K and runs a command", async () => {
    const { store, wrapper } = await mountWorkbench();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
    await nextTick();
    await settle(2);
    expect(wrapper.find('[data-testid="command-palette"]').exists()).toBe(true);

    await wrapper.find('[data-testid="palette-input"]').setValue("Content Drawer");
    await nextTick();
    await wrapper.find('[data-testid="palette-item-tab-content"]').trigger("click");
    await nextTick();
    expect(wrapper.find('[data-testid="command-palette"]').exists()).toBe(false);
    expect(store.state.ui.bottomTab).toBe("content");
    expect(wrapper.find('[data-testid="content-drawer"]').exists()).toBe(true);
  });

  it("closes the command palette with Escape", async () => {
    const { wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="open-palette"]').trigger("click");
    await nextTick();
    await settle(2);
    expect(wrapper.find('[data-testid="command-palette"]').exists()).toBe(true);
    await wrapper.find('[data-testid="palette-input"]').trigger("keydown", { key: "Escape" });
    await nextTick();
    expect(wrapper.find('[data-testid="command-palette"]').exists()).toBe(false);
  });

  it("runs menu bar commands and logs the shortcut reference", async () => {
    const { wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="menu-help"]').trigger("click");
    expect(wrapper.find('[data-testid="menu-item-shortcuts"]').exists()).toBe(true);
    await wrapper.find('[data-testid="menu-item-shortcuts"]').trigger("click");
    await settle(2);
    expect(wrapper.find('[data-testid="output-log"]').text()).toContain("快捷键速查");
  });

  it("toggles viewport maximization from the toolbar and keyboard", async () => {
    const { wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="tool-maximize"]').trigger("click");
    expect(wrapper.find('[data-testid="workbench"]').classes()).toContain("is-viewport-max");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", ctrlKey: true }));
    await nextTick();
    expect(wrapper.find('[data-testid="workbench"]').classes()).not.toContain("is-viewport-max");
  });

  it("runs the dual-backend drift check from the toolbar and scene menu", async () => {
    const { store, wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="menu-scene"]').trigger("click");
    expect(wrapper.find('[data-testid="menu-item-drift-check"]').exists()).toBe(true);
    await wrapper.find('[data-testid="menu-scene"]').trigger("click");

    await wrapper.find('[data-testid="tool-drift-check"]').trigger("click");
    await settle();
    expect(store.state.ui.driftResult).toMatchObject({ width: 1280, height: 720, warning: false, error: null });
    expect(wrapper.find('[data-testid="viewport-drift"]').text()).toContain("DRIFT 0.42%");
    expect(wrapper.find('[data-testid="output-log"]').text()).toContain("双后端漂移");
    expect(wrapper.find('[data-testid="tool-drift-check"]').attributes("disabled")).toBeUndefined();
  });

  it("opens the native draft preview from the toolbar and scene menu", async () => {
    const { wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="menu-scene"]').trigger("click");
    expect(wrapper.find('[data-testid="menu-item-native-draft"]').exists()).toBe(true);
    await wrapper.find('[data-testid="menu-scene"]').trigger("click");

    await wrapper.find('[data-testid="tool-native-draft"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-testid="output-log"]').text()).toContain("已打开原生草稿视口");
  });

  it("filters outliner nodes with the search box", async () => {
    const { wrapper } = await mountWorkbench();
    await wrapper.find('[data-testid="outliner-search"]').setValue("lamp");
    await nextTick();
    expect(wrapper.find('[data-testid="outliner-node-lamp"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="outliner-node-table"]').exists()).toBe(false);
    await wrapper.find('[data-testid="outliner-search"]').setValue("zzz");
    await nextTick();
    expect(wrapper.find('[data-testid="outliner-empty"]').exists()).toBe(true);
  });
});
