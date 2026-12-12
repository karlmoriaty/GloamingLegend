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

    public AssetBrowserWindow(string libraryRoot)
    {
        _library = new AssetLibrary(libraryRoot);
        InitializeComponent();
        Refresh();
    }

    private void Refresh()
    {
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
        DetailMeta.Text = $"GUID {asset.Id}  ·  {asset.Kind}  ·  {asset.Size} bytes  ·  {asset.ImportedAt:O}";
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

    private void OnCloseClicked(object sender, RoutedEventArgs e) => Close();

    private void OnTitleBarMouseDown(object sender, MouseButtonEventArgs e)
    {
        if (e.ChangedButton == MouseButton.Left) DragMove();
    }
}