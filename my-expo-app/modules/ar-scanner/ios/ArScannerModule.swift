import ExpoModulesCore
import ARKit
import RealityKit
import SwiftUI
import UIKit

public class ArScannerModule: Module {

    public func definition() -> ModuleDefinition {
        Name("ArScanner")

        // Cihaz 3D tarama destekliyor mu?
        // Object Capture (LiDAR fotogrametri) VEYA TrueDepth face tracking.
        Function("isSupported") { () -> Bool in
            return Self.objectCaptureSupported() || ARFaceTrackingConfiguration.isSupported
        }

        // Object Capture (LiDAR) özel olarak destekleniyor mu?
        Function("isObjectCaptureSupported") { () -> Bool in
            return Self.objectCaptureSupported()
        }

        // Ön kamera (TrueDepth) rehberli tarama destekleniyor mu?
        Function("isFrontScanSupported") { () -> Bool in
            return ARFaceTrackingConfiguration.isSupported
        }

        // Tam kafa (360°) taraması destekleniyor mu? Arka kamera + LiDAR derinlik + fotogrametri.
        Function("isHeadScanSupported") { () -> Bool in
            return Self.headScanSupported()
        }

        // Tam kafa (360°) taraması — ikinci kişi hastanın etrafında döner (Faz 4).
        // lang: uygulama dili (tr/en/de/fa) — yerel ekran metinleri için.
        AsyncFunction("startHeadScan") { (lang: String?, promise: Promise) in
            DispatchQueue.main.async {
                guard let presenter = Self.topMostViewController() else {
                    promise.reject("E_NO_PRESENTER", "Aktif view controller bulunamadı.")
                    return
                }
                guard #available(iOS 17.0, *), Self.headScanSupported() else {
                    promise.reject("E_UNSUPPORTED", "Tam kafa taraması LiDAR'lı iPhone ve iOS 17 gerektirir.")
                    return
                }
                Self.presentHeadScan(from: presenter, lang: lang, unified: false, promise: promise)
            }
        }

        // Birleşik tarama: yüz + tam kafa tek akışta (ARKit konum takibi + tam çözünürlük kareler +
        // mm ölçek). Ön yay dolunca "yüz olarak" bitirilebilir. Eski native derlemede yoktur.
        AsyncFunction("startUnifiedScan") { (lang: String?, promise: Promise) in
            DispatchQueue.main.async {
                guard let presenter = Self.topMostViewController() else {
                    promise.reject("E_NO_PRESENTER", "Aktif view controller bulunamadı.")
                    return
                }
                guard #available(iOS 17.0, *), Self.headScanSupported() else {
                    promise.reject("E_UNSUPPORTED", "Bu tarama LiDAR'lı iPhone ve iOS 17 gerektirir.")
                    return
                }
                Self.presentHeadScan(from: presenter, lang: lang, unified: true, promise: promise)
            }
        }

        // Ön kamera (TrueDepth) rehberli tarama — Faz 1, modern kapsama rehberi.
        AsyncFunction("startFrontScan") { (promise: Promise) in
            DispatchQueue.main.async {
                guard let presenter = Self.topMostViewController() else {
                    promise.reject("E_NO_PRESENTER", "Aktif view controller bulunamadı.")
                    return
                }
                guard ARFaceTrackingConfiguration.isSupported else {
                    promise.reject("E_UNSUPPORTED", "Bu cihazda TrueDepth ön kamera yok.")
                    return
                }
                // FaceID yöntemi: anlık ARFaceGeometry + texture'lı OBJ (hızlı, başarılı)
                Self.presentTrueDepth(from: presenter, promise: promise)
            }
        }

        // Arka kamera REHBERLİ tarama (Faz B.1) — Vision pose + kapsama + fotogrametri
        AsyncFunction("startGuidedRearScan") { (promise: Promise) in
            DispatchQueue.main.async {
                guard let presenter = Self.topMostViewController() else {
                    promise.reject("E_NO_PRESENTER", "Aktif view controller bulunamadı.")
                    return
                }
                guard #available(iOS 17.0, *), ARWorldTrackingConfiguration.isSupported else {
                    promise.reject("E_UNSUPPORTED", "Bu cihaz world tracking desteklemiyor.")
                    return
                }
                Self.presentGuidedRear(from: presenter, lang: nil, accent: nil, promise: promise)
            }
        }

        // Aynı tarama, ekran metinleri uygulama dilinde (tr/en/de/fa), vurgu rengi panel renginde (hex). Ayrı ad:
        // eski native derlemede bu işlev yoktur, JS o zaman yukarıdakine düşer.
        AsyncFunction("startGuidedRearScanLocalized") { (lang: String?, accent: String?, promise: Promise) in
            DispatchQueue.main.async {
                guard let presenter = Self.topMostViewController() else {
                    promise.reject("E_NO_PRESENTER", "Aktif view controller bulunamadı.")
                    return
                }
                guard #available(iOS 17.0, *), ARWorldTrackingConfiguration.isSupported else {
                    promise.reject("E_UNSUPPORTED", "Bu cihaz world tracking desteklemiyor.")
                    return
                }
                Self.presentGuidedRear(from: presenter, lang: lang, accent: accent, promise: promise)
            }
        }

        // Tarama başlat. Object Capture varsa onu (yüksek kalite, LiDAR),
        // yoksa TrueDepth fallback'i kullanır.
        // Resolve: dosya path'leri dict'i · Vazgeç: null · Hata: reject
        AsyncFunction("startScan") { (promise: Promise) in
            DispatchQueue.main.async {
                guard let presenter = Self.topMostViewController() else {
                    promise.reject("E_NO_PRESENTER", "Aktif view controller bulunamadı.")
                    return
                }

                if #available(iOS 17.0, *), Self.objectCaptureSupported() {
                    Self.presentObjectCapture(from: presenter, promise: promise)
                } else if ARFaceTrackingConfiguration.isSupported {
                    Self.presentTrueDepth(from: presenter, promise: promise)
                } else {
                    promise.reject("E_UNSUPPORTED", "Bu cihaz 3D taramayı desteklemiyor (LiDAR veya TrueDepth gerekli).")
                }
            }
        }
    }

    // MARK: Object Capture (LiDAR)

    @available(iOS 17.0, *)
    private static func presentObjectCapture(from presenter: UIViewController, promise: Promise) {
        let dirs = ObjectCaptureDirs.make()
        var didResolve = false

        let flow = ObjectCaptureFlowView(dirs: dirs) { result in
            guard !didResolve else { return }
            didResolve = true

            // Modal'ı kapat
            presenter.dismiss(animated: true) {
                switch result {
                case .none:
                    promise.resolve(NSNull())
                case .some(.success(let outputDir)):
                    // OBJ bundle: obj + mtl + texture PNG (texture-mapped, keskin, viewer + exocad)
                    let obj = Self.firstFile(in: outputDir, ext: "obj")
                    let mtl = Self.firstFile(in: outputDir, ext: "mtl")
                    let png = Self.firstFile(in: outputDir, ext: "png")
                    guard let objPath = obj?.path else {
                        promise.reject("E_NO_OBJ", "OBJ dosyası üretilemedi.")
                        return
                    }
                    let stlPath = Self.makeSTL(fromOBJ: obj, in: outputDir)
                    // USDZ (texture gömülü) — reconstruction üretti; indirince renkli açılır
                    let usdzExists = FileManager.default.fileExists(atPath: dirs.outputUSDZ.path)
                    let dict: [String: Any] = [
                        "asciiSTL": NSNull(),
                        "binarySTL": stlPath,
                        "obj": objPath,
                        "mtl": mtl?.path ?? NSNull(),
                        "texturePNG": png?.path ?? NSNull(),
                        "usdz": usdzExists ? dirs.outputUSDZ.path : NSNull(),
                        "ply": NSNull(),
                    ]
                    promise.resolve(dict)
                case .some(.failure(let err)):
                    promise.reject("E_RECONSTRUCT_FAILED", err.localizedDescription)
                }
            }
        }

        let host = UIHostingController(rootView: flow)
        host.modalPresentationStyle = .fullScreen
        presenter.present(host, animated: true)
    }

    // MARK: Arka kamera rehberli (Faz B.1)

    @available(iOS 17.0, *)
    private static func presentGuidedRear(from presenter: UIViewController, lang: String?, accent: String?, promise: Promise) {
        let dirs = ObjectCaptureDirs.make()
        var didResolve = false
        let flow = GuidedRearCaptureView(dirs: dirs, text: GuidedRearText(lang: lang), accentHex: accent) { result in
            guard !didResolve else { return }
            didResolve = true
            presenter.dismiss(animated: true) {
                switch result {
                case .none:
                    promise.resolve(NSNull())
                case .some(.success(let outputDir)):
                    let obj = Self.firstFile(in: outputDir, ext: "obj")
                    let mtl = Self.firstFile(in: outputDir, ext: "mtl")
                    // Doku = MTL'nin map_Kd'si. Klasörde normal/AO haritaları da var; ilk png alınırsa
                    // yanlış harita (AO) yüklenebiliyordu.
                    let png = obj.flatMap { HeadMeshPostProcess.diffuseTexture(objURL: $0) }
                        ?? Self.firstFile(in: outputDir, ext: "png")
                    guard let objPath = obj?.path else {
                        promise.reject("E_NO_OBJ", "OBJ üretilemedi."); return
                    }
                    let stlPath = Self.makeSTL(fromOBJ: obj, in: outputDir)
                    // "Tekrar tara" yeni klasör açar → önizleme, dönen çıktı klasörünün yanındadır
                    let usdzPath = outputDir.deletingLastPathComponent()
                        .appendingPathComponent(dirs.outputUSDZ.lastPathComponent).path
                    let usdzExists = FileManager.default.fileExists(atPath: usdzPath)
                    promise.resolve([
                        "asciiSTL": NSNull(), "binarySTL": stlPath,
                        "obj": objPath,
                        "mtl": mtl?.path ?? NSNull(),
                        "texturePNG": png?.path ?? NSNull(),
                        "usdz": usdzExists ? usdzPath : NSNull(),
                        "ply": NSNull(),
                        "debugInfo": Self.infoPath(in: outputDir),
                    ] as [String: Any])
                case .some(.failure(let err)):
                    promise.reject("E_RECONSTRUCT_FAILED", err.localizedDescription)
                }
            }
        }
        let host = UIHostingController(rootView: flow)
        host.modalPresentationStyle = .fullScreen
        presenter.present(host, animated: true)
    }

    // MARK: Tam kafa (Faz 4)

    @available(iOS 17.0, *)
    private static func presentHeadScan(from presenter: UIViewController, lang: String?, unified: Bool, promise: Promise) {
        let dirs = ObjectCaptureDirs.make()
        var didResolve = false
        let flow = HeadScanView(dirs: dirs, text: HeadScanText(lang: lang), unified: unified) { result in
            guard !didResolve else { return }
            didResolve = true
            presenter.dismiss(animated: true) {
                switch result {
                case .none:
                    promise.resolve(NSNull())
                case .some(.success(let outputDir)):
                    guard let obj = Self.firstFile(in: outputDir, ext: "obj") else {
                        promise.reject("E_NO_OBJ", "OBJ üretilemedi."); return
                    }
                    let mtl = Self.firstFile(in: outputDir, ext: "mtl")
                    // Doku = MTL'nin map_Kd'si (çıktıda normal/AO haritaları da var)
                    let tex = HeadMeshPostProcess.diffuseTexture(objURL: obj)
                    let stlPath = Self.makeSTL(fromOBJ: obj, in: outputDir)
                    let usdzExists = FileManager.default.fileExists(atPath: dirs.outputUSDZ.path)
                    promise.resolve([
                        "asciiSTL": NSNull(), "binarySTL": stlPath,
                        "obj": obj.path,
                        "mtl": mtl?.path ?? NSNull(),
                        "texturePNG": tex?.path ?? NSNull(),
                        "usdz": usdzExists ? dirs.outputUSDZ.path : NSNull(),
                        "ply": NSNull(),
                        "debugInfo": Self.infoPath(in: outputDir),
                        "hdManifest": Self.hdInput(in: outputDir)?.manifest ?? NSNull(),
                        "hdPhotosDir": Self.hdInput(in: outputDir)?.photosDir ?? NSNull(),
                    ] as [String: Any])
                case .some(.failure(let err)):
                    promise.reject("E_RECONSTRUCT_FAILED", err.localizedDescription)
                }
            }
        }
        let host = UIHostingController(rootView: flow)
        host.modalPresentationStyle = .fullScreen
        presenter.present(host, animated: true)
    }

    // MARK: Ön kamera rehberli (Faz 1)

    @available(iOS 17.0, *)
    private static func presentFrontGuided(from presenter: UIViewController, promise: Promise) {
        let dirs = ObjectCaptureDirs.make()
        var didResolve = false

        let flow = FrontGuidedCaptureView(dirs: dirs) { result in
            guard !didResolve else { return }
            didResolve = true
            presenter.dismiss(animated: true) {
                switch result {
                case .none:
                    promise.resolve(NSNull())
                case .some(.success(let outputDir)):
                    let obj = Self.firstFile(in: outputDir, ext: "obj")
                    let mtl = Self.firstFile(in: outputDir, ext: "mtl")
                    let png = Self.firstFile(in: outputDir, ext: "png")
                    guard let objPath = obj?.path else {
                        promise.reject("E_NO_OBJ", "OBJ üretilemedi.")
                        return
                    }
                    promise.resolve([
                        "asciiSTL": NSNull(), "binarySTL": NSNull(),
                        "obj": objPath,
                        "mtl": mtl?.path ?? NSNull(),
                        "texturePNG": png?.path ?? NSNull(),
                        "usdz": NSNull(), "ply": NSNull(),
                    ] as [String: Any])
                case .some(.failure(let err)):
                    promise.reject("E_RECONSTRUCT_FAILED", err.localizedDescription)
                }
            }
        }
        let host = UIHostingController(rootView: flow)
        host.modalPresentationStyle = .fullScreen
        presenter.present(host, animated: true)
    }

    // MARK: TrueDepth fallback

    private static func presentTrueDepth(from presenter: UIViewController, promise: Promise) {
        let vc = FaceCaptureViewController()
        vc.modalPresentationStyle = .fullScreen
        vc.onFinish = { result in
            switch result {
            case .none:
                promise.resolve(NSNull())
            case .some(.success(let files)):
                // Köşe renkli PLY + varsa dokulu OBJ paketi (aynı klasörde; MTL dokuyu adıyla bağlar)
                let dict: [String: Any] = [
                    "asciiSTL": NSNull(),
                    "binarySTL": NSNull(),
                    "obj": files.obj?.path ?? NSNull(),
                    "mtl": files.mtl?.path ?? NSNull(),
                    "texturePNG": files.texture?.path ?? NSNull(),
                    "usdz": NSNull(),
                    "ply": files.ply.path,
                ]
                promise.resolve(dict)
            case .some(.failure(let err)):
                promise.reject("E_CAPTURE_FAILED", err.localizedDescription)
            }
        }
        presenter.present(vc, animated: true)
    }

    // MARK: Helpers

    private static func objectCaptureSupported() -> Bool {
        // ObjectCaptureSession.isSupported @MainActor-izole olduğu için nonisolated
        // context'ten çağrılamaz. LiDAR (scene reconstruction) varlığı, Object
        // Capture için yeterli ve doğru bir proxy — nonisolated API.
        guard #available(iOS 17.0, *) else { return false }
        return ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh)
    }

    private static func headScanSupported() -> Bool {
        guard #available(iOS 17.0, *) else { return false }
        return ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)
            && PhotogrammetrySession.isSupported
    }

    /// OBJ'den binary STL üretir, outputDir'e model.stl olarak yazar, path döner (yoksa NSNull).
    private static func makeSTL(fromOBJ obj: URL?, in outputDir: URL) -> Any {
        guard let objURL = obj,
              let data = STLExporter.binarySTLFromOBJ(objURL: objURL) else { return NSNull() }
        let stlURL = outputDir.appendingPathComponent("model.stl")
        guard (try? data.write(to: stlURL, options: .atomic)) != nil else { return NSNull() }
        return stlURL.path
    }

    /// Taramanın tanı kaydı (varsa). Depolamaya yüklenir, uygulamada görünmez.
    /// Yüksek detay girdisi (yalnız birleşik taramada yazılır): kayıt dosyası + karelerin klasörü.
    private static func hdInput(in dir: URL) -> (manifest: String, photosDir: String)? {
        let url = dir.appendingPathComponent(HeadScanHDInput.fileName)
        guard let input = HeadScanHDInput.read(from: url), let photos = input.photosDir,
              FileManager.default.fileExists(atPath: photos) else { return nil }
        return (url.path, photos)
    }

    private static func infoPath(in dir: URL) -> Any {
        let url = dir.appendingPathComponent("scan_info.json")
        return FileManager.default.fileExists(atPath: url.path) ? url.path : NSNull()
    }

    /// Bir klasörde verilen uzantıya sahip ilk dosyayı bulur (case-insensitive).
    private static func firstFile(in dir: URL, ext: String) -> URL? {
        let items = (try? FileManager.default.contentsOfDirectory(
            at: dir, includingPropertiesForKeys: nil)) ?? []
        return items.first { $0.pathExtension.lowercased() == ext.lowercased() }
    }

    private static func topMostViewController() -> UIViewController? {
        guard let scene = UIApplication.shared.connectedScenes
                .first(where: { $0.activationState == .foregroundActive }) as? UIWindowScene,
              let root = scene.windows.first(where: { $0.isKeyWindow })?.rootViewController else {
            return nil
        }
        var top = root
        while let presented = top.presentedViewController {
            top = presented
        }
        return top
    }
}
