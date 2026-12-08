// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text;
using GloamingLegend.Cli;

var utf8 = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false);
try
{
    Console.OutputEncoding = utf8;
}
catch (IOException)
{
    // No console handle (detached host); redirected writers below are still UTF-8.
}

var standardOutput = Console.IsOutputRedirected
    ? new StreamWriter(Console.OpenStandardOutput(), utf8) { AutoFlush = true }
    : Console.Out;
var standardError = Console.IsErrorRedirected
    ? new StreamWriter(Console.OpenStandardError(), utf8) { AutoFlush = true }
    : Console.Error;

return GloamingCli.Run(args, standardOutput, standardError);
