// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Reflection;
using System.Runtime.InteropServices;

namespace GloamingLegend.Physics;

/// <summary>Managed mirror of the C ABI exported by native/jolt/gloaming_jolt.cpp.</summary>
internal static class PhysicsNative
{
    private const string LibraryName = "gloaming_jolt";

    static PhysicsNative()
    {
        NativeLibrary.SetDllImportResolver(typeof(PhysicsNative).Assembly, Resolve);
    }

    internal static bool IsAvailable
    {
        get
        {
            try
            {
                return gj_version() >= 1;
            }
            catch (Exception exception) when (exception is DllNotFoundException or BadImageFormatException or EntryPointNotFoundException)
            {
                return false;
            }
        }
    }

    internal static IntPtr Resolve(string libraryName, Assembly assembly, DllImportSearchPath? searchPath)
    {
        if (!string.Equals(libraryName, LibraryName, StringComparison.Ordinal))
        {
            return IntPtr.Zero;
        }
        foreach (var candidate in CandidatePaths())
        {
            if (File.Exists(candidate) && NativeLibrary.TryLoad(candidate, assembly, searchPath, out var handle))
            {
                return handle;
            }
        }
        return NativeLibrary.TryLoad(LibraryName, assembly, searchPath, out var fallback) ? fallback : IntPtr.Zero;
    }

    internal static string DescribeMissing()
    {
        var candidates = string.Join("; ", CandidatePaths());
        return $"Jolt native library '{LibraryName}' was not found. Build it with tools/build-jolt-native.ps1 or set GLOAMING_JOLT_DLL. Probed: {candidates}";
    }

    private static IEnumerable<string> CandidatePaths()
    {
        var explicitPath = Environment.GetEnvironmentVariable("GLOAMING_JOLT_DLL");
        if (!string.IsNullOrWhiteSpace(explicitPath))
        {
            yield return explicitPath;
        }
        var fileName = OperatingSystem.IsWindows() ? "gloaming_jolt.dll" : "libgloaming_jolt.so";
        yield return Path.Combine(AppContext.BaseDirectory, fileName);
        yield return Path.Combine(AppContext.BaseDirectory, "runtimes", "win-x64", "native", fileName);
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        for (var depth = 0; depth < 10 && directory is not null; depth += 1, directory = directory.Parent)
        {
            yield return Path.Combine(directory.FullName, "artifacts", "m13", "native", fileName);
            yield return Path.Combine(directory.FullName, "native", "jolt", "bin", fileName);
        }
    }

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern uint gj_version();

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern IntPtr gj_last_error();

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern IntPtr gj_world_create(float gx, float gy, float gz);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern void gj_world_destroy(IntPtr world);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern void gj_world_set_gravity(IntPtr world, float gx, float gy, float gz);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern void gj_world_step(IntPtr world, float deltaTime);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_add_body(IntPtr world, int shape, float[] shapeParams, int motion, float[] position, float[] rotation, float friction, float restitution, int collisionLayer, int isSensor);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_add_convex_hull_body(IntPtr world, float[] points, int pointCount, int motion, float[] position, float[] rotation, float friction, float restitution, int collisionLayer, int isSensor);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_add_mesh_body(IntPtr world, float[] vertices, int vertexCount, int[] indices, int indexCount, int motion, float[] position, float[] rotation, float friction, float restitution, int collisionLayer, int isSensor);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_get_trigger_events(IntPtr world, int[] types, int[] bodyA, int[] bodyB, int maxEvents);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_get_contact_events(IntPtr world, int[] types, int[] bodyA, int[] bodyB, float[] points, float[] normals, float[] penetrations, float[] impulses, int maxEvents);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_set_solver_settings(IntPtr world, int velocitySteps, int positionSteps, float baumgarte, float speculativeContactDistance, float penetrationSlop, float minVelocityForRestitution, float timeBeforeSleep, float pointVelocitySleepThreshold);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_reset_collision_groups(IntPtr world);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_set_collision_group(IntPtr world, int layerA, int layerB, int collide);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_remove_body(IntPtr world, int bodyId);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_set_linear_velocity(IntPtr world, int bodyId, float x, float y, float z);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_apply_impulse(IntPtr world, int bodyId, float x, float y, float z);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_set_angular_velocity(IntPtr world, int bodyId, float x, float y, float z);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_apply_torque(IntPtr world, int bodyId, float x, float y, float z);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_set_body_damping(IntPtr world, int bodyId, float linearDamping, float angularDamping);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_get_transform(IntPtr world, int bodyId, float[] position, float[] rotation);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_get_linear_velocity(IntPtr world, int bodyId, float[] velocity);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_is_active(IntPtr world, int bodyId);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern uint gj_world_body_count(IntPtr world);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_cast_ray(IntPtr world, float[] origin, float[] direction, float maxDistance, uint layerMask, out float distance, out int bodyId);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_cast_ray_layers(IntPtr world, float[] origin, float[] direction, float maxDistance, uint collisionLayerMask, out float distance, out int bodyId);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_move_kinematic(IntPtr world, int bodyId, float[] position, float[] rotation);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_add_distance_constraint(IntPtr world, int body1, int body2, float[] point1, float[] point2, float minDistance, float maxDistance);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_add_distance_constraint_spring(IntPtr world, int body1, int body2, float[] point1, float[] point2, float minDistance, float maxDistance, float springFrequency, float springDamping);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_remove_constraint(IntPtr world, int constraintId);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_add_point_constraint(IntPtr world, int body1, int body2, float[] point1, float[] point2);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_add_hinge_constraint(IntPtr world, int body1, int body2, float[] point1, float[] point2, float[] axis);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_add_slider_constraint(IntPtr world, int body1, int body2, float[] point1, float[] point2, float[] axis);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_add_hinge_constraint_limited(IntPtr world, int body1, int body2, float[] point1, float[] point2, float[] axis, float minAngle, float maxAngle);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_add_slider_constraint_limited(IntPtr world, int body1, int body2, float[] point1, float[] point2, float[] axis, float minLimit, float maxLimit);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern int gj_world_add_six_dof_constraint(IntPtr world, int body1, int body2, float[] point1, float[] point2, float[] axisX, float[] axisY, float[] axisX2, float[] axisY2, int[] modes, float[] minLimits, float[] maxLimits, float springFrequency, float springDamping);

    [DllImport(LibraryName, CallingConvention = CallingConvention.Cdecl)]
    internal static extern uint gj_world_constraint_count(IntPtr world);

    internal static string LastError()
    {
        var pointer = gj_last_error();
        return pointer == IntPtr.Zero ? string.Empty : (Marshal.PtrToStringUTF8(pointer) ?? string.Empty);
    }
}
