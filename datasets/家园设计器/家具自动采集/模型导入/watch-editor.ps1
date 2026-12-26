# Only monitor the resource browser used for this run. A responsive browser may be downloading.
param([Parameter(Mandatory)][int]$EditorId)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..\编辑器\mydata')).Path
$exe = (Resolve-Path -LiteralPath (Join-Path $root 'EditorTool\QSeasunEditor\QSeasunEditorX64.exe')).Path
$lease = Join-Path $PSScriptRoot "editor-$EditorId.watch"
$log = Join-Path $PSScriptRoot 'editor-watch.log'
function Write-ObserverLog([string]$s) { Add-Content -LiteralPath $log -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $s" -Encoding utf8 }
$proc = Get-Process -Id $EditorId
if ($proc.Path -ne $exe) {throw 'Unexpected editor process'}
$timer = [Diagnostics.Stopwatch]::new()
Write-ObserverLog "watching $EditorId, monitor $PID"
while ((Test-Path -LiteralPath $lease) -and ((Get-Date) - (Get-Item -LiteralPath $lease).LastWriteTime).TotalMinutes -lt 25) {
    $proc.Refresh()
    if ($proc.HasExited) {break}
    if ($proc.Responding) {
        if ($timer.IsRunning) {Write-ObserverLog "responsive again $($proc.Id)"}
        $timer.Reset()
    } elseif (!$timer.IsRunning) {
        Write-ObserverLog "unresponsive $($proc.Id)"
        $timer.Start()
    } elseif ($timer.Elapsed.TotalSeconds -ge 60) {
        $proc.Refresh()
        if (!$proc.HasExited -and $proc.Path -eq $exe -and !$proc.Responding -and (Test-Path -LiteralPath $lease)) {
            Write-ObserverLog "restarting $($proc.Id) after $([int]$timer.Elapsed.TotalSeconds) seconds unresponsive"
            Stop-Process -InputObject $proc -Force
            if (!$proc.WaitForExit(12000)) {throw 'Editor still running'}
            Start-Sleep -Seconds 2
            if (Get-Process -Name QSeasunEditorX64 -ErrorAction SilentlyContinue) {break}
            $proc = Start-Process -FilePath $exe -WorkingDirectory $root -WindowStyle Normal -PassThru
            Write-ObserverLog "restarted $($proc.Id)"
            $timer.Reset()
        }
    }
    Start-Sleep -Seconds 3
}
Write-ObserverLog "monitor ended $PID"
