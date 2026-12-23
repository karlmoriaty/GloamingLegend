# Merry Christmas Physics Demo (M13-E / M15 partial)

This directory contains a Schema v2 festive cabin scene and deterministic Jolt Physics replays that
exercise the M13 physics stack for the Merry Christmas benchmark milestones (gift box burst, candy
beads, zero-gravity candy cloud). It is a **physics-oriented sample**, not the full 1:1 M15 visual
replica (see "Status" below).

## Files

- `merry-christmas.scene.json` — 45 nodes / 17 materials: cabin deck, walls and pillars, porthole,
  Earth/moon backdrops, layered fir tree, two brass bells, six clickable gift boxes, twelve candy
  beads (collision layer 2), bed and drawer desk. 38 nodes carry `physicsBody`/geometry mappable to
  Jolt bodies (static cabin/furniture/tree, dynamic gifts/bells/candies). `physics.solver` overrides
  velocity/position iterations; gravity `[0,-9.81,0]`, fixed step 1/60.
- `replays/gift-burst.replay.json` — 120-step replay with a static trigger sensor box, floor, six
  gift boxes and twelve candy beads. Step 0 sets radial velocities and torques; step 20 switches to
  zero gravity. Reports 36 trigger enter/exit events and a deterministic state hash.
- `replays/zero-gravity-candies.replay.json` — 90-step zero-gravity cloud of 16 candy beads with
  linear + angular velocity commands (32 commands, deterministic).

## Run

```powershell
dotnet exec src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll physics scene samples/MerryChristmas/merry-christmas.scene.json --emit-replay artifacts/m13/merry-scene-replay.json --steps 30 --json
dotnet exec src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll physics simulate artifacts/m13/merry-scene-replay.json --json
dotnet exec src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll physics simulate samples/MerryChristmas/replays/gift-burst.replay.json --json
dotnet exec src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll physics simulate samples/MerryChristmas/replays/zero-gravity-candies.replay.json --json
node tools/validate-scene.mjs samples/MerryChristmas/merry-christmas.scene.json
```

The scene emits 38 replay bodies and simulates deterministically; both replay files are verified by
`tests/GloamingLegend.Cli.Tests/MerryChristmasDemoTests.cs` (CLI test suite 74/74).

## Status / gaps

Implemented here: Schema v2 physics data for the festive props, deterministic gift burst with sensor
events and a zero-gravity segment, zero-gravity candy bead cloud — the M13-E physics demonstration
slice.

Not implemented (full M15 benchmark requires external benchmark assets, interactive game shell and
GPU training, none of which are available in this workspace session):

- P-01..P-15 1:1 interactive recreation (360° capsule movement, click-to-burst gameplay, bell shake,
  bed/drawer interaction, record player, airlock, window fly-through, `G`/`E`/`H` keys, Web Audio,
  two director camera tracks, 60 FPS @ 1080p).
- Five toy GLBs + `.spz` assets imported through the asset library, fixed-camera visual regression
  against the reference, and budget/lint sign-off.
- B-01..B-08 "better than baseline" acceptance items (real-time physics inside the interactive
  viewer, post-processing presets, timeline UI, accessibility, meshopt/KTX2, MCP AI workflow sign-off).
