// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using GloamingLegend.Safety;

namespace GloamingLegend.Desktop;

public partial class SnapshotWindow : Window
{
    private readonly SnapshotStore _store;

    public SnapshotWindow(string scenePath, string? rootDirectory = null)
    {
        _store = new SnapshotStore(scenePath, rootDirectory);
        InitializeComponent();
        Refresh();
    }

    public bool Restored { get; private set; }

    private void Refresh()
    {
        SnapshotList.Items.Clear();
        foreach (var snapshot in _store.List())
        {
            SnapshotList.Items.Add(new ListBoxItem
            {
                Content = $"{snapshot.CreatedAt:MM-dd HH:mm}  ·  {snapshot.Reason}  ·  {snapshot.Files.Count} files",
                Tag = snapshot,
            });
        }
        DetailTitle.Text = SnapshotList.Items.Count == 0 ? "暂无快照" : "选择一个快照";
        DetailMeta.Text = string.Empty;
        DetailFiles.Text = string.Empty;
    }

    private void OnSnapshotSelected(object sender, SelectionChangedEventArgs e)
    {
        if (SnapshotList.SelectedItem is not ListBoxItem { Tag: SnapshotInfo snapshot }) return;
        DetailTitle.Text = snapshot.Id;
        DetailMeta.Text = $"原因 {snapshot.Reason} · {snapshot.CreatedAt:O} · {snapshot.TotalBytes} bytes";
        DetailFiles.Text = "变更文件\n" + string.Join("\n",
            snapshot.Files.Select(file => $"{file.Name}  {file.Sha256[..12]}…  {file.Size} bytes"));
    }

    private void OnCreateClicked(object sender, RoutedEventArgs e)
    {
        try
        {
            var snapshot = _store.Create(SnapshotReason.Manual);
            Refresh();
            DetailTitle.Text = $"已创建 {snapshot.Id}";
        }
        catch (SnapshotException exception)
        {
            MessageBox.Show(this, exception.Message, exception.Code, MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void OnRestoreClicked(object sender, RoutedEventArgs e)
    {
        if (SnapshotList.SelectedItem is not ListBoxItem { Tag: SnapshotInfo snapshot }) return;
        var answer = MessageBox.Show(this,
            $"将覆盖当前未保存更改，但会先为当前状态创建快照。\n\n恢复 {snapshot.Id}？",
            "恢复快照", MessageBoxButton.YesNo, MessageBoxImage.Warning);
        if (answer != MessageBoxResult.Yes) return;
        try
        {
            var result = _store.Restore(snapshot.Id);
            Restored = true;
            MessageBox.Show(this,
                $"已恢复 {result.Restored.Id}\n恢复前快照：{result.PreRestoreSnapshot?.Id}",
                "快照已恢复", MessageBoxButton.OK, MessageBoxImage.Information);
            Refresh();
        }
        catch (SnapshotException exception)
        {
            MessageBox.Show(this, exception.Message, exception.Code, MessageBoxButton.OK, MessageBoxImage.Error);
        }
    }

    private void OnCloseClicked(object sender, RoutedEventArgs e) => Close();

    private void OnTitleBarMouseDown(object sender, MouseButtonEventArgs e)
    {
        if (e.ChangedButton == MouseButton.Left) DragMove();
    }
}