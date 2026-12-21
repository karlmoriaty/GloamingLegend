// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Security.Cryptography;
using System.Text;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor;

public sealed record CommandAuditEntry(
    string CommandId,
    string Title,
    string BeforeHash,
    string AfterHash);

public interface IEditorCommand
{
    string Id { get; }
    string Title { get; }
    void Execute(SceneDocument document);
    void Undo(SceneDocument document);
}

public sealed class EditorCommandBus
{
    public const int Capacity = 100;

    private readonly SceneDocumentStore _store;
    private readonly List<IEditorCommand> _undo = [];
    private readonly List<IEditorCommand> _redo = [];

    public EditorCommandBus(SceneDocumentStore store)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
    }

    public int UndoCount => _undo.Count;

    public int RedoCount => _redo.Count;

    public event EventHandler? Changed;

    public event EventHandler<CommandAuditEntry>? Audit;

    public void Execute(IEditorCommand command)
    {
        ArgumentNullException.ThrowIfNull(command);
        var document = _store.RequireDocument();
        var beforeHash = HashDocument(document);
        command.Execute(document);
        string afterHash;
        try
        {
            afterHash = HashDocument(document);
        }
        catch
        {
            command.Undo(document);
            throw;
        }
        _undo.Add(command);
        if (_undo.Count > Capacity) _undo.RemoveAt(0);
        _redo.Clear();
        Changed?.Invoke(this, EventArgs.Empty);
        Audit?.Invoke(this, new CommandAuditEntry(command.Id, command.Title, beforeHash, afterHash));
    }

    public bool Undo()
    {
        if (_undo.Count == 0) return false;
        var document = _store.RequireDocument();
        var beforeHash = HashDocument(document);
        var command = _undo[^1];
        _undo.RemoveAt(_undo.Count - 1);
        command.Undo(document);
        _redo.Add(command);
        Changed?.Invoke(this, EventArgs.Empty);
        Audit?.Invoke(this, new CommandAuditEntry(command.Id, command.Title, beforeHash, HashDocument(document)));
        return true;
    }

    public bool Redo()
    {
        if (_redo.Count == 0) return false;
        var document = _store.RequireDocument();
        var beforeHash = HashDocument(document);
        var command = _redo[^1];
        _redo.RemoveAt(_redo.Count - 1);
        command.Execute(document);
        _undo.Add(command);
        Changed?.Invoke(this, EventArgs.Empty);
        Audit?.Invoke(this, new CommandAuditEntry(command.Id, command.Title, beforeHash, HashDocument(document)));
        return true;
    }

    private static string HashDocument(SceneDocument document)
    {
        var json = SceneJsonSerializer.Serialize(document);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(json))).ToLowerInvariant();
    }
}