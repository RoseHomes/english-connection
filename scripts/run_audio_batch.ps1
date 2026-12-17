param(
    [ValidateRange(1, 16)]
    [int]$Threads = 4
)

$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Python = Join-Path $ProjectRoot 'local/audio-venv/Scripts/python.exe'
$Approval = 'fa78ba3888064e8e92868f397a6ff9f940d0e39f2b778ee731209f88d954bdc2'

if (-not (Test-Path -LiteralPath $Python -PathType Leaf)) {
    throw 'The offline audio environment is missing. See docs/audio.md for setup.'
}

$Host.UI.RawUI.WindowTitle = 'English Connection - Kokoro audio batch'
Push-Location -LiteralPath $ProjectRoot
try {
    & $Python -X utf8 -u -m scripts.audio_generation batch --threads $Threads --approve-samples $Approval
    $BatchExitCode = $LASTEXITCODE
    if ($BatchExitCode -ne 0) {
        Write-Host "Audio batch exited with code $BatchExitCode. Run scripts/run_audio_batch.ps1 again to resume."
    }
} finally {
    Pop-Location
}

exit $BatchExitCode
