[CmdletBinding()]
param([switch]$Package, [switch]$Stage)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Set-Location -LiteralPath $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$dest = Join-Path $PSScriptRoot 'dist\MyDesk'
if($Stage){ $dest = Join-Path $PSScriptRoot 'obj\MyDesk' }
$temporary = Join-Path $PSScriptRoot 'obj'
$helpers = Join-Path $dest 'integrations'
New-Item -ItemType Directory -Path $dest,$temporary,$helpers -Force | Out-Null
$hashes = @{
 'Microsoft.Web.WebView2.Core.dll'='D60E6E94245078CB56E44EBD5F360DC04BF18E460136BE93BFC4CFCA43B98505'
 'Microsoft.Web.WebView2.WinForms.dll'='6A9E6856F23C463783C3AFB0CA5D78F56324C86657162CCB16D5227B3233B32A'
 'WebView2Loader.dll'='3426DCC55FDFB8B5E7AC623CF33B4CCF283FBF68A0C5A65BDDFDB4D749A8ABEE'
}
foreach($pair in $hashes.GetEnumerator()){
 $file = Join-Path 'vendor\WebView2' $pair.Key
 if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $pair.Value){ throw "Unexpected SDK file: $file" }
 Copy-Item -LiteralPath $file -Destination $dest -Force
}
# Compile the self-contained UI into the executable, never load a loose web page.
function Read-UiText([string]$name) {
 return [IO.File]::ReadAllText((Join-Path $PSScriptRoot "ui\$name"))
}
$page = (Read-UiText 'index.html').Replace('/* dashboard.css */',(Read-UiText 'dashboard.css')).Replace('/* icons.js */',(Read-UiText 'icons.js')).Replace('/* typography.js */',(Read-UiText 'typography.js')).Replace('/* dashboard.js */',(Read-UiText 'dashboard.js'))
$page=$page.Replace('/* favorites.js */',(Read-UiText 'favorites.js'))
foreach($asset in @('boards.css','board-model.js','boards.js','tools.css','tools.js')){
 $page=$page.Replace("/* $asset */",(Read-UiText $asset))
}
[IO.File]::WriteAllText((Join-Path $temporary 'dashboard.html'),$page,[Text.UTF8Encoding]::new($false))
# Draw a multi-size ICO for the application and system tray.
Add-Type -AssemblyName System.Drawing
$ico=[IO.BinaryWriter]::new([IO.File]::Create((Join-Path $temporary 'MyDesk.ico')))
$sizes=@(16,24,32,48,64,128,256)
try {
 $ico.Write([uint16]0); $ico.Write([uint16]1); $ico.Write([uint16]$sizes.Count)
 $offset=6+16*$sizes.Count
 $frames = [System.Collections.Generic.List[byte[]]]::new()
 foreach($size in $sizes) {
  $bmp=[Drawing.Bitmap]::new($size,$size)
  $g=[Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.ScaleTransform(($size/64),($size/64))
  $brush=[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#315eeb'))
  foreach($pos in @(@(3,3),@(35,3),@(3,35))){
   $x=$pos[0]; $y=$pos[1]
   $path=[Drawing.Drawing2D.GraphicsPath]::new()
   $path.AddArc($x,$y,12,12,180,90); $path.AddArc(($x+14),$y,12,12,270,90)
   $path.AddArc(($x+14),($y+14),12,12,0,90); $path.AddArc($x,($y+14),12,12,90,90)
   $path.CloseFigure(); $g.FillPath($brush,$path); $path.Dispose()
  }
  $g.FillEllipse($brush,35,35,26,26)
  $mem=[IO.MemoryStream]::new(); $bmp.Save($mem,[Drawing.Imaging.ImageFormat]::Png)
  $bytes=$mem.ToArray(); $frames.Add($bytes)
  $ico.Write([byte]($size%256)); $ico.Write([byte]($size%256));$ico.Write([uint16]0)
  $ico.Write([uint16]1); $ico.Write([uint16]32);$ico.Write([uint32]$bytes.Length); $ico.Write([uint32]$offset)
  $offset+=$bytes.Length
  $mem.Dispose();$g.Dispose();$brush.Dispose();$bmp.Dispose()
 }
 foreach($frame in $frames){ $ico.Write($frame) }
} finally { $ico.Dispose() }
$arguments = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/langversion:5',
 '/win32icon:obj\MyDesk.ico','/win32manifest:app.manifest','/resource:obj\dashboard.html,MyDesk.Dashboard',
 '/reference:System.dll,System.Core.dll,System.Drawing.dll,System.Windows.Forms.dll,System.Web.Extensions.dll,System.Management.dll,System.Configuration.dll',
 '/reference:vendor\WebView2\Microsoft.Web.WebView2.Core.dll,vendor\WebView2\Microsoft.Web.WebView2.WinForms.dll',
 ('/lib:' + (Join-Path (Split-Path -Parent $compiler) 'WPF')),
 '/reference:UIAutomationClient.dll,UIAutomationTypes.dll,WindowsBase.dll',
 ('/out:' + (Join-Path $dest 'MyDesk.exe')),'Program.cs','DesktopSession.cs','IpadDisplay.cs','DisplayTopology.cs','PhoneOrientation.cs','CloneGuard.cs','DeviceLayouts.cs','Metrics.cs','Audio.cs','Controls.cs','Limits.cs',
 'LiveQuota.cs','AgyQuota.cs','LivePreview.cs','VisibleTasks.cs','CodexThreads.cs','WorkBoard.cs','WirelessBridge.cs','PersonalActions.cs',
 'DeskWindows.cs','DeskTools.cs','AiOverview.cs')
& $compiler @arguments
if($LASTEXITCODE -ne 0){throw 'MyDesk compilation failed'}
Copy-Item -LiteralPath 'integrations\ClaudeStatus.ps1' -Destination $helpers -Force
foreach($doc in @('README.md','MACBOOK.md','THIRD-PARTY.md')){
 if(Test-Path -LiteralPath $doc){Copy-Item -LiteralPath $doc -Destination $dest -Force}
}
if($Package){
 $version=(Get-Content -LiteralPath 'wireless\package.json' -Raw -Encoding UTF8 | ConvertFrom-Json).version
 if($version -notmatch '^\d+\.\d+\.\d+$'){throw 'Invalid release version in wireless/package.json'}
 $archive=Join-Path $PSScriptRoot "dist\MyDesk-${version}-win-x64.zip"
 if(Test-Path -LiteralPath $archive){throw 'Archive already exists. Preserve it and increment the release version.'}
 # Stage may also contain developer test executables. Package only release files.
 Add-Type -AssemblyName System.IO.Compression
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 $release=@('MyDesk.exe','README.md','MACBOOK.md','THIRD-PARTY.md','integrations\ClaudeStatus.ps1')+@($hashes.Keys)
 $wirelessFiles=@(& node (Join-Path $PSScriptRoot 'wireless\package.cjs') win-x64 $dest)
 if($LASTEXITCODE -ne 0){throw 'Wireless packaging failed'}
 $release+=$wirelessFiles
 foreach($file in $release){
  if(!(Test-Path -LiteralPath (Join-Path $dest $file) -PathType Leaf)){throw "Missing package file $file"}
 }
 $null=New-Item -Path (Split-Path -Parent $archive) -ItemType Directory -Force
 $zip=[IO.Compression.ZipFile]::Open($archive,[IO.Compression.ZipArchiveMode]::Create)
 try{
  foreach($file in $release){
   $null=[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $dest $file),('MyDesk/'+$file.Replace('\','/')),[IO.Compression.CompressionLevel]::Optimal)
  }
 } finally { $zip.Dispose() }
 Get-FileHash -LiteralPath $archive
}
Write-Output "Built $dest\MyDesk.exe"
