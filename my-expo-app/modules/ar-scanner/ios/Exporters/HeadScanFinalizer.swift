import Foundation
import RealityKit
import simd

// Model kurulduktan sonraki adımlar: ARKit ↔ model kurucu konum uyumu, kafa kutusu, kafa
// çerçevesine taşıma + kesme + dışa aktarma.
//
// HeadScanView.swift'ten AYNEN taşındı (2026-11-25): aynı kod Mac'teki yüksek detay işçisinde
// (tools/scan-hd-worker) de derlenir; ARKit / UIKit'e bağlı hiçbir şey içermez. Karartma
// (yalnız iOS) HeadScanView.swift'teki uzantıda kaldı.

#if os(iOS) || os(macOS)
private extension simd_float4x4 {
    func transformPoint(_ p: SIMD3<Float>) -> SIMD3<Float> {
        let r = self * SIMD4<Float>(p, 1); return SIMD3<Float>(r.x, r.y, r.z) / r.w
    }
}

/// Modelin oturtulduğu kafa çerçevesi: kullanılan çapa (dünya) + kafa çerçevesinde uygulanan
/// merkez düzeltmesi (m). Yüksek detay işçisi aynı çerçeveyi kullansın diye girdiyle taşınır.
struct HeadScanFrame {
    let anchor: HeadAnchor
    let shift: SIMD3<Float>
}

@available(iOS 17.0, macOS 14.0, *)
enum HeadScanFinalizer {
    /// Kafa çerçevesine taşı + kes → USDZ (metre) → OBJ mm. Dönüş: önizleme URL'i.
    /// ARKit kamera konumlarıyla model kurucunun konumları arasındaki benzerlik (model → dünya).
    private static func fit(poses: [Int: PhotogrammetrySession.Pose], metas: [HeadShotMeta])
        -> (sim: Similarity, medianError: Float)? {
        var ms: [SIMD3<Float>] = [], ws: [SIMD3<Float>] = []
        let byId = Dictionary(metas.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        for (id, p) in poses.sorted(by: { $0.key < $1.key }) {
            if let m = byId[id] { ms.append(p.translation); ws.append(m.cameraCenter) }
        }
        guard let f = HeadMeshPostProcess.robustFit(model: ms, world: ws),
              f.medianError < 0.05, f.sim.scale > 0.2, f.sim.scale < 5 else { return nil }
        return (f.sim, f.medianError)
    }

    /// Canlı kişide baş tarama boyunca birkaç cm yer değiştirir; çapa ise odada sabittir. Kamera
    /// yolu uyumunun kalıntısı büyükse (> 1 cm; büstte ~0,4 cm) baş oynamış demektir: kutu ve kesim
    /// merkezi çapadan değil, kameraların ortak baktığı noktadan (= başın model içindeki yeri)
    /// alınır ve kutuya pay eklenir. Kalıntı küçükse (büst) hiçbir şey değişmez.
    /// 2026-11-20: kalıntı 2,7 cm, merkez düzeltmesi 6 cm sınırına dayanmış, başın arkası kesilmişti.
    static func followedAnchor(poses: [Int: PhotogrammetrySession.Pose], sim: Similarity, medianError: Float,
                               anchor: HeadAnchor) -> (anchor: HeadAnchor, pad: Float, moved: Bool) {
        guard medianError > 0.01,
              let focus = ScanFocus.from(positions: poses.values.map { $0.translation },
                                         forwards: poses.values.map { $0.rotation.act(SIMD3<Float>(0, 0, -1)) })
        else { return (anchor, 0, false) }
        let world = sim.apply(focus.center)
        guard simd_distance(world, anchor.center) < 0.15 else { return (anchor, 0, false) }
        return (HeadAnchor(center: world, front: anchor.front), min(2 * medianError, 0.05), true)
    }

    /// Model kurucunun kendi biriminde, kafanın çevresindeki kutu (baş + boyun, ~68 cm küp).
    static func headBox(poses: [Int: PhotogrammetrySession.Pose], metas: [HeadShotMeta],
                        anchor: HeadAnchor, followHead: Bool = false) -> PhotogrammetrySession.Request.Geometry? {
        guard let f = fit(poses: poses, metas: metas) else { return nil }
        let eff = followHead ? followedAnchor(poses: poses, sim: f.sim, medianError: f.medianError, anchor: anchor)
                             : (anchor: anchor, pad: Float(0), moved: false)
        let anchor = eff.anchor
        // Telefonda model en çok ~25 bin üçgenle kurulur; kutu ne kadar darsa başa o kadar ayrıntı düşer.
        // 42 cm küpte omuzlar ve yaka da kuruluyor, kırpınca başa 10,8 bin üçgen kalıyordu (2026-11-16).
        // Kutu artık BAŞIN biçiminde ve yönünde: kafa çerçevesinde sağ-sol ±15, ön-arka ±17 cm,
        // dikey −20…+19 cm (çapa birkaç cm sapabildiği için pay bırakılır; boynun üstü içeride,
        // omuzlar dışarıda). Model kurucu eksen-hizalı kutu istediğinden, bu kutunun 8 köşesi
        // model uzayına taşınıp onları saran kutu verilir.
        let toHead = HeadMeshPostProcess.worldToHead(anchor: anchor)   // p_kafa = R p_dünya + t
        let pad = SIMD3<Float>(repeating: eff.pad)
        let lo = SIMD3<Float>(-0.15, -0.20, -0.17) - pad, hi = SIMD3<Float>(0.15, 0.19, 0.17) + pad
        var corners: [SIMD3<Float>] = []
        for i in 0..<8 {
            let h = SIMD3<Float>(i & 1 == 0 ? lo.x : hi.x, i & 2 == 0 ? lo.y : hi.y, i & 4 == 0 ? lo.z : hi.z)
            let w = toHead.rotation.transpose * (h - toHead.translation)          // kafa → dünya
            corners.append((f.sim.rotation.transpose * (w - f.sim.translation)) / f.sim.scale)  // dünya → model
        }
        return ScanRecon.box(enclosing: corners)
    }

    /// Tanı: ham ağın (model birimi) kurulum kutusunun düzlemlerine değen köşeleri.
    static func boxContact(raw: MeshData, box: PhotogrammetrySession.Request.Geometry,
                           toHead: Similarity, shift: SIMD3<Float>) -> [String: Any] {
        let lo = box.bounds.min, hi = box.bounds.max
        let eps = simd_reduce_max(hi - lo) * 0.005
        let names = ["-x", "+x", "-y", "+y", "-z", "+z"]
        var perPlane = [Int](repeating: 0, count: 6)
        var contact = 0, anterior = 0
        var hlo = SIMD3<Float>(repeating: .greatestFiniteMagnitude), hhi = -hlo
        for i in 0..<8 {
            let c = SIMD3<Float>(i & 1 == 0 ? lo.x : hi.x, i & 2 == 0 ? lo.y : hi.y, i & 4 == 0 ? lo.z : hi.z)
            let h = (toHead.apply(box.transform.matrix.transformPoint(c)) - shift) * 1000
            hlo = simd_min(hlo, h); hhi = simd_max(hhi, h)
        }
        for p in raw.vertices {
            let q = box.transform.matrix.inverse.transformPoint(p)
            let d = [q.x - lo.x, hi.x - q.x, q.y - lo.y, hi.y - q.y, q.z - lo.z, hi.z - q.z]
            var touched = false
            for k in 0..<6 where d[k] < eps { perPlane[k] += 1; touched = true }
            if touched {
                contact += 1
                if (toHead.apply(p) - shift).z > 0.05 { anterior += 1 }
            }
        }
        var planes: [String: Int] = [:]
        for k in 0..<6 { planes[names[k]] = perPlane[k] }
        return ["verticesOnBoxPlanes": contact, "anteriorOnBoxPlanes_zgt50mm": anterior,
                "perPlaneModelAxes": planes, "toleranceModelUnits": Double(eps),
                "boxCornersHeadFrameMinMM": [hlo.x, hlo.y, hlo.z].map { Double($0) },
                "boxCornersHeadFrameMaxMM": [hhi.x, hhi.y, hhi.z].map { Double($0) },
                "verdict": anterior > 0 ? "KURULUM KUTUSU YÜZÜN ÖNÜNÜ KESMİŞ OLABİLİR" : "yüzün önünde kutu teması yok"]
    }

    static func finalize(outputDir: URL, usdz: URL, poses: [Int: PhotogrammetrySession.Pose],
                         metas: [HeadShotMeta], anchor: HeadAnchor, followHead: Bool = false,
                         fixedFrame: HeadScanFrame? = nil, diag: URL? = nil,
                         reconBox: PhotogrammetrySession.Request.Geometry? = nil)
        -> (url: URL?, info: [String: Any], frame: HeadScanFrame?) {
        var info: [String: Any] = ["posesMapped": poses.count]
        var frame: HeadScanFrame?
        let items = (try? FileManager.default.contentsOfDirectory(at: outputDir, includingPropertiesForKeys: nil)) ?? []
        guard let obj = items.first(where: { $0.pathExtension.lowercased() == "obj" }) else { return (nil, info, nil) }
        info["modelRaw"] = ScanRecon.objStats(obj)
        // Tanı (yalnız `diag` verilirse): her aşamanın ağı ayrı klasöre kopyalanır + ölçülür.
        // Üretim çıktısı (outputDir) bu kopyalardan etkilenmez; kesim/kurulum algoritması değişmez.
        let stagesDir = diag?.appendingPathComponent("stages", isDirectory: true)
        var stages: [String: Any] = [:]
        var rawCopy: URL?
        if let stagesDir {
            rawCopy = ScanDiagnostics.copyModelFiles(from: outputDir, to: stagesDir.appendingPathComponent("01_raw"))
            stages["01_raw"] = MeshStats.compute(obj, unit: "model")
        }

        var aligned = false
        do {
            if let f = fit(poses: poses, metas: metas) {
                info["fitScale"] = Double(f.sim.scale); info["fitMedianError"] = Double(f.medianError)
                var anchor = anchor
                if let fixedFrame {
                    // Yüksek detay: telefonun kullandığı çerçeve aynen uygulanır (iki model üst üste otursun)
                    anchor = fixedFrame.anchor; info["frame"] = "fixed"
                } else if followHead {
                    let eff = followedAnchor(poses: poses, sim: f.sim, medianError: f.medianError, anchor: anchor)
                    info["headMoved"] = eff.moved
                    if eff.moved {
                        info["anchorMove"] = Double(simd_distance(eff.anchor.center, anchor.center))
                        anchor = eff.anchor
                    }
                }
                let toHead = HeadMeshPostProcess.compose(HeadMeshPostProcess.worldToHead(anchor: anchor), after: f.sim)
                let r = try HeadMeshPostProcess.transformOBJ(at: obj, toHead: toHead, crop: true, unitScale: 1,
                                                             fixedShift: fixedFrame?.shift,
                                                             removedOut: stagesDir?.appendingPathComponent("03_removed.obj"))
                frame = HeadScanFrame(anchor: anchor, shift: r.centerShift)
                if let stagesDir, let rawCopy {
                    stages["crop"] = ["faceCountIn": r.faceCountIn, "faceCountOut": r.faceCountOut,
                                      "removedVolume": r.removedEllipsoid, "removedFlatCap": r.removedFlatCap,
                                      "removedIslands": r.removedIslands, "removedAnteriorZgt50mm": r.removedAnterior,
                                      "cropFallback": r.cropFallback,
                                      "centerShiftMM": [r.centerShift.x, r.centerShift.y, r.centerShift.z].map { Double($0 * 1000) }]
                    // 02: kesimSİZ, aynı kafa çerçevesinde (merkez düzeltmesi dahil), mm — 03 ile üst üste oturur
                    if let t = ScanDiagnostics.copyModelFiles(from: rawCopy.deletingLastPathComponent(),
                                                              to: stagesDir.appendingPathComponent("02_transformed")) {
                        let shifted = HeadMeshPostProcess.compose(
                            Similarity(scale: 1, rotation: matrix_identity_float3x3, translation: -r.centerShift), after: toHead)
                        _ = try? HeadMeshPostProcess.transformOBJ(at: t, toHead: shifted, crop: false, unitScale: 1000)
                        stages["02_transformed"] = MeshStats.compute(t, unit: "mm")
                    }
                    // 03: kesilmiş, mm
                    if let c = ScanDiagnostics.copyModelFiles(from: outputDir, to: stagesDir.appendingPathComponent("03_cropped")) {
                        _ = try? HeadMeshPostProcess.transformOBJ(at: c, toHead: .identity, crop: false, unitScale: 1000)
                        stages["03_cropped"] = MeshStats.compute(c, unit: "mm")
                    }
                    let removed = stagesDir.appendingPathComponent("03_removed.obj")
                    if FileManager.default.fileExists(atPath: removed.path) {
                        stages["03_removed"] = MeshStats.compute(removed, unit: "mm")
                    }
                    ScanDiagnostics.writeCropVolume(to: stagesDir.appendingPathComponent("crop_volume.obj"))
                    // Model kurucunun KENDİ kutusu: kesim kapalı olsa bile o kutu yüzü kesmiş olabilir.
                    // Ham ağın kutu yüzlerine değen köşeleri sayılır; değenlerden yüzün önünde olan
                    // (kafa çerçevesinde z > 50 mm) varsa kurulum kutusu yüzü kırpmış demektir.
                    if let reconBox, let raw = MeshData.load(rawCopy) {
                        stages["reconBox"] = Self.boxContact(raw: raw, box: reconBox, toHead: toHead, shift: r.centerShift)
                    } else {
                        stages["reconBox"] = ["status": reconBox == nil ? "kutusuz kuruldu" : "ham ağ okunamadı"]
                    }
                }
                info["centerShift"] = [r.centerShift.x, r.centerShift.y, r.centerShift.z].map { Double($0) }
                info["facesAfterCrop"] = r.faceCountOut
                aligned = true
            }
        } catch { aligned = false }
        info["aligned"] = aligned

        // USDZ metre biriminde (AR Quick Look gerçek boyut), OBJ/STL mm (diş CAD standardı)
        try? FileManager.default.removeItem(at: usdz)
        try? USDZExporter.export(objURL: obj, to: usdz)
        _ = try? HeadMeshPostProcess.transformOBJ(at: obj, toHead: .identity, crop: false,
                                                  unitScale: aligned ? 1000 : 1)
        info["model"] = ScanRecon.objStats(obj)
        if let stagesDir {
            if ScanDiagnostics.copyModelFiles(from: outputDir, to: stagesDir.appendingPathComponent("04_final")) != nil {
                stages["04_final"] = MeshStats.compute(obj, unit: aligned ? "mm" : "model")
            }
            stages["aligned"] = aligned
            stages["frame"] = "head: +Y yukari, +Z yuz onu, mm; 02/03/03_removed/crop_volume ayni cercevede"
            for k in ["fitScale", "fitMedianError", "headMoved", "anchorMove", "frame"] where info[k] != nil {
                stages["finalize_" + k] = info[k]
            }
            ScanDiagnostics.writeJSON(stages, to: stagesDir.appendingPathComponent("stages.json"))
        }
        return (FileManager.default.fileExists(atPath: usdz.path) ? usdz : obj, info, frame)
    }
}
#endif
