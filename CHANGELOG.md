# Changelog

本项目的重要变更记录于此。契约变更同时需要 ADR。

## [Unreleased]

### Added

- 建立 M1-A 场景管线实现契约，初始 `schemaVersion = 1`。
- 新增 ADR-015，固定 SceneModel、canonical JSON、extras、CLI 和 roundtrip 边界。

### BREAKING

- 首个契约版本，无旧版本迁移负担；后续不兼容修改必须递增 Schema 版本。