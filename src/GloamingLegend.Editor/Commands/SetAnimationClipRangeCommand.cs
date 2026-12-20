// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class SetAnimationClipRangeCommand : IEditorCommand
{
    private readonly string _clipId;
    private readonly double _start;
    private readonly double _end;
    private IReadOnlyList<AnimationTrack>? _previousTracks;
    private double _previousDuration;

    public SetAnimationClipRangeCommand(string clipId, double start, double end)
    {
        _clipId = clipId;
        _start = start;
        _end = end;
    }

    public string Id => "set-animation-clip-range";

    public string Title => $"裁剪动画 {_clipId} 到 {_start:0.##}–{_end:0.##}s";

    public void Execute(SceneDocument document)
    {
        var clip = FindClip(document);
        if (_start < 0 || _end <= _start || _end > clip.Duration)
        {
            throw new ArgumentOutOfRangeException(nameof(_start), "Clip range must be within [0, duration].");
        }
        _previousTracks ??= clip.Tracks;
        _previousDuration = clip.Duration;
        var tracks = new List<AnimationTrack>();
        foreach (var track in clip.Tracks)
        {
            var keyframes = track.Keyframes
                .Where(keyframe => keyframe.Time >= _start - 1e-9 && keyframe.Time <= _end + 1e-9)
                .Select(keyframe => new AnimationKeyframe
                {
                    Time = keyframe.Time - _start,
                    Value = keyframe.Value.ToArray(),
                })
                .OrderBy(keyframe => keyframe.Time)
                .ToArray();
            if (keyframes.Length >= 2)
            {
                tracks.Add(new AnimationTrack
                {
                    NodeId = track.NodeId,
                    Property = track.Property,
                    Keyframes = keyframes,
                });
            }
        }
        clip.Tracks = tracks;
        clip.Duration = _end - _start;
    }

    public void Undo(SceneDocument document)
    {
        if (_previousTracks is null) throw new InvalidOperationException("Command was not executed.");
        var clip = FindClip(document);
        clip.Tracks = _previousTracks;
        clip.Duration = _previousDuration;
    }

    private AnimationClip FindClip(SceneDocument document) =>
        document.Animations.FirstOrDefault(clip => string.Equals(clip.Id, _clipId, StringComparison.Ordinal))
        ?? throw new InvalidOperationException($"Animation clip '{_clipId}' was not found.");
}