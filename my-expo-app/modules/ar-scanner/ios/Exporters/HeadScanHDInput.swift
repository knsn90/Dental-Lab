import Foundation
import simd

// Yüksek detaylı yeniden kurma girdisi.
//
// Telefonda model yalnız en düşük ayrıntıda kurulabilir (iOS, fotogrametride tek seviye sunar).
// Daha ayrıntılı model için aynı kareler bir Mac'te yeniden kurulur (tools/scan-hd-worker).
// Mac'in modeli telefondakiyle AYNI kafa çerçevesine (mm) oturtabilmesi için karelerin yanında
// şunlar gerekir: her karenin ARKit kamera konumu (HeadShotMeta) ve tarama çapası.
// Bu dosya o bilgiyi taşır; kareler ayrıca, kendi adlarıyla (shot_NNNN.jpg) yüklenir.

struct HeadScanHDInput: Codable {
    static let fileName = "hd_input.json"

    var version = 1
    /// Kareler arka planı karartılmış kopyalar mı? (telefondaki kurulumda kullanılan küme)
    let masked: Bool
    let anchorCenter: [Float]
    let anchorFront: [Float]
    let metas: [HeadShotMeta]
    /// Karelerin cihazdaki klasörü (yalnız yükleme için; Mac bu alanı kullanmaz)
    var photosDir: String?
    /// Telefondaki modelin oturtulduğu çerçeve (kullanılan çapa + merkez düzeltmesi). Mac aynısını
    /// uygular → iki model aynı koordinatlarda olur. Yoksa (hizasız tarama) Mac kendi hesaplar.
    var frameAnchorCenter: [Float]?
    var frameAnchorFront: [Float]?
    var frameShift: [Float]?

    var frame: HeadScanFrame? {
        guard let c = frameAnchorCenter, let f = frameAnchorFront, let s = frameShift,
              c.count == 3, f.count == 3, s.count == 3 else { return nil }
        return HeadScanFrame(anchor: HeadAnchor(center: SIMD3<Float>(c[0], c[1], c[2]),
                                                front: SIMD3<Float>(f[0], f[1], f[2])),
                             shift: SIMD3<Float>(s[0], s[1], s[2]))
    }
    mutating func setFrame(_ fr: HeadScanFrame?) {
        guard let fr else { return }
        frameAnchorCenter = [fr.anchor.center.x, fr.anchor.center.y, fr.anchor.center.z]
        frameAnchorFront = [fr.anchor.front.x, fr.anchor.front.y, fr.anchor.front.z]
        frameShift = [fr.shift.x, fr.shift.y, fr.shift.z]
    }

    init(masked: Bool, anchor: HeadAnchor, metas: [HeadShotMeta], photosDir: String?) {
        self.masked = masked
        anchorCenter = [anchor.center.x, anchor.center.y, anchor.center.z]
        anchorFront = [anchor.front.x, anchor.front.y, anchor.front.z]
        self.metas = metas
        self.photosDir = photosDir
    }

    var anchor: HeadAnchor? {
        guard anchorCenter.count == 3, anchorFront.count == 3 else { return nil }
        return HeadAnchor(center: SIMD3<Float>(anchorCenter[0], anchorCenter[1], anchorCenter[2]),
                          front: SIMD3<Float>(anchorFront[0], anchorFront[1], anchorFront[2]))
    }

    func write(to dir: URL) {
        guard let data = try? JSONEncoder().encode(self) else { return }
        try? data.write(to: dir.appendingPathComponent(Self.fileName), options: .atomic)
    }

    static func read(from url: URL) -> HeadScanHDInput? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        return try? JSONDecoder().decode(HeadScanHDInput.self, from: data)
    }
}
