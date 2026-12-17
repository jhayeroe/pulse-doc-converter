param(
  [Parameter(Mandatory=$true)][string]$InputPath,
  [Parameter(Mandatory=$true)][string]$OutputPath
)

$ErrorActionPreference = 'Stop'
$word = $null
$document = $null
try {
  if (-not (Test-Path -LiteralPath $InputPath -PathType Leaf)) { throw 'Hindi makita ang Word file.' }
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $document = $word.Documents.Open($InputPath, $false, $true, $false)
  $document.ExportAsFixedFormat($OutputPath, 17)
  if (-not (Test-Path -LiteralPath $OutputPath -PathType Leaf)) { throw 'Hindi nabuo ang PDF output.' }
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
} finally {
  if ($document -ne $null) { $document.Close($false); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($document) }
  if ($word -ne $null) { $word.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word) }
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
}
