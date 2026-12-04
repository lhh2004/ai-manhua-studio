# Use this to sync software plus current settings and project data.
# Content kept ASCII-only so Windows PowerShell 5 reads it correctly.
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
& (Join-Path $root 'node.exe') (Join-Path $root 'sync_automation.mjs') --with-data
