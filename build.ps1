param([string]$WebViewFolder = (Join-Path $PSScriptRoot 'deps'))
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$nodePath = (Get-Command node.exe).Source
& $nodePath --no-warnings -e "if(!require('node:zlib').createZstdDecompress || !require('node:sqlite').DatabaseSync)process.exit(1)"
if ($LASTEXITCODE) {throw "Node.js 24 required"}
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'node.path'),$nodePath,[Text.UTF8Encoding]::new($false))
$checksums = @{
  'Microsoft.Web.WebView2.Core.dll' = '88a3b62f45225a811cdb85df6dfd95c2bff9a0e43e3b04f813b125eaca56cc9f'
  'Microsoft.Web.WebView2.WinForms.dll' = '29fc954c3fde1749817d158f3dd5ebe9efd3b3ce9708d86092fb1e9f023a1cb0'
  'WebView2Loader.dll' = '462b36fd1be6ca9f7563466a89e57c41ef4a4def3e0a84fa885d203aea4a3aaf'
}
foreach($f in 'Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll','WebView2-LICENSE.txt','WebView2-NOTICE.txt'){
  if(!(Test-Path -LiteralPath (Join-Path $PSScriptRoot $f))) {Copy-Item -LiteralPath (Join-Path $WebViewFolder $f) -Destination $PSScriptRoot}
  if ($checksums.ContainsKey($f) -and (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot $f) -Algorithm SHA256).Hash -ne $checksums[$f]) { throw "Unexpected WebView2 SDK file: $f" }
}
Add-Type -AssemblyName System.Drawing
$b=[Drawing.Bitmap]::new(128,128)
$g=[Drawing.Graphics]::FromImage($b)
$g.SmoothingMode='AntiAlias'
$box=[Drawing.Drawing2D.GraphicsPath]::new()
$box.AddArc(3,3,50,50,180,90)
$box.AddArc(75,3,50,50,270,90)
$box.AddArc(75,75,50,50,0,90)
$box.AddArc(3,75,50,50,90,90)
$box.CloseFigure()
$g.FillPath([Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(55,75,174)),$box)
$pen=[Drawing.Pen]::new([Drawing.Color]::White,9)
$pen.LineJoin='Round'
$pen.StartCap='Round'
$pen.EndCap='Round'
$g.DrawLines($pen,[Drawing.Point[]]@([Drawing.Point]::new(95,48),[Drawing.Point]::new(95,31),[Drawing.Point]::new(28,31),[Drawing.Point]::new(28,81),[Drawing.Point]::new(41,81),[Drawing.Point]::new(41,98),[Drawing.Point]::new(57,82)))
$g.DrawLine($pen,46,51,63,51)
$pen.Color=[Drawing.Color]::FromArgb(148,244,219)
$g.DrawEllipse($pen,66,59,30,30)
$g.DrawLine($pen,93,86,107,100)
$out=[IO.File]::Create((Join-Path $PSScriptRoot 'native\ChatVault.ico'))
try{[Drawing.Icon]::FromHandle($b.GetHicon()).Save($out)}finally{$out.Dispose();$pen.Dispose();$g.Dispose();$b.Dispose();$box.Dispose()}
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /win32icon:native\ChatVault.ico /out:ChatVault.exe /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll /r:Microsoft.Web.WebView2.Core.dll /r:Microsoft.Web.WebView2.WinForms.dll native\ChatVault.cs native\Tray.cs native\Reminder.cs
if($LASTEXITCODE){throw 'Build failed'}
if ($LASTEXITCODE -ne 0) {throw 'C# compilation failed'}
Get-Item -LiteralPath .\ChatVault.exe | Select-Object FullName,Length
