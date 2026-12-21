[CmdletBinding()]
param([switch]$Fetch,[switch]$MacOnly,[switch]$WindowsOnly)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
Set-Location -LiteralPath $PSScriptRoot
if($MacOnly -and $WindowsOnly){throw 'Choose one target switch or neither'}
$version=(Get-Content -LiteralPath 'wireless\package.json' -Raw -Encoding UTF8 | ConvertFrom-Json).version
if($version -notmatch '^\d+\.\d+\.\d+$'){throw 'Invalid release version in wireless/package.json'}
$runtime=Join-Path $PSScriptRoot 'obj\runtimes-030'
$targets=@()
if(!$MacOnly){$targets+='win-x64'}
if(!$WindowsOnly){$targets+=@('darwin-arm64','darwin-x64')}
if($Fetch){
    $ProgressPreference='SilentlyContinue'
    New-Item -ItemType Directory -Path $runtime -Force|Out-Null
    & npm --prefix .\wireless ci --ignore-scripts --no-audit --no-fund
    if($LASTEXITCODE){throw 'npm ci failed'}
    foreach($target in $targets){
        $suffix=if($target -eq 'win-x64'){'zip'}else{'tar.gz'}
        $name="node-v24.24.0-$target.$suffix"
        $archive=Join-Path $runtime $name
        if(!(Test-Path -LiteralPath $archive)){Invoke-WebRequest -Uri "https://nodejs.org/dist/v24.24.0/$name" -OutFile $archive}
    }
}
# package.cjs verifies the pinned digest before extracting any runtime files.
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$dist=Join-Path $PSScriptRoot 'dist'
New-Item -ItemType Directory -Path $dist -Force|Out-Null
foreach($target in $targets){
    if($target -eq 'win-x64'){
        & .\build.ps1 -Stage -Package
        continue
    }
    $label=$target.Replace('darwin','mac')
    $out=Join-Path $dist "MyDesk-${version}-$label.zip"
    if(Test-Path -LiteralPath $out){throw 'Archive already exists. Preserve it and increment the release version.'}
    $stage=Join-Path $PSScriptRoot "obj\MyDesk-$label"
    $files=@(& node .\wireless\package.cjs $target $stage)
    if($LASTEXITCODE -or $files.Count -lt 15){throw 'Mac staging failed'}
    $zip=[IO.Compression.ZipFile]::Open($out,[IO.Compression.ZipArchiveMode]::Create)
    try{
        foreach($file in $files){
            $entry=[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $stage $file),('MyDesk/'+$file),[IO.Compression.CompressionLevel]::Optimal)
            $entry.ExternalAttributes=if($file -in @('MyDesk Wireless.command','wireless/runtime/node')){33261 -shl 16}else{33188 -shl 16}
        }
    }finally{$zip.Dispose()}
    # Mark entries as Unix so Finder preserves executable bits when expanding the zip on macOS.
    $bytes=[IO.File]::ReadAllBytes($out)
    $eocd=$bytes.Length-22
    if([BitConverter]::ToUInt32($bytes,$eocd) -ne 0x06054b50){throw 'Unexpected ZIP footer'}
    $pos=[BitConverter]::ToUInt32($bytes,$eocd+16)
    foreach($file in $files){
        if([BitConverter]::ToUInt32($bytes,$pos) -ne 0x02014b50){throw 'Unexpected ZIP directory'}
        $bytes[$pos+5]=3
        $pos+=46+[BitConverter]::ToUInt16($bytes,$pos+28)+[BitConverter]::ToUInt16($bytes,$pos+30)+[BitConverter]::ToUInt16($bytes,$pos+32)
    }
    if($pos -ne $eocd){throw 'Unexpected ZIP directory length'}
    [IO.File]::WriteAllBytes($out,$bytes)
    Get-FileHash -LiteralPath $out
}
