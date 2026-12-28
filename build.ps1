# Packs the extension into custom-grab-cursor.zip for addons.mozilla.org.
$files = 'manifest.json', 'cursors.js', 'content.js', 'background.js', 'theme.css', 'popup.html', 'popup.css', 'popup.js',
  'options.html', 'options.css', 'options.js', 'icon.svg', 'LICENSE' | ForEach-Object { Join-Path $PSScriptRoot $_ }
Compress-Archive -Path $files -DestinationPath (Join-Path $PSScriptRoot 'custom-grab-cursor.zip') -Force
