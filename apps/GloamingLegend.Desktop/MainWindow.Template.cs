// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Diagnostics;
using System.IO;
using System.Windows;
using Microsoft.Win32;

namespace GloamingLegend.Desktop;

public partial class MainWindow
{
    private void OnCreateFromTemplate(object sender, RoutedEventArgs e)
    {
        var templatesRoot = FindTemplatesRoot();
        if (templatesRoot is null)
        {
            SetStatus("未找到 templates 目录", true);
            return;
        }
        var open = new OpenFileDialog
        {
            InitialDirectory = templatesRoot,
            Filter = "场景模板 (*.scene.json)|*.scene.json",
            Title = "选择模板",
        };
        if (open.ShowDialog(this) != true) return;
        var save = new SaveFileDialog
        {
            InitialDirectory = Path.GetDirectoryName(_options.ScenePath),
            FileName = Path.GetFileName(open.FileName),
            Filter = "场景 JSON (*.scene.json)|*.scene.json",
            Title = "保存新场景",
        };
        if (save.ShowDialog(this) != true) return;
        var target = save.FileName;
        if (File.Exists(target)
            && MessageBox.Show(this, $"{target} 已存在，覆盖？", "模板新建",
                MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes)
        {
            return;
        }
        try
        {
            File.Copy(open.FileName, target, overwrite: true);
            LaunchTemplateScene(target);
            SetStatus($"已从模板新建：{target}", false);
        }
        catch (Exception exception)
        {
            SetStatus(exception.Message, true);
        }
    }

    private void LaunchTemplateScene(string target)
    {
        var executable = Environment.ProcessPath;
        if (executable is null) return;
        var stem = Path.GetFileNameWithoutExtension(Path.GetFileNameWithoutExtension(target));
        var previewDirectory = Path.Combine(Path.GetTempPath(), "GloamingLegend", "templates");
        Directory.CreateDirectory(previewDirectory);
        var output = Path.Combine(previewDirectory, stem + ".glb");
        var model = Path.Combine(previewDirectory, stem + ".model.json");
        var arguments = $"--scene \"{target}\" --cli \"{_options.CliDllPath}\" "
            + $"--viewer \"{_options.ViewerSourcePath}\" --output \"{output}\" --model-output \"{model}\"";
        Process.Start(new ProcessStartInfo(executable, arguments) { UseShellExecute = false });
    }

    private static string? FindTemplatesRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, "templates", "index.json");
            if (File.Exists(candidate)) return Path.GetDirectoryName(candidate);
            directory = directory.Parent;
        }
        return null;
    }
}