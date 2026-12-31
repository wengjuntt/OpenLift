$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
./build.ps1 -Release
$bin='build\package\OpenLift'
$version=(Get-Item "$bin\OpenLift.exe").VersionInfo.ProductVersion
$null=New-Item -ItemType Directory -Force build\release
$stem="build\release\OpenLift-$version-Windows-x64"
if(Test-Path "$bin\reader\check.js"){throw 'Test script detected'}
Compress-Archive -LiteralPath $bin -DestinationPath "$stem.zip" -CompressionLevel Optimal -Force
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /target:winexe /nologo /optimize+ /platform:x64 /win32manifest:src\app.manifest /win32icon:build\openlift.ico /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll "/resource:$stem.zip,OpenLift.zip" "/out:$stem.exe" release\ReleaseLauncher.cs
if($LASTEXITCODE -or (Get-Item "$stem.exe").VersionInfo.ProductVersion -ne $version){throw 'Launcher build failed or version mismatch'}
Get-Item "$stem.exe","$stem.zip" | Select-Object Name,Length
