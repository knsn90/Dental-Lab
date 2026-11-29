import Foundation
import RealityKit
import ImageIO
import UniformTypeIdentifiers
import simd

// Bir taramanın karelerinden yüksek ayrıntılı modeli kurar ve telefondaki modelle AYNI kafa
// çerçevesine (mm, +Y yukarı, +Z yüzün önü) oturtur. Akış telefondaki birleşik taramanın
// (HeadScanView.finishUnified) aynısıdır; hizalama ve kesme kodu oradan paylaşılır
// (modules/ar-scanner/ios/Exporters). Tek fark: ayrıntı seviyesi (.medium / .full — yalnız macOS).

enum Reconstruct {
    struct Output {
        var files: [URL] = []
        var info: [String: Any] = [:]
    }

    static func detail(_ name: String) -> PhotogrammetrySession.Request.Detail {
        switch name {
        case "full": return .full
        case "raw": return .raw
        case "reduced": return .reduced
        default: return .medium
        }
    }

    /// `inputDir`: shot_NNNN.jpg + hd_input.json. `workDir`: boş çalışma klasörü.
    @MainActor
    /// `diag`: verilirse (yalnız `bench`) her aşamanın ağı + ölçüleri oraya yazılır; işçi akışı vermez.
    static func run(inputDir: URL, workDir: URL, detailName: String, diag: URL? = nil) async throws -> Output {
        let fm = FileManager.default
        guard let input = HeadScanHDInput.read(from: inputDir.appendingPathComponent(HeadScanHDInput.fileName)),
              let anchor = input.anchor else {
            throw err("hd_input.json okunamadı")
        }
        // Model kurucuya yalnız kareler verilir (kayıt dosyası klasörde kalmasın).
        let photos = workDir.appendingPathComponent("Images", isDirectory: true)
        let outputDir = workDir.appendingPathComponent("Model", isDirectory: true)
        let checkpoint = workDir.appendingPathComponent("Snapshots", isDirectory: true)
        for d in [photos, outputDir, checkpoint] { try fm.createDirectory(at: d, withIntermediateDirectories: true) }
        let shots = try fm.contentsOfDirectory(at: inputDir, includingPropertiesForKeys: nil)
            .filter { HeadSampleStore.shotId(from: $0) != nil && $0.pathExtension.lowercased() == "jpg" }
        guard shots.count >= 8 else { throw err("yetersiz kare (\(shots.count))") }
        for s in shots {
            let dst = photos.appendingPathComponent(s.lastPathComponent)
            if !fm.fileExists(atPath: dst.path) { try fm.copyItem(at: s, to: dst) }
        }
        let have = Set(shots.compactMap { HeadSampleStore.shotId(from: $0) })
        let metas = input.metas.filter { have.contains($0.id) }.sorted { $0.id < $1.id }

        var info: [String: Any] = ["mode": "unified-hd", "detail": detailName, "shots": shots.count,
                                   "masked": input.masked]
        func makeSession() throws -> PhotogrammetrySession {
            var config = PhotogrammetrySession.Configuration(checkpointDirectory: checkpoint)
            config.featureSensitivity = .high
            config.sampleOrdering = .sequential
            return try PhotogrammetrySession(input: photos, configuration: config)
        }
        func modelExists() -> Bool {
            ((try? fm.contentsOfDirectory(at: outputDir, includingPropertiesForKeys: nil)) ?? [])
                .contains { $0.pathExtension.lowercased() == "obj" }
        }
        let started = Date()
        var session = try makeSession()
        let first = await ScanRecon.run(session, [.poses], alive: { true }) { _, f in log(String(format: "konumlar %3.0f%%", f * 100)) }
        var poses: [Int: PhotogrammetrySession.Pose] = [:]
        if let p = first.poses {
            for (sample, pose) in p.posesBySample {
                if let url = p.urlsBySample[sample], let id = HeadSampleStore.shotId(from: url) { poses[id] = pose }
            }
        }
        info["poses"] = poses.count

        var geometry: PhotogrammetrySession.Request.Geometry?
        if let g = HeadScanFinalizer.headBox(poses: poses, metas: metas, anchor: anchor, followHead: true) {
            geometry = g; info["box"] = "arkit"
        } else if let focus = ScanRecon.focus(first.poses) {
            geometry = ScanRecon.box(center: focus.center, half: focus.meanDistance * 0.5); info["box"] = "focus"
        } else { info["box"] = "none" }

        let d = detail(detailName)
        var last = -1
        let onModel: (ScanRecon.Kind, Double) -> Void = { kind, f in
            let pct = Int(f * 20) * 5
            if kind == .model, pct != last { last = pct; log("model \(pct)%") }
        }
        var attempt = "same-session"
        _ = await ScanRecon.run(session, [.modelFile(url: outputDir, detail: d, geometry: geometry)],
                                alive: { true }, progress: onModel)
        if !modelExists() {
            attempt = "new-session"
            session = try makeSession()
            _ = await ScanRecon.run(session, [.modelFile(url: outputDir, detail: d, geometry: geometry)],
                                    alive: { true }, progress: onModel)
        }
        info["attempt"] = attempt
        guard modelExists() else { throw err("model kurulamadı (\(detailName))") }
        info["reconstructSeconds"] = Int(Date().timeIntervalSince(started))

        let usdz = workDir.appendingPathComponent("preview_hd.usdz")
        let done = HeadScanFinalizer.finalize(outputDir: outputDir, usdz: usdz, poses: poses,
                                              metas: metas, anchor: anchor, followHead: true,
                                              fixedFrame: input.frame, diag: diag,
                                              reconBox: diag != nil ? geometry : nil)
        info.merge(done.info) { _, new in new }
        if let fr = done.frame {
            info["frameOut"] = ["center": [fr.anchor.center.x, fr.anchor.center.y, fr.anchor.center.z].map { Double($0) },
                                "front": [fr.anchor.front.x, fr.anchor.front.y, fr.anchor.front.z].map { Double($0) },
                                "shift": [fr.shift.x, fr.shift.y, fr.shift.z].map { Double($0) }]
        }
        // Hizasız model telefondakiyle aynı çerçevede değildir → sipariş eki olarak yüklenmez.
        guard (info["aligned"] as? Bool) == true else { throw err("model hizalanamadı (konum uyumu tutmadı)") }

        let items = try fm.contentsOfDirectory(at: outputDir, includingPropertiesForKeys: nil)
        guard let obj = items.first(where: { $0.pathExtension.lowercased() == "obj" }) else { throw err("OBJ yok") }
        var out = Output()
        out.files.append(obj)
        if let mtl = items.first(where: { $0.pathExtension.lowercased() == "mtl" }) { out.files.append(mtl) }
        if let tex = HeadMeshPostProcess.diffuseTexture(objURL: obj) {
            info["texture"] = shrinkTexture(tex, maxSide: 4096)
            out.files.append(tex)
        }
        if let stl = STL.binary(fromOBJ: obj) {
            let stlURL = outputDir.appendingPathComponent("model_hd.stl")
            try stl.write(to: stlURL, options: .atomic)
            out.files.append(stlURL)
        }
        if fm.fileExists(atPath: usdz.path) { out.files.append(usdz) }
        ScanRecon.writeInfo(info, to: outputDir)
        out.info = info
        return out
    }

    /// Tam ayrıntıda doku 8K gelebilir (onlarca MB; telefondaki görüntüleyici açamaz). En uzun kenar
    /// `maxSide`'ı aşıyorsa aynı ad ve biçimle küçültülür. Dönüş: son boyut "GxY".
    static func shrinkTexture(_ url: URL, maxSide: Int) -> String {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
              let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
              let w = props[kCGImagePropertyPixelWidth] as? Int, let h = props[kCGImagePropertyPixelHeight] as? Int
        else { return "?" }
        guard max(w, h) > maxSide else { return "\(w)x\(h)" }
        let opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true,
                                     kCGImageSourceThumbnailMaxPixelSize: maxSide,
                                     kCGImageSourceCreateThumbnailWithTransform: false]
        guard let small = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return "\(w)x\(h)" }
        let type: UTType = url.pathExtension.lowercased() == "png" ? .png : .jpeg
        let tmp = url.deletingLastPathComponent().appendingPathComponent("tex_small.tmp")
        guard let dst = CGImageDestinationCreateWithURL(tmp as CFURL, type.identifier as CFString, 1, nil) else { return "\(w)x\(h)" }
        CGImageDestinationAddImage(dst, small, [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary)
        guard CGImageDestinationFinalize(dst) else { return "\(w)x\(h)" }
        _ = try? FileManager.default.replaceItemAt(url, withItemAt: tmp)
        return "\(small.width)x\(small.height)"
    }

    static func err(_ m: String) -> NSError {
        NSError(domain: "ScanHD", code: 1, userInfo: [NSLocalizedDescriptionKey: m])
    }
}

func log(_ s: String) {
    let t = ISO8601DateFormatter().string(from: Date())
    FileHandle.standardError.write("[\(t)] \(s)\n".data(using: .utf8)!)
}
