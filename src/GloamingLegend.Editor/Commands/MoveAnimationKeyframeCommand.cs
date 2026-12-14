// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class MoveAnimationKeyframeCommand : IEditorCommand
{
    private readonly string _clipId;
    private readonly int _trackIndex;
    private readonly int _keyframeIndex;
    private readonly double _newTime;
    private AnimationKeyframe? _keyframe;
    private double _oldTime;

    public MoveAnimationKeyframeCommand(string clipId, int trackIndex, int keyframeIndex, double newTime)
    {
        _clipId = clipId;
        _trackIndex = trackIndex;
        _keyframeIndex = keyframeIndex;
        _newTime = newTime;
    }

    public string Id => "move-animation-keyframe";

    public string Title => $"移动关键帧 {_clipId}[{_trackIndex}:{_keyframeIndex}] 到 {_newTime:0.##}s";

    public void Execute(SceneDocument document)
    {
        var track = FindTrack(document);
        if (_keyframeIndex < 0 || _keyframeIndex >= track.Keyframes.Count)
        {
            throw new ArgumentOutOfRangeException(nameof(_keyframeIndex));
        }
        var clip = FindClip(document);
        if (_newTime < 0 || _newTime > clip.Duration)
        {
            throw new ArgumentOutOfRangeException(nameof(_newTime), "Keyframe time must be within the clip duration.");
        }
        _keyframe = track.Keyframes[_keyframeIndex];
        _oldTime = _keyframe.Time;
        _keyframe.Time = _newTime;
        track.Keyframes = track.Keyframes.OrderBy(keyframe => keyframe.Time).ToArray();
    }

    public void Undo(SceneDocument document)
    {
        if (_keyframe is null) throw new InvalidOperationException("Command was not executed.");
        _keyframe.Time = _oldTime;
        var track = FindTrack(document);
        track.Keyframes = track.Keyframes.OrderBy(keyframe => keyframe.Time).ToArray();
    }

    private AnimationClip FindClip(SceneDocument document) =>
        document.Animations.FirstOrDefault(clip => string.Equals(clip.Id, _clipId, StringComparison.Ordinal))
        ?? throw new InvalidOperationException($"Animation clip '{_clipId}' was not found.");

    private AnimationTrack FindTrack(SceneDocument document)
    {
        var clip = FindClip(document);
        if (_trackIndex < 0 || _trackIndex >= clip.Tracks.Count)
        {
            throw new ArgumentOutOfRangeException(nameof(_trackIndex));
        }
        return clip.Tracks[_trackIndex];
    }
}