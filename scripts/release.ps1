<#
.SYNOPSIS
  Build the clean-install release zip (runtime files only).

.DESCRIPTION
  Stages a runtime-only copy of the resource (JS, ui, shared JS, migrations,
  neutral config/default.json, vendor sql.js, package.json manifest, README,
  LICENSE, docs) and zips it as hmp-hogwarts-discipline-v<VERSION>.zip with a
  single top-level folder `hmp-hogwarts-discipline/`.

  Excluded by design: TypeScript sources, node_modules, tests/harnesses,
  dev scripts/tooling, .git metadata.

  Prerequisite: `npm run build` has been run so runtime JS is current.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/release.ps1
  powershell -ExecutionPolicy Bypass -File scripts/release.ps1 -Version 1.2.0 -OutputDir F:\Temp\kilo\release-out

  Then publish:
    gh release create v<VERSION> <zip> --title "v<VERSION>" --notes "..."
#>
param(
  [string]$Version,
  [string]$OutputDir = (Join-Path $env:TEMP 'kilo\release-out')
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent

if (-not $Version) {
  $pkg = Get-Content -LiteralPath (Join-Path $repo 'package.json') -Raw | ConvertFrom-Json
  $Version = $pkg.version
}
$tag = "v$Version"
$zipName = "hmp-hogwarts-discipline-$tag.zip"

# Safety: shipped config must be neutral (fail-closed defaults).
$cfg = Get-Content -LiteralPath (Join-Path $repo 'config\default.json') -Raw | ConvertFrom-Json
if (@($cfg.serverAdmins).Count -gt 0 -or @($cfg.serverAdminGroups).Count -gt 0) {
  throw 'config/default.json must ship with empty serverAdmins/serverAdminGroups'
}
if ($cfg.database.filename -ne 'data/hmp-hogwarts-discipline.db') {
  throw "config/default.json database.filename must be the portable default, got: $($cfg.database.filename)"
}

$stageRoot = Join-Path $OutputDir "stage-$tag"
$stage = Join-Path $stageRoot 'hmp-hogwarts-discipline'
if (Test-Path -LiteralPath $stageRoot) { Remove-Item -Recurse -Force -LiteralPath $stageRoot }
New-Item -ItemType Directory -Force -Path $stage | Out-Null

function Copy-ToStage {
  param([string]$RelativePath)
  $src = Join-Path $repo $RelativePath
  $dst = Join-Path $stage $RelativePath
  New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
  Copy-Item -LiteralPath $src -Destination $dst -Force
}

# Runtime JS only (no .ts, no .d.ts, no node_modules).
Copy-ToStage 'client\main.js'
Get-ChildItem -Recurse -File -Filter *.js -Path (Join-Path $repo 'server') |
  Where-Object { $_.FullName -notmatch 'node_modules' } |
  ForEach-Object { Copy-ToStage $_.FullName.Substring($repo.Length + 1) }
Get-ChildItem -File -Filter *.js -Path (Join-Path $repo 'shared') |
  ForEach-Object { Copy-ToStage $_.FullName.Substring($repo.Length + 1) }

Copy-ToStage 'ui\index.html'
Get-ChildItem -File -Filter *.sql -Path (Join-Path $repo 'migrations') |
  ForEach-Object { Copy-ToStage $_.FullName.Substring($repo.Length + 1) }
Copy-ToStage 'config\default.json'
Get-ChildItem -Recurse -File -Path (Join-Path $repo 'vendor\sql.js') |
  ForEach-Object { Copy-ToStage $_.FullName.Substring($repo.Length + 1) }
Copy-ToStage 'package.json'
Copy-ToStage 'README.md'
Copy-ToStage 'LICENSE'
Get-ChildItem -File -Filter *.md -Path (Join-Path $repo 'docs') |
  ForEach-Object { Copy-ToStage $_.FullName.Substring($repo.Length + 1) }

# Verify the stage is runtime-only.
$tsFiles = Get-ChildItem -Recurse -File -Filter *.ts -Path $stage
$nmDirs = Get-ChildItem -Recurse -Directory -Filter node_modules -Path $stage
if ($tsFiles -or $nmDirs) { throw 'Staged release contains .ts sources or node_modules — refusing to zip.' }
$stagedConfig = Get-Content -LiteralPath (Join-Path $stage 'config\default.json') -Raw | ConvertFrom-Json
if (@($stagedConfig.serverAdmins).Count -gt 0) { throw 'Staged config is not neutral.' }

New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$zipPath = Join-Path $OutputDir $zipName
if (Test-Path -LiteralPath $zipPath) { Remove-Item -Force -LiteralPath $zipPath }
Compress-Archive -Path $stage -DestinationPath $zipPath -Force

$entries = (Get-ChildItem -Recurse -File -Path $stage | Measure-Object).Count
$sizeKb = [math]::Round((Get-Item -LiteralPath $zipPath).Length / 1KB, 1)
Write-Output "Release zip: $zipPath ($entries files staged, $sizeKb KB)"
Write-Output "Publish with:"
Write-Output "  gh release create $tag `"$zipPath`" --title `"$tag`" --notes `"See README.md for install (3 steps)."`"
