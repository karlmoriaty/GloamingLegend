// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
namespace GloamingLegend.Designer;

public sealed class DesignerWriteException : Exception
{
    public DesignerWriteException(string code, string message, Exception? innerException = null)
        : base(message, innerException)
    {
        Code = code;
    }

    public string Code { get; }
}

public sealed record DesignerWriteResult(
    string FilePath,
    string Hash,
    string? SnapshotPath,
    int NodeCount,
    int MaterialCount);

public sealed record DesignerWriterOptions
{
    public string? SnapshotDirectory { get; init; }
    public bool AllowCreate { get; init; }
}