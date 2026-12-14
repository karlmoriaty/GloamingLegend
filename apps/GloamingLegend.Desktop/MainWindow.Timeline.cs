// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Globalization;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Shapes;
using GloamingLegend.Editor.Commands;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Desktop;

public partial class MainWindow
{
    private void RefreshTimeline()
    {
        _timelineUpdating = true;
        ClipList.Items.Clear();
        var document = _store.RequireDocument();
        foreach (var clip in document.Animations)
        {
            ClipList.Items.Add(new ListBoxItem
            {
                Content = $"{clip.Name}  ·  {clip.Duration:0.##}s",
                Tag = clip.Id,
            });
        }
        var selected = document.Animations.FirstOrDefault(clip => clip.Id == _timelineClipId)
            ?? document.Animations.FirstOrDefault();
        _timelineClipId = selected?.Id;
        if (selected is not null)
        {
            foreach (ListBoxItem item in ClipList.Items)
            {
                if (string.Equals(item.Tag as string, selected.Id, StringComparison.Ordinal))
                {
                    ClipList.SelectedItem = item;
                    break;
                }
            }
            ClipStartBox.Text = "0";
            ClipEndBox.Text = selected.Duration.ToString("0.##", CultureInfo.InvariantCulture);
            AnimationSeek.Maximum = selected.Duration;
        }
        _timelineUpdating = false;
        RenderTimelineCanvas();
    }

    private void RenderTimelineCanvas()
    {
        if (!_modelLoaded) return;
        TimelineCanvas.Children.Clear();
        _timelinePlayhead = null;
        var clip = _store.RequireDocument().Animations.FirstOrDefault(item => item.Id == _timelineClipId);
        if (clip is null)
        {
            TimelineStatus.Text = "无动画";
            AnimationTimeLabel.Text = "0.00s";
            return;
        }
        TimelineStatus.Text = string.Empty;
        var width = TimelineCanvas.ActualWidth > 200 ? TimelineCanvas.ActualWidth : 600;
        var height = TimelineCanvas.ActualHeight > 60 ? TimelineCanvas.ActualHeight : 100;
        var trackWidth = Math.Max(40, width - TimelineLabelWidth);
        var muted = new SolidColorBrush(Color.FromRgb(0x8A, 0x90, 0x98));
        var lineBrush = new SolidColorBrush(Color.FromRgb(0x2A, 0x2F, 0x36));
        var amber = new SolidColorBrush(Color.FromRgb(0xE8, 0xA3, 0x4A));
        for (var trackIndex = 0; trackIndex < Math.Min(4, clip.Tracks.Count); trackIndex++)
        {
            var track = clip.Tracks[trackIndex];
            var y = 4 + trackIndex * 24;
            var label = new TextBlock
            {
                Text = $"{track.NodeId} · {track.Property.ToString().ToLowerInvariant()}",
                FontSize = 9,
                Foreground = muted,
            };
            Canvas.SetLeft(label, 4);
            Canvas.SetTop(label, y + 4);
            TimelineCanvas.Children.Add(label);
            var line = new Rectangle { Height = 2, Width = trackWidth, Fill = lineBrush };
            Canvas.SetLeft(line, TimelineLabelWidth);
            Canvas.SetTop(line, y + 10);
            TimelineCanvas.Children.Add(line);
            for (var keyframeIndex = 0; keyframeIndex < track.Keyframes.Count; keyframeIndex++)
            {
                var keyframe = track.Keyframes[keyframeIndex];
                var dot = new Ellipse
                {
                    Width = 10,
                    Height = 10,
                    Fill = amber,
                    Tag = $"{clip.Id}|{trackIndex}|{keyframeIndex}",
                };
                var ratio = clip.Duration > 0 ? keyframe.Time / clip.Duration : 0;
                Canvas.SetLeft(dot, TimelineLabelWidth + ratio * trackWidth - 5);
                Canvas.SetTop(dot, y + 6);
                dot.MouseLeftButtonDown += OnKeyframeMouseDown;
                dot.MouseMove += OnKeyframeMouseMove;
                dot.MouseLeftButtonUp += OnKeyframeMouseUp;
                TimelineCanvas.Children.Add(dot);
            }
        }
        _timelinePlayhead = new Rectangle
        {
            Width = 2,
            Height = height,
            Fill = new SolidColorBrush(Color.FromRgb(0xF2, 0xC9, 0x7A)),
        };
        TimelineCanvas.Children.Add(_timelinePlayhead);
        UpdatePlayhead(AnimationSeek.Value);
    }

    private void UpdatePlayhead(double time)
    {
        var clip = _store.RequireDocument().Animations.FirstOrDefault(item => item.Id == _timelineClipId);
        if (clip is null || _timelinePlayhead is null) return;
        var width = TimelineCanvas.ActualWidth > 200 ? TimelineCanvas.ActualWidth : 600;
        var trackWidth = Math.Max(40, width - TimelineLabelWidth);
        var ratio = clip.Duration > 0 ? Math.Clamp(time / clip.Duration, 0, 1) : 0;
        Canvas.SetLeft(_timelinePlayhead, TimelineLabelWidth + ratio * trackWidth);
        AnimationTimeLabel.Text = $"{time:0.00}s / {clip.Duration:0.##}s";
    }

    private void OnClipSelected(object sender, SelectionChangedEventArgs e)
    {
        if (_timelineUpdating || ClipList.SelectedItem is not ListBoxItem { Tag: string clipId }) return;
        _timelineClipId = clipId;
        RefreshTimeline();
    }

    private void OnTrimClip(object sender, RoutedEventArgs e)
    {
        if (_timelineClipId is null) return;
        if (!double.TryParse(ClipStartBox.Text, NumberStyles.Float, CultureInfo.InvariantCulture, out var start)
            || !double.TryParse(ClipEndBox.Text, NumberStyles.Float, CultureInfo.InvariantCulture, out var end))
        {
            SetStatus("裁剪范围无效", true);
            return;
        }
        try
        {
            _bus.Execute(new SetAnimationClipRangeCommand(_timelineClipId, start, end));
            RefreshTimeline();
            SetStatus($"已裁剪 {start:0.##}–{end:0.##}s", false);
        }
        catch (Exception exception)
        {
            SetStatus(exception.Message, true);
        }
    }

    private async void OnAnimationPlay(object sender, RoutedEventArgs e)
    {
        if (_timelineClipId is null || !_viewerReady || Viewer.CoreWebView2 is null) return;
        var id = JsonSerializer.Serialize(_timelineClipId);
        await Viewer.CoreWebView2.ExecuteScriptAsync(
            $"(function(){{const a=window.__gloamingExperience?.animation;if(!a)return 'none';"
            + $"if(a.currentClip==={id}){{a.resume();return 'resumed';}}"
            + $"return a.playClip({id},{{loop:true}})?'played':'missing';}})()");
    }

    private async void OnAnimationPause(object sender, RoutedEventArgs e)
    {
        if (!_viewerReady || Viewer.CoreWebView2 is null) return;
        await Viewer.CoreWebView2.ExecuteScriptAsync("window.__gloamingExperience?.animation.pause()");
    }

    private async void OnAnimationStop(object sender, RoutedEventArgs e)
    {
        if (!_viewerReady || Viewer.CoreWebView2 is null) return;
        await Viewer.CoreWebView2.ExecuteScriptAsync("window.__gloamingExperience?.animation.stop()");
        UpdatePlayhead(0);
    }

    private async void OnAnimationSeek(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        if (_timelineUpdating || !_viewerReady || Viewer.CoreWebView2 is null) return;
        var time = e.NewValue.ToString("0.###", CultureInfo.InvariantCulture);
        await Viewer.CoreWebView2.ExecuteScriptAsync($"window.__gloamingExperience?.animation.seek({time})");
        UpdatePlayhead(e.NewValue);
    }

    private async void OnTimelineTick(object? sender, EventArgs e)
    {
        if (_timelineClipId is null || !_viewerSceneReady || !_viewerReady || Viewer.CoreWebView2 is null) return;
        try
        {
            var value = await Viewer.CoreWebView2.ExecuteScriptAsync(
                "window.__gloamingExperience?.stats.animationTime ?? 0");
            if (double.TryParse(value?.Trim('"'), NumberStyles.Float, CultureInfo.InvariantCulture, out var time))
            {
                UpdatePlayhead(time);
            }
        }
        catch (Exception)
        {
            // Telemetry refresh is best-effort.
        }
    }

    private void OnTimelineSizeChanged(object sender, SizeChangedEventArgs e)
    {
        if (!_modelLoaded) return;
        RenderTimelineCanvas();
    }

    private void OnKeyframeMouseDown(object sender, MouseButtonEventArgs e)
    {
        if (sender is not Ellipse { Tag: string tag } ellipse) return;
        var parts = tag.Split('|');
        if (parts.Length != 3
            || !int.TryParse(parts[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out var trackIndex)
            || !int.TryParse(parts[2], NumberStyles.Integer, CultureInfo.InvariantCulture, out var keyframeIndex))
        {
            return;
        }
        var clip = _store.RequireDocument().Animations.FirstOrDefault(item => item.Id == parts[0]);
        if (clip is null || trackIndex >= clip.Tracks.Count
            || keyframeIndex >= clip.Tracks[trackIndex].Keyframes.Count)
        {
            return;
        }
        _timelineDragging = true;
        _draggingTrackIndex = trackIndex;
        _draggingKeyframeIndex = keyframeIndex;
        _draggingTime = clip.Tracks[trackIndex].Keyframes[keyframeIndex].Time;
        ellipse.CaptureMouse();
        e.Handled = true;
    }

    private void OnKeyframeMouseMove(object sender, MouseEventArgs e)
    {
        if (!_timelineDragging || sender is not Ellipse ellipse) return;
        var clip = _store.RequireDocument().Animations.FirstOrDefault(item => item.Id == _timelineClipId);
        if (clip is null) return;
        var width = TimelineCanvas.ActualWidth > 200 ? TimelineCanvas.ActualWidth : 600;
        var trackWidth = Math.Max(40, width - TimelineLabelWidth);
        var x = Math.Clamp(e.GetPosition(TimelineCanvas).X - TimelineLabelWidth, 0, trackWidth);
        _draggingTime = trackWidth > 0 ? x / trackWidth * clip.Duration : 0;
        Canvas.SetLeft(ellipse, TimelineLabelWidth + x - 5);
        AnimationTimeLabel.Text = $"{_draggingTime:0.00}s / {clip.Duration:0.##}s";
    }

    private void OnKeyframeMouseUp(object sender, MouseButtonEventArgs e)
    {
        if (!_timelineDragging || sender is not Ellipse ellipse) return;
        _timelineDragging = false;
        ellipse.ReleaseMouseCapture();
        if (_timelineClipId is null) return;
        try
        {
            _bus.Execute(new MoveAnimationKeyframeCommand(
                _timelineClipId, _draggingTrackIndex, _draggingKeyframeIndex, _draggingTime));
            SetStatus($"关键帧移动到 {_draggingTime:0.##}s", false);
        }
        catch (Exception exception)
        {
            SetStatus(exception.Message, true);
        }
        RefreshTimeline();
    }

    private async Task CheckTimelineSmokeAsync()
    {
        if (_smokeFinished) return;
        if (DateTime.UtcNow - _smokeStarted > TimeSpan.FromSeconds(120))
        {
            await FinishSmokeAsync(false, "timeline smoke timeout");
            return;
        }
        if (!_editorReady) return;
        try
        {
            var document = _store.RequireDocument();
            var clip = document.Animations.FirstOrDefault();
            if (clip is null)
            {
                await FinishSmokeAsync(false, "timeline smoke: no animation clip");
                return;
            }
            var trackCount = Math.Min(4, clip.Tracks.Count);
            if (trackCount < 4)
            {
                await FinishSmokeAsync(false, $"timeline smoke: tracks={trackCount}");
                return;
            }
            var samples = new List<double>();
            foreach (var preset in new[] { "studio", "sunset", "night" })
            {
                LightingPresets.Apply(document, preset);
                var stopwatch = System.Diagnostics.Stopwatch.StartNew();
                await ApplyLightingAsync(document);
                stopwatch.Stop();
                samples.Add(stopwatch.Elapsed.TotalMilliseconds);
            }
            var sorted = samples.OrderBy(value => value).ToArray();
            var p50 = sorted[sorted.Length / 2];
            var fpsRaw = await Viewer.CoreWebView2.ExecuteScriptAsync(
                "window.__gloamingExperience?.stats.fps ?? 0");
            double.TryParse(fpsRaw?.Trim('"'), NumberStyles.Float, CultureInfo.InvariantCulture, out var fps);
            if (p50 >= 500)
            {
                await FinishSmokeAsync(false, $"timeline smoke: p50Ms={p50:0}");
                return;
            }
            await FinishSmokeAsync(true,
                $"timeline tracks={trackCount} p50Ms={p50:0} fps={fps:0.#} "
                + $"samples={string.Join(",", samples.Select(value => value.ToString("0")))}");
        }
        catch (Exception exception)
        {
            await FinishSmokeAsync(false, $"timeline smoke: {exception.Message}");
        }
    }
}