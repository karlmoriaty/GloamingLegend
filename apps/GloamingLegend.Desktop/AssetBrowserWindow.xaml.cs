// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using GloamingLegend.Assets;

namespace GloamingLegend.Desktop;

public partial class AssetBrowserWindow : Window
{
    private readonly AssetLibrary _library;
    private readonly Dictionary<string, string> _textureSummaries = new(StringComparer.OrdinalIgnoreCase);

    public AssetBrowserWindow(string libraryRoot)
    {
        _library = new AssetLibrary(libraryRoot);
        InitializeComponent();
        Refresh();
    }

    private void Refresh()
    {
        _textureSummaries.Clear();
        AssetList.Items.Clear();
        foreach (var asset in _library.Load())
        {
            AssetList.Items.Add(new ListBoxItem
            {
                Content = $"{asset.Name}  ·  {asset.Kind}  ·  {asset.Size} bytes",
                Tag = asset,
            });
        }
        DetailTitle.Text = AssetList.Items.Count == 0 ? "还没有资产" : "选择资产";
        DetailMeta.Text = $"库：{_library.RootDirectory}";
        DetailPath.Text = string.Empty;
    }

    private void OnAssetSelected(object sender, SelectionChangedEventArgs e)
    {
        if (AssetList.SelectedItem is not ListBoxItem { Tag: AssetRecord asset }) return;
        DetailTitle.Text = asset.Name;
        DetailMeta.Text =
            $"GUID {asset.Id}  ·  {asset.Kind}  ·  {asset.Size} bytes  ·  {asset.ImportedAt:O}\n" +
            $"{VariantSummary(asset)}\n{TextureSummary(asset)}";
        DetailPath.Text = asset.RelativePath;
    }

    private void OnImportClicked(object sender, RoutedEventArgs e)
    {
        var dialog = new Microsoft.Win32.OpenFileDialog
        {
            Multiselect = true,
            Filter = "glTF/GLB (*.glb;*.gltf)|*.glb;*.gltf",
        };
        if (dialog.ShowDialog(this) != true) return;
        try
        {
            var imported = _library.Import(dialog.FileNames);
            Refresh();
            DetailTitle.Text = $"已导入 {imported.Count} 个资产";
        }
        catch (AssetException exception)
        {
            MessageBox.Show(this, exception.Message, exception.Code, MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void OnRefreshClicked(object sender, RoutedEventArgs e) => Refresh();

    private string TextureSummary(AssetRecord asset)
    {
        var key = $"{asset.Id}:{asset.Size}";
        if (_textureSummaries.TryGetValue(key, out var cached)) return cached;
        var tool = AssetLibrary.FindRepositoryTool(_library.RootDirectory, "asset-textures.mjs");
        string summary;
        if (tool is null)
        {
            summary = "纹理：检查不可用（工具缺失）";
        }
        else
        {
            var result = AssetTextureInspector.Inspect(_library, asset.Id, tool);
            summary = result is { Skipped: false, Report: not null }
                ? $"纹理：{result.Report.Count} · {result.Report.TotalBytes / 1024.0:0.#} KiB · 告警 {result.Report.WarningCount}"
                : $"纹理：检查跳过（{result.Error}）";
        }
        _textureSummaries[key] = summary;
        return summary;
    }

    private static string VariantSummary(AssetRecord asset)
    {
        if (asset.Variants is not { Count: > 0 }) return "变体：原始（尚未优化）";
        var variants = asset.Variants.Select(variant =>
        {
            var share = asset.Size > 0 ? variant.Size * 100d / asset.Size : 100d;
            return $"{variant.Profile} {variant.Size} bytes（原始 {share:0.#}%）";
        });
        return $"变体：{string.Join("  ·  ", variants)}";
    }

    private void OnOptimizeClicked(object sender, RoutedEventArgs e)
    {
        if (AssetList.SelectedItem is not ListBoxItem { Tag: AssetRecord asset }) return;
        var tool = AssetLibrary.FindRepositoryTool(_library.RootDirectory);
        if (tool is null)
        {
            MessageBox.Show(this, "tools/asset-optimize.mjs was not found.", "优化跳过",
                MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }
        var result = AssetOptimizer.Optimize(_library, asset.Id, "web", false, tool);
        if (result.Skipped)
        {
            MessageBox.Show(this, $"SKIPPED: {result.Error}", "优化跳过",
                MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }
        MessageBox.Show(this, $"Bytes: {result.BeforeBytes} -> {result.AfterBytes}\nVariant: web",
            "优化完成", MessageBoxButton.OK, MessageBoxImage.Information);
        Refresh();
    }

    private void OnCloseClicked(object sender, RoutedEventArgs e) => Close();

    private void OnTitleBarMouseDown(object sender, MouseButtonEventArgs e)
    {
        if (e.ChangedButton == MouseButton.Left) DragMove();
    }
}