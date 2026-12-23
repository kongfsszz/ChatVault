# PowerShell 7. Build an allowlisted Windows package with no local databases or paths.
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$files=@(
 'ChatVault.exe','mcp.js','连接Codex.cmd','自动交接指引.md','使用说明.md','README.md','CHANGELOG.md',
 'LICENSE','THIRD_PARTY.md','WebView2-LICENSE.txt','WebView2-NOTICE.txt',
 'Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll',
 'core/automatic.js','core/context.js','core/import.js','core/memory-tools.js','core/memory.js','core/reminders.js','core/vault.js','core/window.js',
 'ui/app.js','ui/index.html','ui/organize.js','ui/style.css','ui/memory/notices.js','ui/memory/pane.js','ui/memory/style.css'
)
$dist=Join-Path $PSScriptRoot 'dist'
[IO.Directory]::CreateDirectory($dist)|Out-Null
$target=Join-Path $dist 'ChatVault-Windows-x64.zip'
$stage=Join-Path $dist ([Guid]::NewGuid().ToString()+'.zip')
$zip=[System.IO.Compression.ZipFile]::Open($stage,[System.IO.Compression.ZipArchiveMode]::Create)
try {
 foreach ($item in $files) {
  $source=Get-Item -LiteralPath (Join-Path $PSScriptRoot $item)
  if($source.PSIsContainer -or $source.LinkType -or $source.Length -lt 1){throw "Invalid source $item"}
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$source.FullName,('ChatVault/'+$item))|Out-Null
 }
} finally { $zip.Dispose() }
[IO.File]::Move($stage,$target,$true)
$guide=Join-Path $dist 'ChatVault-Guide-zh-CN.md'
[IO.File]::Copy((Join-Path $PSScriptRoot '使用说明.md'),$guide,$true)
$sums=foreach($f in @($target,$guide)){(Get-FileHash -Algorithm SHA256 -LiteralPath $f).Hash.ToLowerInvariant()+'  '+[IO.Path]::GetFileName($f)}
[IO.File]::WriteAllLines((Join-Path $dist 'SHA256SUMS.txt'),[string[]]$sums,[Text.UTF8Encoding]::new($false))
$sums
