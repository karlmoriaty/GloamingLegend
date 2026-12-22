// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.Physics;
using Xunit;

namespace GloamingLegend.Physics.Tests;

public sealed class FixedStepClockTests
{
    [Fact]
    public void ProducesOneStepPerSixtiethOfASecondAndTracksAlpha()
    {
        var clock = new FixedStepClock();
        Assert.Equal(0, clock.Advance(0.005));
        Assert.InRange(clock.InterpolationAlpha, 0.29f, 0.31f);
        Assert.Equal(1, clock.Advance(1.0 / 60.0 - 0.005 + 1e-6));
        Assert.InRange(clock.InterpolationAlpha, 0f, 0.01f);
        var total = 0;
        for (var frame = 0; frame < 60; frame += 1)
        {
            total += clock.Advance(1.0 / 60.0);
        }
        Assert.Equal(60, total);
    }

    [Fact]
    public void DropsBacklogBeyondMaxStepsInsteadOfSpiraling()
    {
        var clock = new FixedStepClock(1f / 60f, 4);
        var steps = clock.Advance(0.5);
        Assert.Equal(4, steps);
        Assert.True(clock.PendingSeconds < clock.FixedDeltaSeconds);
        Assert.InRange(clock.InterpolationAlpha, 0f, 1f);
        clock.Reset();
        Assert.Equal(0, clock.PendingSeconds);
    }

    [Fact]
    public void RejectsInvalidConfigurationAndFrameTimes()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => new FixedStepClock(0f));
        Assert.Throws<ArgumentOutOfRangeException>(() => new FixedStepClock(0.5f));
        Assert.Throws<ArgumentOutOfRangeException>(() => new FixedStepClock(1f / 60f, 0));
        var clock = new FixedStepClock();
        Assert.Throws<ArgumentOutOfRangeException>(() => clock.Advance(-0.01));
        Assert.Throws<ArgumentOutOfRangeException>(() => clock.Advance(1.5));
        Assert.Throws<ArgumentOutOfRangeException>(() => clock.Advance(double.NaN));
    }
}
