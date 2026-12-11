// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor;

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

    public void Execute(IEditorCommand command)
    {
        ArgumentNullException.ThrowIfNull(command);
        var document = _store.RequireDocument();
        command.Execute(document);
        _undo.Add(command);
        if (_undo.Count > Capacity) _undo.RemoveAt(0);
        _redo.Clear();
        Changed?.Invoke(this, EventArgs.Empty);
    }

    public bool Undo()
    {
        if (_undo.Count == 0) return false;
        var document = _store.RequireDocument();
        var command = _undo[^1];
        _undo.RemoveAt(_undo.Count - 1);
        command.Undo(document);
        _redo.Add(command);
        Changed?.Invoke(this, EventArgs.Empty);
        return true;
    }

    public bool Redo()
    {
        if (_redo.Count == 0) return false;
        var document = _store.RequireDocument();
        var command = _redo[^1];
        _redo.RemoveAt(_redo.Count - 1);
        command.Execute(document);
        _undo.Add(command);
        Changed?.Invoke(this, EventArgs.Empty);
        return true;
    }
}