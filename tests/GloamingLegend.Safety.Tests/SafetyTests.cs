using GloamingLegend.Safety;
using Xunit;

namespace GloamingLegend.Safety.Tests;

public sealed class SafetyTests
{
    [Fact]
    public void SnapshotCreateRestoreRoundTripsAndCreatesPreRestoreSnapshot()
    {
        using var directory = new TempDirectory();
        var scenePath = Path.Combine(directory.FullName, "interior.scene.cs");
        var designerPath = Path.ChangeExtension(scenePath, ".designer.cs");
        File.WriteAllText(scenePath, "scene-v1");
        File.WriteAllText(designerPath, "designer-v1");
        var root = Path.Combine(directory.FullName, "snapshots");
        var store = new SnapshotStore(scenePath, root);

        var snapshot = store.Create(SnapshotReason.Manual);
        File.WriteAllText(scenePath, "scene-v2");
        File.WriteAllText(designerPath, "designer-v2");
        var result = store.Restore(snapshot.Id);

        Assert.Equal("scene-v1", File.ReadAllText(scenePath));
        Assert.Equal("designer-v1", File.ReadAllText(designerPath));
        Assert.NotNull(result.PreRestoreSnapshot);
        Assert.True(File.Exists(Path.Combine(result.PreRestoreSnapshot!.DirectoryPath, "manifest.json")));
    }

    [Fact]
    public void SnapshotRetentionKeepsFiftyAutomaticAndAllManual()
    {
        using var directory = new TempDirectory();
        var scenePath = Path.Combine(directory.FullName, "retention.scene.cs");
        File.WriteAllText(scenePath, "scene");
        var store = new SnapshotStore(scenePath, Path.Combine(directory.FullName, "snapshots"));
        var manual = store.Create(SnapshotReason.Manual);
        for (var index = 0; index < 52; index++) store.Create(SnapshotReason.BeforeWrite);

        var snapshots = store.List();
        Assert.Equal(51, snapshots.Count);
        Assert.Contains(snapshots, snapshot => snapshot.Id == manual.Id);
        Assert.Equal(50, snapshots.Count(snapshot => snapshot.Reason == nameof(SnapshotReason.BeforeWrite)));
    }

    [Fact]
    public void LegacyFlatDesignerSnapshotIsListedAndRestorable()
    {
        using var directory = new TempDirectory();
        var scenePath = Path.Combine(directory.FullName, "legacy.scene.cs");
        var designerPath = Path.ChangeExtension(scenePath, ".designer.cs");
        File.WriteAllText(scenePath, "scene");
        File.WriteAllText(designerPath, "designer-current");
        var sceneRoot = Path.Combine(directory.FullName, "snapshots", "legacy.scene");
        Directory.CreateDirectory(sceneRoot);
        File.WriteAllText(Path.Combine(sceneRoot, "old.designer.cs"), "designer-old");
        var store = new SnapshotStore(scenePath, Path.Combine(directory.FullName, "snapshots"));

        var legacy = Assert.Single(store.List(), snapshot => snapshot.IsLegacy);
        store.Restore(legacy.Id);
        Assert.Equal("designer-old", File.ReadAllText(designerPath));
    }

    [Fact]
    public void CommandLogAppendsAndListsInOrder()
    {
        using var directory = new TempDirectory();
        var log = new CommandLog(Path.Combine(directory.FullName, "command-log.jsonl"));
        log.Append("rename-node", "Rename", "before-1", "after-1");
        log.Append("set-node-transform", "Transform", "before-2", "after-2");

        var entries = log.List();
        Assert.Equal(2, entries.Count);
        Assert.Equal(2, entries[^1].Sequence);
        Assert.Equal("before-1", entries[0].BeforeHash);
    }

    [Fact]
    public void AuditLogAppendsFileHashes()
    {
        using var directory = new TempDirectory();
        var log = new AuditLog(Path.Combine(directory.FullName, "audit-log.jsonl"));
        log.Append("task-1", "ai-write", "ok", [new AuditFileEntry("a.cs", "before", "after")]);

        var entry = Assert.Single(log.List());
        Assert.Equal("task-1", entry.TaskId);
        Assert.Equal("after", entry.Files[0].AfterHash);
    }

    [Fact]
    public void ArtifactGuardDetectsHashMismatch()
    {
        using var directory = new TempDirectory();
        var path = Path.Combine(directory.FullName, "artifact.bin");
        File.WriteAllText(path, "artifact");
        var expected = ArtifactGuard.ComputeSha256(path);
        ArtifactGuard.Verify(path, expected);
        var exception = Assert.Throws<ArtifactGuardException>(() => ArtifactGuard.Verify(path, "deadbeef"));
        Assert.Equal("GL3202", exception.Code);
    }

    [Fact]
    public void SessionGuardDetectsUncleanSession()
    {
        using var directory = new TempDirectory();
        var path = Path.Combine(directory.FullName, "session.lock");
        Assert.False(SessionGuard.Begin(path));
        Assert.True(SessionGuard.Begin(path));
        SessionGuard.MarkClean(path);
        Assert.False(SessionGuard.Begin(path));
    }

    private sealed class TempDirectory : IDisposable
    {
        public TempDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-safety-");
        }

        private DirectoryInfo Info { get; }

        public string FullName => Info.FullName;

        public void Dispose()
        {
            if (Info.Exists) Info.Delete(recursive: true);
        }
    }
}