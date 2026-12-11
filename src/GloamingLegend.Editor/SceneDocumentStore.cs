// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor;

public sealed class SceneDocumentStore
{
    public SceneDocument? Document { get; private set; }

    public event EventHandler? Changed;

    public void Load(SceneDocument document)
    {
        Document = document ?? throw new ArgumentNullException(nameof(document));
        Changed?.Invoke(this, EventArgs.Empty);
    }

    public SceneDocument RequireDocument()
    {
        return Document ?? throw new InvalidOperationException("No scene document is loaded.");
    }

    public SceneNode? FindNode(string nodeId)
    {
        return Document?.Nodes.FirstOrDefault(node => string.Equals(node.Id, nodeId, StringComparison.Ordinal));
    }

    public Material? FindMaterial(string materialId)
    {
        return Document?.Materials.FirstOrDefault(material => string.Equals(material.Id, materialId, StringComparison.Ordinal));
    }
}