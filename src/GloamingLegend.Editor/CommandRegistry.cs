// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
namespace GloamingLegend.Editor;

public sealed record EditorCommandDescriptor(string Id, string Title, string? Shortcut = null);

public sealed class CommandRegistry
{
    private readonly List<EditorCommandDescriptor> _commands = [];

    public IReadOnlyList<EditorCommandDescriptor> Commands => _commands;

    public void Register(EditorCommandDescriptor descriptor)
    {
        ArgumentNullException.ThrowIfNull(descriptor);
        if (_commands.Any(command => string.Equals(command.Id, descriptor.Id, StringComparison.Ordinal)))
        {
            throw new InvalidOperationException($"Command '{descriptor.Id}' is already registered.");
        }
        _commands.Add(descriptor);
    }

    public IReadOnlyList<EditorCommandDescriptor> Search(string? query)
    {
        var text = query?.Trim() ?? string.Empty;
        var matches = text.Length == 0
            ? _commands
            : _commands.Where(command =>
                command.Title.Contains(text, StringComparison.OrdinalIgnoreCase)
                || command.Id.Contains(text, StringComparison.OrdinalIgnoreCase)
                || (command.Shortcut?.Contains(text, StringComparison.OrdinalIgnoreCase) ?? false)).ToList();
        return matches.OrderBy(command => command.Title, StringComparer.Ordinal).ToList();
    }
}