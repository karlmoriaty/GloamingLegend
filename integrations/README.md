# Integrations catalog

`integrations/catalog.json` lists Blender addons, external MCP servers and asset sources that
GloamingLegend can interoperate with. The catalog is data only: nothing listed here is vendored
into the repository.

## Fields

| Field | Meaning |
| --- | --- |
| `id` | Stable lowercase ID used by `gloaming integrations show <id>` |
| `name` | Display name |
| `type` | `blender-addon`, `external-mcp`, `asset-source`, `runtime-package` |
| `sourceUrl` | Upstream repository or site |
| `pinnedCommit` / `pinnedVersion` | Pin used for review; asset sources may pin an API version only |
| `license` | SPDX identifier |
| `sha256` | Optional archive digest for managed downloads |
| `installTarget` | Where a tool may be installed (project `.blender-profile` or external) |
| `permissions` | Capabilities the tool requests |
| `network` | When network access is needed |
| `bundled` | Must stay `false` for GPL tools and third-party assets |
| `recipe` | Optional GloamingLegend Blender recipe that consumes it |
| `notes` | Review notes |

## Rules

1. GPL-licensed tools (`mcp-for-blender`) are optional external processes; `bundled` must be `false`.
2. Blender addons install into the project-local `.blender-profile`, never the user's global Blender profile.
3. Asset sources must be CC0; fetched assets are tracked by the asset library with their own hashes.
4. `gloaming integrations verify` validates structure, unique IDs, URLs and the GPL policy; CI/docs may call it.
