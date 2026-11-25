# Synthèse vocale Windows (SAPI) : une liste JSON [{ texte, voix, fichier }] devient des WAV 48 kHz mono 16 bits.
param([Parameter(Mandatory = $true)][string]$Liste)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$items = Get-Content -Raw -Encoding UTF8 $Liste | ConvertFrom-Json
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
foreach ($it in $items) {
  $s.SelectVoice($it.voix)
  $s.Rate = 0
  $s.SetOutputToWaveFile($it.fichier, $fmt)
  $s.Speak($it.texte)
}
$s.SetOutputToNull()
$s.Dispose()
