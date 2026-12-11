// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Numerics;
using Silk.NET.OpenGL;

namespace GloamingLegend.NativePreview;

public sealed record NativeRenderStats(
    int DrawCalls,
    int Triangles,
    int Vertices,
    double Fps,
    double P50FrameMs,
    long ElapsedMilliseconds);

public sealed class NativePreviewRenderer : IDisposable
{
    private readonly GL _gl;
    private readonly uint _program;
    private readonly int _viewLocation;
    private readonly int _projectionLocation;
private readonly int _cameraLocation;
    private readonly int _ambientLocation;
    private readonly int _lightDirectionLocation;
    private readonly int _lightColorLocation;
    private readonly int _shadowLightViewProjectionLocation;
    private readonly int _metallicLocation;
    private readonly int _roughnessLocation;
    private readonly int _emissiveLocation;
    private readonly uint _shadowProgram;
    private readonly uint _shadowFramebuffer;
    private readonly uint _shadowTexture;
    private readonly int _lightViewProjectionLocation;
    private readonly int _shadowMapLocation;
    private readonly int _hasShadowLocation;
    private readonly int _lightCountLocation;
    private readonly int[] _lightKindLocations = new int[8];
    private readonly int[] _lightPositionLocations = new int[8];
    private readonly int[] _lightDirectionLocations = new int[8];
    private readonly int[] _lightColorLocations = new int[8];
    private readonly int[] _lightRangeLocations = new int[8];
    private readonly int[] _lightInnerLocations = new int[8];
    private readonly int[] _lightOuterLocations = new int[8];
    private Matrix4x4 _lightViewProjection = Matrix4x4.Identity;
    private bool _shadowEnabled = true;
    private Vector3 _sceneCenter;
    private float _sceneRadius = 5;
    private const uint ShadowSize = 1024;
    private readonly List<MeshBinding> _meshes = [];
    private readonly Queue<double> _frameTimes = new();
    private NativeScene _scene = new();
    private bool _disposed;

    public NativePreviewRenderer(GL gl)
    {
        _gl = gl;
        _program = CreateProgram();
        _viewLocation = _gl.GetUniformLocation(_program, "uView");
        _projectionLocation = _gl.GetUniformLocation(_program, "uProjection");
        _cameraLocation = _gl.GetUniformLocation(_program, "uCamera");
        _lightDirectionLocation = _gl.GetUniformLocation(_program, "uLightDirection");
        _lightColorLocation = _gl.GetUniformLocation(_program, "uLightColor");
        _ambientLocation = _gl.GetUniformLocation(_program, "uAmbient");
        _metallicLocation = _gl.GetUniformLocation(_program, "uMetallic");
        _roughnessLocation = _gl.GetUniformLocation(_program, "uRoughness");
        _emissiveLocation = _gl.GetUniformLocation(_program, "uEmissive");
        _lightViewProjectionLocation = _gl.GetUniformLocation(_program, "uLightViewProjection");
        _shadowMapLocation = _gl.GetUniformLocation(_program, "uShadowMap");
        _hasShadowLocation = _gl.GetUniformLocation(_program, "uHasShadow");
        _lightCountLocation = _gl.GetUniformLocation(_program, "uLightCount");
        for (var index = 0; index < 8; index++)
        {
            _lightKindLocations[index] = _gl.GetUniformLocation(_program, $"uLightKind[{index}]");
            _lightPositionLocations[index] = _gl.GetUniformLocation(_program, $"uLightPosition[{index}]");
            _lightDirectionLocations[index] = _gl.GetUniformLocation(_program, $"uLightDirection[{index}]");
            _lightColorLocations[index] = _gl.GetUniformLocation(_program, $"uLightColor[{index}]");
            _lightRangeLocations[index] = _gl.GetUniformLocation(_program, $"uLightRange[{index}]");
            _lightInnerLocations[index] = _gl.GetUniformLocation(_program, $"uLightInner[{index}]");
            _lightOuterLocations[index] = _gl.GetUniformLocation(_program, $"uLightOuter[{index}]");
        }
        _shadowProgram = CreateShadowProgram();
        _shadowLightViewProjectionLocation = _gl.GetUniformLocation(_shadowProgram, "uLightViewProjection");
        (_shadowFramebuffer, _shadowTexture) = CreateShadowResources();
    }

    public NativeScene Scene => _scene;

    public NativeRenderStats Stats { get; private set; } = new(0, 0, 0, 0, 0, 0);

    public void Upload(NativeScene scene)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        foreach (var mesh in _meshes) mesh.Dispose(_gl);
        _meshes.Clear();
        _scene = scene;
        var points = scene.Meshes.SelectMany(mesh => Enumerable.Range(0, mesh.Positions.Length / 3)
            .Select(index => new Vector3(mesh.Positions[index * 3], mesh.Positions[index * 3 + 1], mesh.Positions[index * 3 + 2])))
            .ToArray();
        if (points.Length > 0)
        {
            var min = points.Aggregate(Vector3.Min);
            var max = points.Aggregate(Vector3.Max);
            _sceneCenter = (min + max) * 0.5f;
            _sceneRadius = Math.Max(1, (max - min).Length() * 0.5f);
        }
        foreach (var mesh in scene.Meshes)
        {
            _meshes.Add(new MeshBinding(_gl, mesh));
        }
    }

    public void SetCamera(NativeCamera camera) => _scene.Camera = camera;

    public void OrbitCamera(float deltaX, float deltaY)
    {
        var offset = _scene.Camera.Position - _scene.Camera.Target;
        var distance = Math.Max(0.1f, offset.Length());
        var yaw = MathF.Atan2(offset.X, offset.Z) + deltaX * 0.008f;
        var pitch = Math.Clamp(MathF.Asin(offset.Y / distance) + deltaY * 0.008f, -1.45f, 1.45f);
        _scene.Camera.Position = _scene.Camera.Target + new Vector3(
            distance * MathF.Cos(pitch) * MathF.Sin(yaw),
            distance * MathF.Sin(pitch),
            distance * MathF.Cos(pitch) * MathF.Cos(yaw));
    }

    public void DollyCamera(float delta)
    {
        var offset = _scene.Camera.Position - _scene.Camera.Target;
        var distance = Math.Clamp(offset.Length() * (1 - delta * 0.001f), 0.25f, 200f);
        _scene.Camera.Position = _scene.Camera.Target + Vector3.Normalize(offset) * distance;
    }

    public NativeRenderStats Render(uint width, uint height, double frameTimeMs)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        var camera = _scene.Camera;
        var aspect = height == 0 ? 1f : width / (float)height;
        var view = Matrix4x4.CreateLookAt(camera.Position, camera.Target, camera.Up);
        var projection = camera.Orthographic
            ? Matrix4x4.CreateOrthographic(camera.OrthoHeight * aspect, camera.OrthoHeight, 0.05f, 200f)
            : Matrix4x4.CreatePerspectiveFieldOfView(
                Math.Clamp(camera.FieldOfViewDegrees, 1f, 179f) * MathF.PI / 180f, aspect, 0.05f, 200f);

        _gl.Viewport(0, 0, width, height);
        _gl.ClearColor(0.035f, 0.039f, 0.045f, 1f);
        _gl.Clear(ClearBufferMask.ColorBufferBit | ClearBufferMask.DepthBufferBit);
        _gl.Enable(EnableCap.DepthTest);
        _gl.DepthFunc(DepthFunction.Lequal);
        _gl.Disable(EnableCap.CullFace);
        _gl.UseProgram(_program);

        SetMatrix(_viewLocation, view);
        SetMatrix(_projectionLocation, projection);
        _gl.Uniform3(_cameraLocation, camera.Position);

        var shadowDirectional = _scene.Lights.FirstOrDefault(light => light.Kind == NativeLightKind.Directional);
        _shadowEnabled = shadowDirectional is not null;
        if (_shadowEnabled) RenderShadowPass(shadowDirectional!, width, height);
        _gl.UseProgram(_program);
        SetMatrix(_lightViewProjectionLocation, _lightViewProjection);
        _gl.ActiveTexture(TextureUnit.Texture0);
        _gl.BindTexture(TextureTarget.Texture2D, _shadowTexture);
        _gl.Uniform1(_shadowMapLocation, 0);
        _gl.Uniform1(_hasShadowLocation, _shadowEnabled ? 1 : 0);
        _gl.Uniform1(_lightCountLocation, Math.Min(_scene.Lights.Count, 8));
        for (var index = 0; index < Math.Min(_scene.Lights.Count, 8); index++)
        {
            var light = _scene.Lights[index];
            _gl.Uniform1(_lightKindLocations[index], (int)light.Kind);
            _gl.Uniform3(_lightPositionLocations[index], light.Position);
            _gl.Uniform3(_lightDirectionLocations[index], Vector3.Normalize(light.Direction));
            _gl.Uniform3(_lightColorLocations[index], light.Color * light.Intensity);
            _gl.Uniform1(_lightRangeLocations[index], light.Range);
            _gl.Uniform1(_lightInnerLocations[index], light.InnerCone);
            _gl.Uniform1(_lightOuterLocations[index], light.OuterCone);
        }
        _gl.Uniform3(_ambientLocation, new Vector3(0.16f, 0.17f, 0.18f));

        foreach (var mesh in _meshes)
        {
            _gl.Uniform1(_metallicLocation, mesh.Mesh.Metallic);
            _gl.Uniform1(_roughnessLocation, Math.Clamp(mesh.Mesh.Roughness, 0.04f, 1f));
            _gl.Uniform3(_emissiveLocation, mesh.Mesh.Emissive);
            mesh.Draw(_gl);
        }

        var drawCalls = _meshes.Count;
        var triangles = _scene.TriangleCount;
        var vertices = _scene.VertexCount;
        _frameTimes.Enqueue(frameTimeMs);
        while (_frameTimes.Count > 120) _frameTimes.Dequeue();
        var ordered = _frameTimes.OrderBy(value => value).ToArray();
        var p50 = ordered.Length == 0 ? 0 : ordered[ordered.Length / 2];
        var average = ordered.Length == 0 ? 0 : ordered.Average();
        var fps = average > 0 ? 1000 / average : 0;
        Stats = new NativeRenderStats(drawCalls, triangles, vertices,
            Math.Round(fps, 2), Math.Round(p50, 3), _frameTimes.Count);
        return Stats;
    }

    public byte[] CaptureRgba(uint width, uint height)
    {
        var pixels = new byte[width * height * 4];
        _gl.ReadPixels(0, 0, width, height, PixelFormat.Rgba, PixelType.UnsignedByte, pixels);
        var flipped = new byte[pixels.Length];
        var stride = (int)(width * 4);
        for (var y = 0; y < height; y++)
        {
            System.Buffer.BlockCopy(pixels, y * stride, flipped, (int)((height - 1 - y) * stride), stride);
        }
        return flipped;
    }

    public void SaveScreenshot(string path, uint width, uint height)
    {
        PngWriter.Write(path, width, height, CaptureRgba(width, height));
    }

    private void SetMatrix(int location, Matrix4x4 matrix)
    {
        var values = new[]
        {
            matrix.M11, matrix.M12, matrix.M13, matrix.M14,
            matrix.M21, matrix.M22, matrix.M23, matrix.M24,
            matrix.M31, matrix.M32, matrix.M33, matrix.M34,
            matrix.M41, matrix.M42, matrix.M43, matrix.M44,
        };
        unsafe
        {
            fixed (float* pointer = values) _gl.UniformMatrix4(location, 1, false, pointer);
        }
    }

    private void RenderShadowPass(NativeLight light, uint width, uint height)
    {
        var direction = Vector3.Normalize(light.Direction);
        var eye = _sceneCenter - direction * (_sceneRadius * 2.5f);
        var up = Math.Abs(Vector3.Dot(direction, Vector3.UnitY)) > 0.95f ? Vector3.UnitZ : Vector3.UnitY;
        var view = Matrix4x4.CreateLookAt(eye, _sceneCenter, up);
        var projection = Matrix4x4.CreateOrthographic(
            _sceneRadius * 1.5f, _sceneRadius * 1.5f, 0.01f, _sceneRadius * 5f);
        _lightViewProjection = view * projection;

        _gl.BindFramebuffer(FramebufferTarget.Framebuffer, _shadowFramebuffer);
        _gl.Viewport(0, 0, ShadowSize, ShadowSize);
        _gl.Clear(ClearBufferMask.DepthBufferBit);
        _gl.Enable(EnableCap.DepthTest);
        _gl.UseProgram(_shadowProgram);
        SetMatrix(_shadowLightViewProjectionLocation, _lightViewProjection);
        foreach (var mesh in _meshes) mesh.Draw(_gl);
        _gl.BindFramebuffer(FramebufferTarget.Framebuffer, 0);
        _gl.Viewport(0, 0, width, height);
    }

    private uint CreateShadowProgram()
    {
        var vertex = Compile(ShaderType.VertexShader, ShadowVertexShaderSource);
        var fragment = Compile(ShaderType.FragmentShader, ShadowFragmentShaderSource);
        var program = _gl.CreateProgram();
        _gl.AttachShader(program, vertex);
        _gl.AttachShader(program, fragment);
        _gl.LinkProgram(program);
        _gl.GetProgram(program, ProgramPropertyARB.LinkStatus, out var status);
        if (status == 0)
        {
            throw new NativePreviewException("GLR4003", $"Shadow shader link failed: {_gl.GetProgramInfoLog(program)}");
        }
        _gl.DeleteShader(vertex);
        _gl.DeleteShader(fragment);
        return program;
    }

    private unsafe (uint Framebuffer, uint Texture) CreateShadowResources()
    {
        var texture = _gl.GenTexture();
        _gl.BindTexture(TextureTarget.Texture2D, texture);
        _gl.TexImage2D(TextureTarget.Texture2D, 0, (int)InternalFormat.DepthComponent24,
            ShadowSize, ShadowSize, 0, PixelFormat.DepthComponent, PixelType.Float, null);
        _gl.TexParameter(TextureTarget.Texture2D, TextureParameterName.TextureMinFilter, (int)TextureMinFilter.Nearest);
        _gl.TexParameter(TextureTarget.Texture2D, TextureParameterName.TextureMagFilter, (int)TextureMagFilter.Nearest);
        _gl.TexParameter(TextureTarget.Texture2D, TextureParameterName.TextureWrapS, (int)TextureWrapMode.ClampToEdge);
        _gl.TexParameter(TextureTarget.Texture2D, TextureParameterName.TextureWrapT, (int)TextureWrapMode.ClampToEdge);
        var framebuffer = _gl.GenFramebuffer();
        _gl.BindFramebuffer(FramebufferTarget.Framebuffer, framebuffer);
        _gl.FramebufferTexture2D(FramebufferTarget.Framebuffer, FramebufferAttachment.DepthAttachment,
            TextureTarget.Texture2D, texture, 0);
        _gl.DrawBuffer(DrawBufferMode.None);
        _gl.ReadBuffer(ReadBufferMode.None);
        var status = _gl.CheckFramebufferStatus(FramebufferTarget.Framebuffer);
        if (status != (GLEnum)FramebufferStatus.Complete)
        {
            throw new NativePreviewException("GLR4003", $"Shadow framebuffer is incomplete: {status}");
        }
        _gl.BindFramebuffer(FramebufferTarget.Framebuffer, 0);
        return (framebuffer, texture);
    }

    private uint CreateProgram()
    {
        var vertex = Compile(ShaderType.VertexShader, VertexShaderSource);
        var fragment = Compile(ShaderType.FragmentShader, FragmentShaderSource);
        var program = _gl.CreateProgram();
        _gl.AttachShader(program, vertex);
        _gl.AttachShader(program, fragment);
        _gl.LinkProgram(program);
        _gl.GetProgram(program, ProgramPropertyARB.LinkStatus, out var status);
        if (status == 0)
        {
            throw new NativePreviewException("GLR4003", $"Shader link failed: {_gl.GetProgramInfoLog(program)}");
        }
        _gl.DeleteShader(vertex);
        _gl.DeleteShader(fragment);
        return program;
    }

    private uint Compile(ShaderType type, string source)
    {
        var shader = _gl.CreateShader(type);
        _gl.ShaderSource(shader, source);
        _gl.CompileShader(shader);
        _gl.GetShader(shader, ShaderParameterName.CompileStatus, out var status);
        if (status == 0)
        {
            throw new NativePreviewException("GLR4003", $"Shader compile failed: {_gl.GetShaderInfoLog(shader)}");
        }
        return shader;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        foreach (var mesh in _meshes) mesh.Dispose(_gl);
        _meshes.Clear();
        _gl.DeleteProgram(_program);
        _gl.DeleteProgram(_shadowProgram);
        _gl.DeleteFramebuffer(_shadowFramebuffer);
        _gl.DeleteTexture(_shadowTexture);
    }

    private sealed class MeshBinding
    {
        private readonly uint _vao;
        private readonly uint _vbo;
        private readonly uint _ebo;
        private readonly uint _indexCount;

        public unsafe MeshBinding(GL gl, NativeMesh mesh)
        {
            Mesh = mesh;
            var vertices = mesh.Positions.Length / 3;
            var stride = 10;
            var data = new float[vertices * stride];
            for (var index = 0; index < vertices; index++)
            {
                var offset = index * stride;
                data[offset] = mesh.Positions[index * 3];
                data[offset + 1] = mesh.Positions[index * 3 + 1];
                data[offset + 2] = mesh.Positions[index * 3 + 2];
                data[offset + 3] = mesh.Normals[index * 3];
                data[offset + 4] = mesh.Normals[index * 3 + 1];
                data[offset + 5] = mesh.Normals[index * 3 + 2];
                data[offset + 6] = mesh.BaseColor.X;
                data[offset + 7] = mesh.BaseColor.Y;
                data[offset + 8] = mesh.BaseColor.Z;
                data[offset + 9] = mesh.BaseColor.W;
            }
            _vao = gl.GenVertexArray();
            _vbo = gl.GenBuffer();
            _ebo = gl.GenBuffer();
            _indexCount = (uint)mesh.Indices.Length;
            gl.BindVertexArray(_vao);
            gl.BindBuffer(BufferTargetARB.ArrayBuffer, _vbo);
            unsafe
            {
                fixed (float* pointer = data)
                {
                    gl.BufferData(BufferTargetARB.ArrayBuffer, (nuint)(data.Length * sizeof(float)),
                        pointer, BufferUsageARB.StaticDraw);
                }
            }
            gl.BindBuffer(BufferTargetARB.ElementArrayBuffer, _ebo);
            unsafe
            {
                fixed (uint* pointer = mesh.Indices)
                {
                    gl.BufferData(BufferTargetARB.ElementArrayBuffer, (nuint)(mesh.Indices.Length * sizeof(uint)),
                        pointer, BufferUsageARB.StaticDraw);
                }
            }
            var vertexStride = (uint)(stride * sizeof(float));
            gl.EnableVertexAttribArray(0);
            gl.VertexAttribPointer(0, 3, VertexAttribPointerType.Float, false, vertexStride, 0);
            gl.EnableVertexAttribArray(1);
            gl.VertexAttribPointer(1, 3, VertexAttribPointerType.Float, false, vertexStride,
                (void*)(3 * sizeof(float)));
            gl.EnableVertexAttribArray(2);
            gl.VertexAttribPointer(2, 4, VertexAttribPointerType.Float, false, vertexStride,
                (void*)(6 * sizeof(float)));
            gl.BindVertexArray(0);
        }

        public NativeMesh Mesh { get; }

        public unsafe void Draw(GL gl)
        {
            gl.BindVertexArray(_vao);
            gl.DrawElements(PrimitiveType.Triangles, _indexCount, DrawElementsType.UnsignedInt, null);
        }

        public void Dispose(GL gl)
        {
            gl.DeleteVertexArray(_vao);
            gl.DeleteBuffer(_vbo);
            gl.DeleteBuffer(_ebo);
        }
    }

    private const string ShadowVertexShaderSource = """
        #version 330 core
        layout(location = 0) in vec3 aPosition;
        uniform mat4 uLightViewProjection;
        void main()
        {
            gl_Position = uLightViewProjection * vec4(aPosition, 1.0);
        }
        """;

    private const string ShadowFragmentShaderSource = """
        #version 330 core
        void main() { }
        """;

    private const string VertexShaderSource = """
        #version 330 core
        layout(location = 0) in vec3 aPosition;
        layout(location = 1) in vec3 aNormal;
        layout(location = 2) in vec4 aColor;
        uniform mat4 uView;
        uniform mat4 uProjection;
        out vec3 vNormal;
        out vec3 vWorld;
        out vec4 vColor;
        void main()
        {
            vWorld = aPosition;
            vNormal = aNormal;
            vColor = aColor;
            gl_Position = uProjection * uView * vec4(aPosition, 1.0);
        }
        """;

    private const string FragmentShaderSource = """
        #version 330 core
        in vec3 vNormal;
        in vec3 vWorld;
        in vec4 vColor;
        uniform vec3 uCamera;
        uniform vec3 uAmbient;
        uniform vec3 uEmissive;
        uniform float uMetallic;
        uniform float uRoughness;
        uniform int uHasShadow;
        uniform mat4 uLightViewProjection;
        uniform sampler2D uShadowMap;
        uniform int uLightCount;
        uniform int uLightKind[8];
        uniform vec3 uLightPosition[8];
        uniform vec3 uLightDirection[8];
        uniform vec3 uLightColor[8];
        uniform float uLightRange[8];
        uniform float uLightInner[8];
        uniform float uLightOuter[8];
        out vec4 fragmentColor;

        float shadowFactor(vec3 world)
        {
            vec4 lightPosition = uLightViewProjection * vec4(world, 1.0);
            vec3 projected = lightPosition.xyz / lightPosition.w * 0.5 + 0.5;
            if (projected.z > 1.0) return 1.0;
            float bias = max(0.0015 * (1.0 - dot(normalize(vNormal), normalize(uLightDirection[0]))), 0.0005);
            vec2 texel = 1.0 / vec2(textureSize(uShadowMap, 0));
            float visibility = 0.0;
            for (int x = -1; x <= 1; x++)
            {
                for (int y = -1; y <= 1; y++)
                {
                    float depth = texture(uShadowMap, projected.xy + vec2(x, y) * texel).r;
                    visibility += (projected.z - bias > depth) ? 0.0 : 1.0;
                }
            }
            return visibility / 9.0;
        }

        void main()
        {
            vec3 normal = normalize(vNormal);
            vec3 view = normalize(uCamera - vWorld);
            vec3 direct = vec3(0.0);
            for (int index = 0; index < uLightCount; index++)
            {
                vec3 lightDirection;
                float attenuation = 1.0;
                float visibility = 1.0;
                if (uLightKind[index] == 0)
                {
                    lightDirection = normalize(-uLightDirection[index]);
                    if (index == 0 && uHasShadow == 1) visibility = shadowFactor(vWorld);
                }
                else
                {
                    vec3 toLight = uLightPosition[index] - vWorld;
                    float distance = max(length(toLight), 0.0001);
                    lightDirection = toLight / distance;
                    attenuation = pow(clamp(1.0 - distance / max(uLightRange[index], 0.001), 0.0, 1.0), 2.0);
                    if (uLightKind[index] == 2)
                    {
                        float spot = dot(-lightDirection, normalize(uLightDirection[index]));
                        attenuation *= smoothstep(cos(uLightOuter[index]), cos(uLightInner[index]), spot);
                    }
                }
                float diffuse = max(dot(normal, lightDirection), 0.0);
                vec3 halfVector = normalize(lightDirection + view);
                float specular = pow(max(dot(normal, halfVector), 0.0),
                    mix(8.0, 128.0, 1.0 - uRoughness)) * (1.0 - uRoughness);
                direct += uLightColor[index] * (diffuse + specular * (0.25 + 0.5 * uMetallic))
                    * attenuation * visibility;
            }
            vec3 color = vColor.rgb * (uAmbient + direct) + uEmissive;
            fragmentColor = vec4(color, vColor.a);
        }
        """;
}

public sealed class NativePreviewException : Exception
{
    public NativePreviewException(string code, string message, Exception? innerException = null)
        : base(message, innerException)
    {
        Code = code;
    }

    public string Code { get; }
}