// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Windows;
using System.Windows.Input;
using GloamingLegend.Editor;

namespace GloamingLegend.Desktop;

public partial class CommandPaletteWindow : Window
{
    private readonly CommandRegistry _registry;

    public CommandPaletteWindow(CommandRegistry registry)
    {
        _registry = registry;
        InitializeComponent();
        Loaded += (_, _) =>
        {
            SearchBox.Focus();
            Refresh(string.Empty);
        };
    }

    public EditorCommandDescriptor? Selected { get; private set; }

    private void Refresh(string query)
    {
        Results.ItemsSource = _registry.Search(query);
        if (Results.Items.Count > 0) Results.SelectedIndex = 0;
    }

    private void OnSearchChanged(object sender, System.Windows.Controls.TextChangedEventArgs e)
    {
        Refresh(SearchBox.Text);
    }

    private void OnKeyDown(object sender, KeyEventArgs e)
    {
        switch (e.Key)
        {
            case Key.Escape:
                Close();
                e.Handled = true;
                break;
            case Key.Enter:
                Accept();
                e.Handled = true;
                break;
            case Key.Down:
                MoveSelection(1);
                e.Handled = true;
                break;
            case Key.Up:
                MoveSelection(-1);
                e.Handled = true;
                break;
        }
    }

    private void MoveSelection(int delta)
    {
        if (Results.Items.Count == 0) return;
        var next = Math.Clamp(Results.SelectedIndex + delta, 0, Results.Items.Count - 1);
        Results.SelectedIndex = next;
        Results.ScrollIntoView(Results.SelectedItem);
    }

    private void OnResultDoubleClick(object sender, MouseButtonEventArgs e) => Accept();

    private void Accept()
    {
        if (Results.SelectedItem is not EditorCommandDescriptor descriptor) return;
        Selected = descriptor;
        DialogResult = true;
    }
}