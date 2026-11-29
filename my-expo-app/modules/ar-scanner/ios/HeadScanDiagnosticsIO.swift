import Foundation
import UIKit
import SwiftUI

// Tanı paketinin cihazdaki yeri, toplanması ve dışa aktarılması (yalnız iOS; Faz 1).
//
// Güvenlik kuralları:
//  • Paket uygulamanın Application Support klasöründe durur, iCloud/iTunes yedeğine GİRMEZ
//    (isExcludedFromBackup) ve dosya koruması "complete"tir (cihaz kilitliyken okunamaz).
//  • Hiçbir şey otomatik olarak buluta gönderilmez; dışa aktarma yalnız operatörün düğmesiyle,
//    sistem paylaşım sayfası üzerinden olur (AirDrop / Dosyalar / Mac).
//  • Paket YALNIZ operatör, paylaşımdan sonra "paket ulaştı, cihazdan sil" onayını verince silinir.
//    Paylaşım sayfasının "tamamlandı" demesi yetmez (panoya kopyala da "tamamlandı" sayılır).
//  • Model kurulamazsa ya da ekran erken kapanırsa paket cihazda kalır; bir sonraki taramanın nişan
//    ekranında "bekleyen tanı paketi" olarak dışa aktarılabilir / onaylı silinebilir.
//  • Tarama klasöründeki kareler (Images / ImagesMasked) hiçbir durumda silinmez: yüksek detay
//    akışı onları kullanır. Pakete APFS kopyası (klon) alınır.

@available(iOS 17.0, *)
enum HeadScanDiagnosticsIO {
    static var baseDir: URL {
        let fm = FileManager.default
        let support = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return support.appendingPathComponent("ScanDiagnostics", isDirectory: true)
    }

    /// Yeni paket kökü: .../ScanDiagnostics/<tarih-saat>/diag
    static func newRoot() -> URL? {
        let fm = FileManager.default
        var base = baseDir
        do {
            try fm.createDirectory(at: base, withIntermediateDirectories: true,
                                   attributes: [.protectionKey: FileProtectionType.complete])
            var rv = URLResourceValues(); rv.isExcludedFromBackup = true
            try base.setResourceValues(rv)
        } catch { return nil }
        let f = DateFormatter(); f.dateFormat = "yyyyMMdd-HHmmss"; f.locale = Locale(identifier: "en_US_POSIX")
        let pkg = base.appendingPathComponent("headscan-" + f.string(from: Date()), isDirectory: true)
        return pkg.appendingPathComponent("diag", isDirectory: true)
    }

    /// Model kurma bittiğinde (ya da ekran kapanırken) kareleri ve model çıktısını pakete klonlar →
    /// paket tarama klasöründen bağımsız, kendi başına yeterli olur. Bitince `collected.json` yazılır.
    static func collect(diag: ScanDiagnostics, imagesDir: URL, outputDir: URL) {
        diag.flush()
        let fm = FileManager.default
        let pkg = diag.root.deletingLastPathComponent()
        let masked = imagesDir.deletingLastPathComponent().appendingPathComponent("ImagesMasked", isDirectory: true)
        for (src, name) in [(imagesDir, "Images"), (masked, "ImagesMasked"), (outputDir, "Model")] {
            guard fm.fileExists(atPath: src.path) else { continue }
            let dst = pkg.appendingPathComponent(name, isDirectory: true)
            try? fm.removeItem(at: dst)
            try? fm.copyItem(at: src, to: dst)
        }
        ScanDiagnostics.writeJSON(["collectedAt": ISO8601DateFormatter().string(from: Date())],
                                  to: pkg.appendingPathComponent("collected.json"))
    }

    /// Cihazda bekleyen (dışa aktarılıp silinmemiş) paketler, eskiden yeniye.
    static func pendingPackages() -> [URL] {
        ((try? FileManager.default.contentsOfDirectory(at: baseDir, includingPropertiesForKeys: nil)) ?? [])
            .filter { $0.lastPathComponent.hasPrefix("headscan-") }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    /// Paketi siler. YALNIZ operatör paketin ulaştığını onayladıktan sonra çağrılır.
    static func delete(package: URL) {
        guard package.deletingLastPathComponent().standardizedFileURL == baseDir.standardizedFileURL else { return }
        try? FileManager.default.removeItem(at: package)
    }

    enum ExportResult { case shared, cancelled, failed }

    /// Paketi zip'ler ve paylaşım sayfasını açar. Paket ASLA burada silinmez: paylaşım sayfasının
    /// "tamamlandı" demesi paketin karşıya ulaştığını kanıtlamaz (ör. panoya kopyala). Silme, operatör
    /// "ulaştı" onayını verince `delete(package:)` ile ayrıca yapılır. Yalnız geçici zip silinir.
    /// `prepare`: zip'lemeden önce (arka planda) çalışır — ör. bu oturumun karelerini pakete toplamak.
    @MainActor
    static func export(package: URL, prepare: (() -> Void)? = nil, done: @escaping (ExportResult) -> Void) {
        Task.detached(priority: .userInitiated) {
            prepare?()
            let zip = makeZip(of: package)
            await MainActor.run {
                guard let zip else { done(.failed); return }
                let vc = UIActivityViewController(activityItems: [zip], applicationActivities: nil)
                vc.completionWithItemsHandler = { _, completed, _, error in
                    try? FileManager.default.removeItem(at: zip)      // geçici zip; paket kalır
                    done(completed && error == nil ? .shared : (error == nil ? .cancelled : .failed))
                }
                guard let top = topViewController() else { try? FileManager.default.removeItem(at: zip); done(.failed); return }
                vc.popoverPresentationController?.sourceView = top.view
                vc.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.maxY - 80,
                                                                      width: 1, height: 1)
                top.present(vc, animated: true)
            }
        }
    }

    /// Klasörü sistemin zip'leyicisiyle (NSFileCoordinator .forUploading) arşivler.
    private static func makeZip(of dir: URL) -> URL? {
        var out: URL?
        var err: NSError?
        let dst = FileManager.default.temporaryDirectory.appendingPathComponent(dir.lastPathComponent + ".zip")
        try? FileManager.default.removeItem(at: dst)
        NSFileCoordinator().coordinate(readingItemAt: dir, options: .forUploading, error: &err) { zipURL in
            if (try? FileManager.default.copyItem(at: zipURL, to: dst)) != nil { out = dst }
        }
        return err == nil ? out : nil
    }

    @MainActor
    private static func topViewController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
        var vc = scene?.windows.first { $0.isKeyWindow }?.rootViewController
        while let p = vc?.presentedViewController { vc = p }
        return vc
    }
}

/// Tek paketin dışa aktarma / onaylı silme satırı. Silme düğmesi YALNIZ paylaşımdan sonra görünür
/// ve ayrıca onay ister.
@available(iOS 17.0, *)
struct DiagPackageBar: View {
    let package: URL
    let text: HeadScanText
    let tint: Color
    var prepare: (() -> Void)?
    var onDeleted: () -> Void = {}

    @State private var status: String?
    @State private var shared = false
    @State private var busy = false
    @State private var confirm = false

    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 8) {
                Button(action: {
                    busy = true; status = text.diagPreparing
                    HeadScanDiagnosticsIO.export(package: package, prepare: prepare) { r in
                        busy = false
                        switch r {
                        case .shared: shared = true; status = text.diagShared
                        case .cancelled: status = nil
                        case .failed: status = text.diagExportFailed
                        }
                    }
                }) {
                    Text(text.diagExport).font(.system(size: 14, weight: .semibold)).foregroundColor(.black)
                        .padding(.horizontal, 16).frame(height: 42).background(tint, in: Capsule())
                }
                .disabled(busy)
                if shared {
                    Button(action: { confirm = true }) {
                        Text(text.diagDeleteArrived).font(.system(size: 13, weight: .semibold)).foregroundColor(.white)
                            .padding(.horizontal, 14).frame(height: 42).background(.ultraThinMaterial, in: Capsule())
                    }
                }
            }
            Text(status ?? text.diagWarning)
                .font(.system(size: 11)).foregroundColor(.white.opacity(0.7))
                .multilineTextAlignment(.center).padding(.horizontal, 24)
        }
        .confirmationDialog(text.diagDeleteConfirm, isPresented: $confirm, titleVisibility: .visible) {
            Button(text.diagDelete, role: .destructive) {
                HeadScanDiagnosticsIO.delete(package: package)
                status = text.diagDeleted; shared = false
                onDeleted()
            }
        }
    }
}
