# Prints the memory of a running Espalier: the app and every process it started.
# -Root <pid> measures only that espalier.exe and its tree (when several copies run).
param([int]$Root)
$all = Get-CimInstance Win32_Process
$ids = @(if ($Root) { $Root } else { $all | Where-Object Name -eq 'espalier.exe' | ForEach-Object ProcessId })
if (-not $ids) { throw 'Espalier is not running.' }
do {
    $children = @($all | Where-Object { $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId } | ForEach-Object ProcessId)
    $ids += $children
} while ($children)
$rows = Get-CimInstance Win32_PerfRawData_PerfProc_Process | Where-Object { $ids -contains $_.IDProcess }
$mb = { param($field) [math]::Round(($rows | Measure-Object $field -Sum).Sum / 1MB) }
"processes: $($rows.Count)"
"private working set MB (what Task Manager shows): $(& $mb WorkingSetPrivate)"
"private bytes MB (committed): $(& $mb PrivateBytes)"
