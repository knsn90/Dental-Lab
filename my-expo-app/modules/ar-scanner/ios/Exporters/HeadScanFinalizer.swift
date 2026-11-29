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

    static func finalize(outputDir: URL, usdz: URL, poses: [Int: PhotogrammetrySession.Pose],
                         metas: [HeadShotMeta], anchor: HeadAnchor, followHead: Bool = false,
                         fixedFrame: HeadScanFrame? = nil)
        -> (url: URL?, info: [String: Any], frame: HeadScanFrame?) {
        var info: [String: Any] = ["posesMapped": poses.count]
        var frame: HeadScanFrame?
        let items = (try? FileManager.default.contentsOfDirectory(at: outputDir, includingPropertiesForKeys: nil)) ?? []
        guard let obj = items.first(where: { $0.pathExtension.lowercased() == "obj" }) else { return (nil, info, nil) }
        info["modelRaw"] = ScanRecon.objStats(obj)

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
                                                             fixedShift: fixedFrame?.shift)
                frame = HeadScanFrame(anchor: anchor, shift: r.centerShift)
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
        return (FileManager.default.fileExists(atPath: usdz.path) ? usdz : obj, info, frame)
    }
}
#endif
