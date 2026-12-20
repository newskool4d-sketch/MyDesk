# Optional Claude Code statusLine command. Only numeric quota fields leave this process.
param([switch]$Silent)
$ErrorActionPreference = 'Stop'
try {
    $eventData = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $snapshot = [ordered]@{
        updated = $now
        shortUsed = $null
        shortReset = $null
        weekUsed = $null
        weekReset = $null
    }
    $lines = @()
    foreach ($spec in @(
        @{ Name = 'five_hour'; Prefix = 'short'; Title = '5h' }
        @{ Name = 'seven_day'; Prefix = 'week'; Title = '7d' }
    )) {
        $window = $eventData.rate_limits.($spec.Name)
        $used = $window.used_percentage
        $reset = $window.resets_at
        if (-not ($used -is [int] -or $used -is [long] -or $used -is [double] -or $used -is [decimal])) { continue }
        $undated = $spec.Prefix -eq 'short' -and $null -eq $reset -and $window.PSObject.Properties.Name -contains 'resets_at'
        if (-not $undated -and (-not ($reset -is [int] -or $reset -is [long]) -or $reset -le $now -or $reset -gt 253402300799)) { continue }
        if ($used -lt 0 -or $used -gt 100 -or [double]::IsNaN($used)) { continue }
        $snapshot[$spec.Prefix + 'Used'] = $used
        $snapshot[$spec.Prefix + 'Reset'] = $reset
        $lines += ('{0} {1:0.#}% left' -f $spec.Title, (100 - $used))
    }
    # An initial session update can omit all limits. Leave the last measured
    # snapshot untouched; MyDesk expires each window using its own reset time.
    if (-not $lines.Count) {
        if (-not $Silent) { 'Claude Code' }
        return
    }
    $folder = Join-Path $env:LOCALAPPDATA 'MyDesk'
    [void][System.IO.Directory]::CreateDirectory($folder)
    $path = Join-Path $folder 'claude-limits.json'
    $tmp = $path + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
    try {
        [System.IO.File]::WriteAllText($tmp, ($snapshot | ConvertTo-Json -Compress), [System.Text.UTF8Encoding]::new($false))
        if ([System.IO.File]::Exists($path)) {
            [System.IO.File]::Replace($tmp, $path, [NullString]::Value)
        } else {
            [System.IO.File]::Move($tmp, $path)
        }
    } finally {
        if ([System.IO.File]::Exists($tmp)) { [System.IO.File]::Delete($tmp) }
    }
    if (-not $Silent) { $lines -join ' | ' }
} catch {
    # Never echo statusLine input, paths or parser errors into the status bar.
    if (-not $Silent) { 'Claude Code' }
}
