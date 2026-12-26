# Watch only the temporary QModelEditor job, never other editor or game processes.
param([Parameter(Mandatory)][int]$JobId)
$ErrorActionPreference='Stop'
$exe=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..\编辑器\mydata\EditorTool\QModelEditor\QModelEditorX64.exe')).Path
$dir=Split-Path -Parent $exe
$stage=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..\.measure-runtime')).Path
$lease=Join-Path $stage 'measure-once'
$events=Join-Path $stage 'events.log'
$log=Join-Path $stage 'watch.log'
$job=Get-Process -Id $JobId
if($job.Path -ne $exe){throw 'Unexpected job process'}
function Write-SessionStatus([string]$s){Add-Content -LiteralPath $log -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $s"}
$timer=[Diagnostics.Stopwatch]::new()
Write-SessionStatus "monitor $PID for $JobId"
$tries=0
while((Test-Path -LiteralPath $lease) -and ((Get-Date)-(Get-Item -LiteralPath $lease).LastWriteTime).TotalMinutes -lt 45){
    $job.Refresh()
    if ($job.HasExited){Write-SessionStatus 'process ended'; break}
    if($job.Responding){$timer.Reset()}
    elseif(!$timer.IsRunning){$timer.Start();Write-SessionStatus "not responding $($job.Id)"}
    elseif($timer.Elapsed.TotalSeconds -ge 60 -and ((Get-Date)-(Get-Item -LiteralPath $events).LastWriteTime).TotalSeconds -ge 60){
        $job.Refresh()
        if(!$job.HasExited -and $job.Path -eq $exe -and !$job.Responding -and (Test-Path -LiteralPath $lease)){
            if($tries -ge 3){Write-SessionStatus 'retry limit';break}
            Write-SessionStatus "restart after 60s $($job.Id)"
            Stop-Process -InputObject $job -Force
            if(!$job.WaitForExit(12000)){throw 'still running'}
            Start-Sleep -Seconds 2
            if(Get-Process -Name QModelEditorX64 -ErrorAction SilentlyContinue){break}
            if(!(Test-Path -LiteralPath "$stage\ready.tsv")){
                Copy-Item -LiteralPath "$stage\resume.tsv" -Destination "$stage\ready.tsv"
            }
            $job=Start-Process -FilePath $exe -WorkingDirectory $dir -WindowStyle Hidden -PassThru
            Write-SessionStatus "resumed $($job.Id)"
            $tries++
            $timer.Reset()
        }
    }
    Start-Sleep -Seconds 3
}
Write-SessionStatus "end $PID"
