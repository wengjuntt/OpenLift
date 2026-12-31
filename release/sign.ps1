param([switch]$Initialize,[string]$Version='1.0.3',[string]$Directory='build/release')
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
if($Version -notmatch '^\d+\.\d+\.\d+$'){throw 'Bad version'}
$dir=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'OpenLiftPublisher'
$key=Join-Path $dir 'release-key.dpapi'
$pub='release/public.json'
$rsa=[Security.Cryptography.RSA]::Create(3072)
if($Initialize){
    if((Test-Path $key) -or (Test-Path $pub)){throw 'Refusing to rotate an existing signing key'}
    $null=New-Item -ItemType Directory -Path $dir -Force
    $protected=[Security.Cryptography.ProtectedData]::Protect($rsa.ExportPkcs8PrivateKey(),$null,'CurrentUser')
    [IO.File]::WriteAllBytes($key,$protected)
    @{xml=$rsa.ToXmlString($false);pkcs1=[Convert]::ToBase64String($rsa.ExportRSAPublicKey())}|ConvertTo-Json|Set-Content $pub -Encoding utf8NoBOM
    $rsa.Dispose()
    return
}
$bytes=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($key),$null,'CurrentUser')
$count=0
$rsa.ImportPkcs8PrivateKey($bytes,[ref]$count)
[Array]::Clear($bytes,0,$bytes.Length)
if([Convert]::ToBase64String($rsa.ExportRSAPublicKey()) -cne (Get-Content $pub -Raw|ConvertFrom-Json).pkcs1){throw 'Signing identity mismatch'}
$stem="OpenLift-$Version"
$payload=[ordered]@{version=$Version;windows=(Get-FileHash "$Directory/$stem-Windows-x64.exe").Hash.ToLowerInvariant();mac=(Get-FileHash "$Directory/$stem-macOS-universal.zip").Hash.ToLowerInvariant()}
$content=[Text.Encoding]::UTF8.GetBytes(($payload|ConvertTo-Json -Compress))
$signature=$rsa.SignData($content,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
$rsa.Dispose()
@{payload=[Convert]::ToBase64String($content);signature=[Convert]::ToBase64String($signature)}|ConvertTo-Json -Compress|Set-Content "$Directory/OpenLift-update.json" -Encoding utf8NoBOM
Get-FileHash "$Directory/$stem-Windows-x64.exe","$Directory/$stem-Windows-x64.zip","$Directory/$stem-macOS-universal.zip","$Directory/OpenLift-update.json" | ForEach-Object {"$($_.Hash.ToLowerInvariant())  $([IO.Path]::GetFileName($_.Path))"} | Set-Content "$Directory/SHA256SUMS.txt" -Encoding ascii
