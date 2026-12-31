$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
./build.ps1 -Test
$here=(Get-Location).Path
[IO.File]::WriteAllBytes("$here\build\lift-test\中文测试.txt",[Text.Encoding]::GetEncoding(54936).GetBytes("中文编码测试"))
Copy-Item src\openlift.png "$here\build\lift-test\图片.png" -Force
$sample=Get-Content tests\sample.md -Raw
$sample+='<img src="图片.png" onerror="alert(1)"><img src="https://example.invalid/offline.png"><div data-act="open">标记</div><script>throw 1</script>'
Set-Content build\lift-test\sample.md -Value $sample -Encoding utf8
$proc=Start-Process -WindowStyle Hidden -FilePath "$here\build\lift-test\OpenLift.exe" -ArgumentList ('"{0}\build\lift-test\中文测试.txt"' -f $here) -PassThru
Start-Sleep -Milliseconds 1100
$forward=Start-Process -WindowStyle Hidden -FilePath "$here\build\lift-test\OpenLift.exe" -ArgumentList ('"{0}\build\lift-test\sample.md"' -f $here) -PassThru
if(!$forward.WaitForExit(10000)){throw 'File forwarding failed'}
if(!$proc.WaitForExit(45000)){throw 'Test timeout'}
Get-Content build\lift-test\result.json
Get-Item build\lift-test\sample.pdf | Select-Object Length,LastWriteTime
$results=Get-Content build\lift-test\result.json -Raw | ConvertFrom-Json
if ($results.error -or $results.errors.Count -or ($results.PSObject.Properties | Where-Object { $_.Value -is [bool] -and !$_.Value })) {throw 'Viewer assertions failed'}
