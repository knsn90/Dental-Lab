#!/bin/bash
# Yüksek detay işçisini derler. Hizalama/kesme kodu uygulamadaki dosyalardan AYNEN alınır
# (modules/ar-scanner/ios/Exporters) — iki yerde ayrı kopya tutulmaz.
set -euo pipefail
cd "$(dirname "$0")"
EXP=../../modules/ar-scanner/ios/Exporters
mkdir -p build
xcrun swiftc -O -target arm64-apple-macos14.0 -o build/scan-hd-worker \
  Sources/main.swift Sources/Reconstruct.swift Sources/Supabase.swift Sources/STL.swift Sources/Bench.swift \
  "$EXP/HeadScanGeometry.swift" "$EXP/HeadMeshPostProcess.swift" "$EXP/ScanRecon.swift" \
  "$EXP/HeadSampleStore.swift" "$EXP/HeadScanFinalizer.swift" "$EXP/HeadScanHDInput.swift" \
  "$EXP/USDZExporter.swift" "$EXP/MeshStats.swift" "$EXP/ScanDiagnostics.swift"
echo "✔ build/scan-hd-worker"
