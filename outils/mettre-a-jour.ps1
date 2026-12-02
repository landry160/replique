# Met Réplique à jour dans Chrome et Edge (extension chargée « non empaquetée », qui ne se met jamais à jour seule).
# Télécharge le paquet de la dernière version depuis le dépôt privé (avec la connexion GitHub de gh), puis remplace le
# contenu du dossier que le navigateur utilise vraiment (« Chargée depuis »), pour chaque profil où Réplique est chargée.
# Ensuite : ouvrir le panneau de Réplique et cliquer « Relancer » (ou ↻ dans chrome://extensions).
# Demande du 30 nov. : « comment ça fait pour se mettre à jour tout seul ? »
param(
  [string]$Dossier,      # un dossier précis (sinon : ceux que Chrome et Edge utilisent)
  [switch]$SansPause     # ne pas attendre une touche à la fin (essais)
)
$ErrorActionPreference = 'Stop'
$depot = 'landry160/replique'

function Fin([string]$message, [int]$code = 0) {
  Write-Host ''
  Write-Host $message
  if (-not $SansPause) { Write-Host ''; Read-Host 'Appuie sur Entrée pour fermer' | Out-Null }
  exit $code
}

# gh : dans le PATH, sinon là où winget l'a installé
$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh) {
  $gh = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages\GitHub.cli_Microsoft.Winget.Source_8wekyb3d8bbwe\bin\gh.exe'
  if (-not (Test-Path $gh)) { Fin 'GitHub CLI (gh) est introuvable : installe-le (winget install GitHub.cli), puis connecte-toi (gh auth login).' 1 }
}

# Les dossiers d'où Chrome et Edge chargent Réplique (lus dans les préférences de chaque profil)
function Dossiers-Replique {
  $trouves = @()
  foreach ($racine in @("$env:LOCALAPPDATA\Google\Chrome\User Data", "$env:LOCALAPPDATA\Microsoft\Edge\User Data")) {
    if (-not (Test-Path $racine)) { continue }
    foreach ($profil in Get-ChildItem $racine -Directory) {
      $prefs = Join-Path $profil.FullName 'Secure Preferences'
      if (-not (Test-Path $prefs)) { continue }
      try {
        $reglages = (Get-Content $prefs -Raw -Encoding UTF8 | ConvertFrom-Json).extensions.settings
        foreach ($e in $reglages.PSObject.Properties) {
          $p = $e.Value.path
          if ($p -and (Test-Path (Join-Path $p 'manifest.json'))) {
            $m = Get-Content (Join-Path $p 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($m.name -eq 'Réplique') { $trouves += $p }
          }
        }
      } catch { }
    }
  }
  return $trouves | Select-Object -Unique
}
function Version-De([string]$d) { [version]((Get-Content (Join-Path $d 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version) }

Write-Host 'Réplique : recherche de la dernière version…'
$tag = (& $gh release view --repo $depot --json tagName -q .tagName 2>$null)
if (-not $tag) { Fin 'Impossible de lire la dernière version : vérifie ta connexion à Internet et à GitHub (gh auth status).' 1 }
$derniere = [version]($tag.TrimStart('v'))

$dossiers = if ($Dossier) { @($Dossier) } else { @(Dossiers-Replique) }
if (-not $dossiers.Count) { Fin 'Réplique n''est chargée dans aucun Chrome ni Edge de cet ordinateur.' 1 }
$aFaire = @($dossiers | Where-Object { (Version-De $_) -lt $derniere })
if (-not $aFaire.Count) { Fin ("Réplique est déjà à jour ({0})." -f $derniere) }

# Le paquet de la dernière version, vérifié avant de remplacer quoi que ce soit
$tmp = Join-Path $env:TEMP ('replique-maj-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  Write-Host ("Téléchargement de Réplique {0}…" -f $derniere)
  & $gh release download $tag --repo $depot --pattern '*-chrome-edge.zip' --dir $tmp
  $zip = Get-ChildItem $tmp -Filter '*-chrome-edge.zip' | Select-Object -First 1
  if (-not $zip) { Fin 'Le paquet pour Chrome est absent de la dernière version.' 1 }
  $neuf = Join-Path $tmp 'extension'
  Expand-Archive -Path $zip.FullName -DestinationPath $neuf
  $m = Get-Content (Join-Path $neuf 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($m.name -ne 'Réplique' -or [version]$m.version -ne $derniere) { Fin 'Le paquet téléchargé ne correspond pas à la version annoncée : rien n''a été remplacé.' 1 }
  foreach ($d in $aFaire) {
    $avant = Version-De $d
    # Le dossier devient exactement le paquet (les fichiers retirés d'une version partent aussi) : vidé, puis tout recopié.
    # Plus de robocopy : les fichiers du paquet ont tous la même date, et robocopy sautait ceux de même taille, dont
    # manifest.json (« 0.8.2 » et « 0.8.4 » ont la même longueur), même avec /IS /IT : Chrome restait sur l'ancienne
    # version (vu le 2 déc.).
    try {
      Get-ChildItem -LiteralPath $d -Force | Remove-Item -Recurse -Force
      Copy-Item -Path (Join-Path $neuf '*') -Destination $d -Recurse -Force
    } catch { Fin ("La copie dans {0} a échoué : {1}" -f $d, $_.Exception.Message) 1 }
    if ((Version-De $d) -ne $derniere) { Fin ("La copie dans {0} est incomplète : la version y est encore {1}." -f $d, (Version-De $d)) 1 }
    Write-Host ("  {0} → {1} : {2}" -f $avant, $derniere, $d)
  }
} finally { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
Fin ("Réplique {0} est installée. Ouvre le panneau de Réplique et clique « Relancer » (ou ↻ dans chrome://extensions)." -f $derniere)
