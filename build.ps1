param([switch]$Test,[switch]$Release)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$null = New-Item -Type Directory -Force build
$dest = if ($Test) { 'build\lift-test' } elseif ($Release) { 'build\package\OpenLift' } else { 'OpenLift' }
$assets = "$dest\reader"
$null = New-Item -Type Directory -Force $assets,"$assets\fonts","$dest\licenses"
if (!(Test-Path node_modules\esbuild)) {
    npm.cmd ci --ignore-scripts --no-audit
    if ($LASTEXITCODE) { throw 'npm failed' }
}
if (!(Test-Path build\webview\lib\net462)) {
    $url='https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3537.50/microsoft.web.webview2.1.0.3537.50.nupkg'
    Invoke-WebRequest $url -OutFile build\webview.zip
    if ((Get-FileHash build\webview.zip).Hash -ne '5EA526BBD728ADDA0DA4D31219267E96460494A427E4894C4E09D9F320F4B9AA') {throw 'SDK hash mismatch'}
    Expand-Archive build\webview.zip build\webview -Force
}
foreach($dll in @('build\webview\lib\net462\Microsoft.Web.WebView2.Core.dll','build\webview\lib\net462\Microsoft.Web.WebView2.WinForms.dll','build\webview\runtimes\win-x64\native\WebView2Loader.dll')) {
    $local = Join-Path $dest (Split-Path $dll -Leaf)
    if (!(Test-Path $local) -or (Get-FileHash $local).Hash -ne (Get-FileHash $dll).Hash) {Copy-Item $dll $dest}
}
Copy-Item build\webview\LICENSE.txt,build\webview\NOTICE.txt "$dest\licenses"
Copy-Item src\index.html,src\theme.css,src\lift.css,src\home.css,src\alipay.jpg,node_modules\mermaid\dist\mermaid.min.js,node_modules\katex\dist\katex.min.css $assets
Copy-Item node_modules\katex\dist\fonts\*.woff2 "$assets\fonts"
node build.mjs $dest
if ($LASTEXITCODE) { throw 'bundle failed' }

Add-Type -AssemblyName System.Drawing
$source=[Drawing.Image]::FromFile("$PSScriptRoot\src\openlift.png")
$sizes=256,128,64,48,32,24,16
$writer=New-Object IO.BinaryWriter([IO.File]::Create("$PSScriptRoot\build\openlift.ico"))
$writer.Write([byte[]]@(0,0,1,0,$sizes.Count,0))
$offset=6+16*$sizes.Count
$icons=@()
foreach ($size in $sizes) {
    $bitmap=New-Object Drawing.Bitmap $size,$size
    $graphics=[Drawing.Graphics]::FromImage($bitmap)
    $graphics.InterpolationMode='HighQualityBicubic'
    # Render the supplied app artwork inside the icon viewport, with transparent corners.
    $graphics.PixelOffsetMode='HighQuality'
    if($size -eq 256){
    $graphics.DrawImage($source,[Drawing.Rectangle]::new(0,0,$size,$size),13,7,374,374,[Drawing.GraphicsUnit]::Pixel)
    $radius=$size*0.157
    for ($y=0;$y -lt [Math]::Ceiling($radius);$y++) {
        for ($x=0;$x -lt [Math]::Ceiling($radius);$x++) {
            $dist=[Math]::Sqrt([Math]::Pow($x+0.5-$radius,2)+[Math]::Pow($y+0.5-$radius,2))
            $alpha=[int](255*[Math]::Clamp(($radius+0.5-$dist),0.0,1.0))
            foreach($u in @($x,($size-1-$x))){
                foreach($v in @($y,($size-1-$y))){
                    $bitmap.SetPixel($u,$v,[Drawing.Color]::FromArgb($alpha,$bitmap.GetPixel($u,$v)))
                }
            }
        }
    }
    $bitmap.Save("$PSScriptRoot\$assets\openlift.png",[Drawing.Imaging.ImageFormat]::Png)
    $master=$bitmap.Clone()
    }else{
        $graphics.DrawImage($master,0,0,$size,$size)
    }
    $stream=New-Object IO.MemoryStream
    $bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
    $icons+=,($stream.ToArray())
    $unit=$size%256
    $writer.Write([byte[]]@($unit,$unit,0,0,1,0,32,0))
    $writer.Write([int]$stream.Length)
    $writer.Write([int]$offset)
    $offset+=$stream.Length
    $stream.Dispose()
    $graphics.Dispose()
    $bitmap.Dispose()
}
foreach($bytes in $icons){$writer.Write($bytes)}
$writer.Dispose()
$master.Dispose()
$source.Dispose()

$flags = @("/target:winexe", "/nologo", "/optimize+", "/platform:x64", "/win32manifest:src\app.manifest","/win32icon:build\openlift.ico","/out:$dest\OpenLift.exe",
    "/resource:release\public.json,OpenLift.public.json","/reference:System.Net.Http.dll","/reference:Microsoft.VisualBasic.dll","/reference:System.Web.Extensions.dll","/reference:$dest\Microsoft.Web.WebView2.Core.dll","/reference:$dest\Microsoft.Web.WebView2.WinForms.dll")
if ($Test) {
    $flags += '/define:TEST'
    Copy-Item tests\check.js,node_modules\jsqr\dist\jsQR.js $assets
    (Get-Content "$assets\index.html" -Raw).Replace('</body>','<script src="jsQR.js"></script><script src="check.js"></script></body>') | Set-Content "$assets\index.html" -Encoding utf8
}
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @flags src\Viewer.cs src\Updates.cs
if ($LASTEXITCODE) { throw 'compile failed' }
Write-Output "Built $dest\OpenLift.exe"
