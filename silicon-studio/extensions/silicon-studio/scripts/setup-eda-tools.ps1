# Copyright (c) Microsoft Corporation. Licensed under the MIT License.
[CmdletBinding()]
param([ValidateSet('Flow','Flip')][string]$Component = 'Flow', [switch]$Resume)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$tools = Join-Path $HOME '.silicon-studio\tools'
$studio = Split-Path $PSScriptRoot -Parent
$app = [IO.Path]::GetFullPath("$studio\..\..\..\..")
$distribution = 'SiliconStudio-EDA-1'
$wsl = "$env:WINDIR\System32\wsl.exe"
New-Item -ItemType Directory -Force -Path $tools | Out-Null

function Install-Flow {
    $archive = "$app\runtime.tar.gz"
    $expected = ((Get-Content "$archive.sha256" -Raw).Trim() -split '\s+')[0]
    Write-Host 'Verifying the bundled EDA environment...'
    if ($expected -notmatch '^[a-f0-9]{64}$' -or (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $expected) {
        throw 'Runtime checksum mismatch. Reinstall Silicon Studio from a verified installer.'
    }
    if (!(Test-Path $wsl)) { throw 'WSL is unavailable. Use Windows 11 x64 with virtualization enabled.' }
    & $wsl --version
    $modern = $LASTEXITCODE -eq 0
    & $wsl --status
    if (!$modern -or $LASTEXITCODE) {
        if ($Resume) { throw 'WSL 2 is still unavailable. Check hardware virtualization and Windows Update, then retry Set Up Tools.' }
        $install = Start-Process $wsl -ArgumentList '--install --no-distribution --web-download' -Verb RunAs -Wait -PassThru
        if ($install.ExitCode -notin 0,3010) { throw "WSL installation failed ($($install.ExitCode)). Check Windows Update and retry." }
        $resumeCommand = 'powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "' + $PSCommandPath + '" -Resume'
        New-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce' -Name 'SiliconStudioFlow' -Value $resumeCommand -PropertyType String -Force | Out-Null
        Write-Host 'Restart Windows to resume tool setup at sign-in.'
        exit 3010
    }

    $installed = @(& $wsl --list --quiet | ForEach-Object { ($_ -replace "`0",'').Trim() })
    if ($LASTEXITCODE -and $installed.Count -eq 0) { Write-Host 'No existing distributions detected.' }
    if ($installed -notcontains $distribution) {
        $dest = Join-Path $env:LOCALAPPDATA "SiliconStudio\$distribution"
        if (Test-Path "$dest\ext4.vhdx") { throw "Found an unregistered disk at $dest. Preserve the disk and check WSL before retrying." }
        New-Item -ItemType Directory -Force -Path $dest | Out-Null
        Write-Host 'Importing the private WSL 2 distribution...'
        & $wsl --import $distribution $dest $archive --version 2
        if ($LASTEXITCODE) { throw 'WSL import failed. Check virtualization, WSL updates and disk space. Reboot and retry Set Up Tools.' }
    }
    $identity = & $wsl -d $distribution -u studio --cd /home/studio --exec /bin/cat /etc/silicon-studio
    if ($LASTEXITCODE -or ($identity -join '').Trim() -ne $distribution) {
        throw 'Cannot verify the dedicated distribution. No distributions were deleted.'
    }
    & $wsl -d $distribution -u studio --cd /home/studio --exec /usr/bin/grep -qw avx2 /proc/cpuinfo
    if ($LASTEXITCODE) { throw 'The bundled OpenROAD build requires AVX2 support in WSL 2.' }
    $env:ELECTRON_RUN_AS_NODE = '1'
    $env:SILICON_SETUP_CHECK = '1'
    Write-Host 'Running simulation, synthesis, equivalence, routing, timing, layout export and KLayout on the included PWM project...'
    & "$app\VSCodium.exe" "$PSScriptRoot\verify-flow.cjs" | Out-Host
    if ($LASTEXITCODE) { throw "PWM flow validation failed. See $tools\setup-Flow.log" }
    Set-Content -LiteralPath "$tools\$distribution.ready" -Value $expected -Encoding ascii
    Write-Host 'RTL to GDSII verified. Open Silicon Studio from Start.'
}

function Install-Flip {
    $ollama = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
    if (!(Test-Path $ollama)) {
        $existing = Get-Command ollama.exe -ErrorAction SilentlyContinue
        if ($existing) { $ollama = $existing.Source }
        else {
            Write-Host 'Downloading Ollama (2.1 GB)...'
            $setup = Join-Path $env:TEMP ("StudioOllama-" + [guid]::NewGuid() + '.exe')
            try {
                & curl.exe --fail --location --retry 3 --connect-timeout 30 --output $setup 'https://github.com/ollama/ollama/releases/download/v0.40.25/OllamaSetup.exe'
                if ($LASTEXITCODE -or (Get-FileHash $setup -Algorithm SHA256).Hash -ne '60604424688d1f4faf091db6fc83b7c995124f2f5880ef49385108cd8fad2489') {
                    throw 'Ollama download failed verification. Retry Flip runtime.'
                }
                $process = Start-Process $setup -ArgumentList '/VERYSILENT /NORESTART' -PassThru -Wait
                if ($process.ExitCode) { throw "Ollama installation failed ($($process.ExitCode))." }
            } finally { Remove-Item -LiteralPath $setup -ErrorAction SilentlyContinue }
        }
    }
    $env:OLLAMA_HOST = '127.0.0.1:11434'
    function Test-Server {
        try { Invoke-RestMethod 'http://127.0.0.1:11434/api/tags' -TimeoutSec 2 | Out-Null; return $true }
        catch { return $false }
    }
    if (!(Test-Server)) { Start-Process $ollama -ArgumentList 'serve' -WindowStyle Hidden }
    for ($i=0; $i -lt 30 -and !(Test-Server); $i++) { Start-Sleep 1 }
    if (!(Test-Server)) { throw 'Ollama did not start. Restart Windows and retry Flip runtime.' }
    Push-Location "$studio\models\flip"
    try {
        $models = (Invoke-RestMethod 'http://127.0.0.1:11434/api/tags').models
        if ($models.name -notcontains 'tapeout:latest') {
            & $ollama create tapeout -f Modelfile
            if ($LASTEXITCODE) { throw 'Tapeout model installation failed.' }
        }
        & $ollama show tapeout
        if ($LASTEXITCODE) { throw 'Ollama could not find Tapeout.' }
    } finally { Pop-Location }
}

$lock = [IO.File]::Open("$tools\setup.lock",'OpenOrCreate','ReadWrite','None')
try {
    Start-Transcript -Path "$tools\setup-$Component.log" -Force | Out-Null
    if ($Component -eq 'Flip') { Install-Flip } else { Install-Flow }
} catch {
    Write-Host "Setup stopped: $_" -ForegroundColor Red
    exit 1
} finally {
    $lock.Dispose()
    Stop-Transcript | Out-Null
}
