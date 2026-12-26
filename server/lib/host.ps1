# Compiles the helper in memory and hands control to it. It reads JSON lines from standard input until that closes.
$ErrorActionPreference = 'Stop'
try {
    $server = Split-Path -Parent $PSScriptRoot
    Add-Type -Path (Join-Path $PSScriptRoot 'host.cs'), (Join-Path $server 'native.cs') -ReferencedAssemblies System, System.Core, System.Xml, System.Web.Extensions
    [DestructWar.Ops]::Register()
} catch {
    [Console]::Out.WriteLine((@{ fatal = $_.Exception.Message } | ConvertTo-Json -Compress))
    exit 1
}
[DestructWar.Host]::Run()
