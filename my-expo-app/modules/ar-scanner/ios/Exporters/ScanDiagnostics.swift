import Foundation
import simd

// Yerel tanı kaydı (Faz 1). VARSAYILAN KAPALI: yalnız operatör tarama ekranında açıkça açarsa
// oluşturulur; kapalıyken hiçbir kod yolu bu sınıfa dokunmaz (çağrılar `diag?.` ile korunur).
//
// Ne yazar (tarama klasörünün yanındaki `diag/` altına, YALNIZ cihazda; buluta hiçbir şey göndermez):
//   frames.jsonl      her çekilen kare: zaman damgaları (RGB / derinlik / fark), iç parametreler
//                     (RGB + derinlik çözünürlüğü), T_rgb, T_depth, yerçekimi, izleme durumu, hız,
//                     pozlama, kaydedildi mi
//   depth/            ham LiDAR derinliği (float32, m, satır öncelikli) + güven haritası (uint8 0/1/2)
//                     — güven eşiği UYGULANMADAN (üretim kodu düşük güveni sıfırlar; burada ham)
//   masks.jsonl       kare başına maske türü (ai / depth / none) + örtülen oran
//   masks/            maske (PGM, derinlik çözünürlüğünde; Önizleme ve çoğu görüntüleyici açar)
//   rejections.jsonl  çekim kapısının reddettiği anlar: neden değişimleri (zaman + neden)
//   summary.json      ret nedeni sayaçları + oturum özeti
//   capture.json      model kurulmadan önce: HeadScanHDInput (kare konumları + çapa)
//   stages/           model aşamaları (HeadScanFinalizer.finalize yazar): 01_raw, 02_transformed,
//                     03_cropped, 03_removed.obj, crop_volume.obj, 04_final, stages.json
//
// Aynı dosya Mac'teki karşılaştırma aracında da derlenir → ARKit/UIKit'e bağlı değildir.

final class ScanDiagnostics {
    let root: URL
    private let queue = DispatchQueue(label: "scan.diagnostics", qos: .utility)
    private var gateCounts: [String: Int] = [:]
    private var lastGate: String?
    private var frames = 0
    private let started = Date()

    init?(root: URL) {
        self.root = root
        let fm = FileManager.default
        do {
            for sub in ["depth", "masks", "stages"] {
                try fm.createDirectory(at: root.appendingPathComponent(sub, isDirectory: true),
                                       withIntermediateDirectories: true)
            }
        } catch { return nil }
        writeJSON(["version": 1, "createdAt": ISO8601DateFormatter().string(from: started),
                   "note": "Siman yerel tanı paketi — hasta verisi içerir; yalnız yetkili kişiyle paylaşın."],
                  name: "package.json")
    }

    // MARK: Kareler

    /// Kare kaydı (frames.jsonl'a bir satır). Değerler JSON'a uygun olmalı (sayı/metin/dizi).
    func recordFrame(_ row: [String: Any]) {
        queue.async { self.frames += 1; self.append(row, to: "frames.jsonl") }
    }

    /// Ham derinlik + güven haritası. Sıralı tampon kopyaları çağıran tarafta alınır (hızlı);
    /// diske yazma burada, arka planda.
    func saveDepth(id: Int, width: Int, height: Int, depth: [Float], confidence: [UInt8]?) {
        queue.async {
            let base = self.root.appendingPathComponent("depth").appendingPathComponent(String(format: "shot_%04d", id))
            depth.withUnsafeBufferPointer { try? Data(buffer: $0).write(to: base.appendingPathExtension("f32")) }
            if let confidence { try? Data(confidence).write(to: base.appendingPathExtension("conf.u8")) }
            self.append(["id": id, "width": width, "height": height, "depth": "f32 m row-major",
                         "confidence": confidence == nil ? "none" : "u8 0=low 1=medium 2=high"], to: "depth/index.jsonl")
        }
    }

    // MARK: Maskeler

    func recordMask(id: Int, type: String, coverage: Double, mask: [UInt8]?, width: Int, height: Int) {
        queue.async {
            var row: [String: Any] = ["id": id, "type": type, "coverage": coverage, "width": width, "height": height]
            if let mask, mask.count == width * height {
                let name = String(format: "shot_%04d.pgm", id)
                var data = Data("P5\n\(width) \(height)\n255\n".utf8)
                data.append(contentsOf: mask)
                try? data.write(to: self.root.appendingPathComponent("masks").appendingPathComponent(name))
                row["file"] = "masks/" + name
            }
            self.append(row, to: "masks.jsonl")
        }
    }

    // MARK: Çekim kapısı

    /// Kapı bir kareyi geçirmediğinde neden (her çağrı sayılır; yalnız neden DEĞİŞİNCE satır yazılır).
    func gate(_ reason: String, time: Double) {
        queue.async {
            self.gateCounts[reason, default: 0] += 1
            guard reason != self.lastGate else { return }
            self.lastGate = reason
            self.append(["t": time, "reason": reason], to: "rejections.jsonl")
        }
    }

    // MARK: Özet

    func writeSummary(_ extra: [String: Any]) {
        queue.async {
            var s = extra
            s["gateCounts"] = self.gateCounts
            s["framesRecorded"] = self.frames
            s["elapsedSeconds"] = Date().timeIntervalSince(self.started)
            self.writeJSON(s, name: "summary.json")
        }
    }

    /// Bekleyen bütün yazmalar bitene kadar bekler (dışa aktarmadan önce).
    func flush() { queue.sync {} }

    func writeJSON(_ obj: Any, name: String) { Self.writeJSON(obj, to: root.appendingPathComponent(name)) }

    // MARK: Yardımcılar

    private func append(_ row: [String: Any], to name: String) {
        guard let data = try? JSONSerialization.data(withJSONObject: Self.clean(row), options: [.sortedKeys]) else { return }
        let url = root.appendingPathComponent(name)
        if let h = try? FileHandle(forWritingTo: url) {
            h.seekToEndOfFile(); h.write(data); h.write(Data("\n".utf8)); try? h.close()
        } else {
            var d = data; d.append(Data("\n".utf8)); try? d.write(to: url)
        }
    }

    /// NaN/sonsuz ya da JSON'a girmeyen tür kaydı düşürmesin.
    static func clean(_ x: Any) -> Any {
        switch x {
        case let d as [String: Any]: return d.mapValues(clean)
        case let a as [Any]: return a.map(clean)
        case let n as Double: return n.isFinite ? n : "\(n)"
        case let n as Float: return n.isFinite ? Double(n) : "\(n)"
        case is Int, is Bool, is String: return x
        default: return "\(x)"
        }
    }

    static func writeJSON(_ obj: Any, to url: URL) {
        guard let data = try? JSONSerialization.data(withJSONObject: clean(obj), options: [.prettyPrinted, .sortedKeys])
        else { return }
        try? data.write(to: url, options: .atomic)
    }

    static func floats(_ m: simd_float4x4) -> [Double] {
        [m.columns.0, m.columns.1, m.columns.2, m.columns.3].flatMap { [Double($0.x), Double($0.y), Double($0.z), Double($0.w)] }
    }

    // MARK: Model aşamaları (finalize ve Mac aracı kullanır)

    /// Bir model klasörünün OBJ/MTL/doku dosyalarını `dst`'ye kopyalar (USDZ ve JSON hariç).
    @discardableResult
    static func copyModelFiles(from src: URL, to dst: URL) -> URL? {
        let fm = FileManager.default
        try? fm.removeItem(at: dst)
        guard (try? fm.createDirectory(at: dst, withIntermediateDirectories: true)) != nil else { return nil }
        var obj: URL?
        for u in (try? fm.contentsOfDirectory(at: src, includingPropertiesForKeys: nil)) ?? [] {
            let ext = u.pathExtension.lowercased()
            guard ["obj", "mtl", "png", "jpg", "jpeg"].contains(ext) else { continue }
            let d = dst.appendingPathComponent(u.lastPathComponent)
            try? fm.copyItem(at: u, to: d)
            if ext == "obj" { obj = d }
        }
        return obj
    }

    /// Kesimde tutulan hacim (elipsoit ∪ boyun silindiri), kafa çerçevesinde, mm. Görselde
    /// ağlarla üst üste açılıp kesimin yüze göre nerede durduğu görülür. Sabitler HeadMeshPostProcess'ten.
    static func writeCropVolume(to url: URL) {
        var out = "# Siman tani — kesim hacmi (elipsoit + boyun silindiri), kafa cercevesi, mm\n"
        var n = 0
        func v(_ p: SIMD3<Float>) { let q = p * 1000; out += "v \(q.x) \(q.y) \(q.z)\n"; n += 1 }
        let a = HeadMeshPostProcess.keepHeadSemiAxes, cy = HeadMeshPostProcess.keepHeadCenterY
        let seg = 32, rings = 16
        out += "g keep_ellipsoid\n"
        let base = n
        for i in 0...rings {
            let th = Float.pi * Float(i) / Float(rings)
            for j in 0..<seg {
                let ph = 2 * Float.pi * Float(j) / Float(seg)
                v(SIMD3<Float>(a.x * sin(th) * cos(ph), cy + a.y * cos(th), a.z * sin(th) * sin(ph)))
            }
        }
        for i in 0..<rings {
            for j in 0..<seg {
                let p0 = base + i * seg + j + 1, p1 = base + i * seg + (j + 1) % seg + 1
                out += "f \(p0) \(p1) \(p1 + seg) \(p0 + seg)\n"
            }
        }
        out += "g keep_neck\n"
        let nb = n, r = HeadMeshPostProcess.keepNeckRadius, below = HeadMeshPostProcess.keepNeckBelow
        for y in [Float(0), -below] {
            for j in 0..<seg {
                let ph = 2 * Float.pi * Float(j) / Float(seg)
                v(SIMD3<Float>(r * cos(ph), y, r * sin(ph)))
            }
        }
        for j in 0..<seg {
            let p0 = nb + j + 1, p1 = nb + (j + 1) % seg + 1
            out += "f \(p0) \(p1) \(p1 + seg) \(p0 + seg)\n"
        }
        try? out.write(to: url, atomically: true, encoding: .utf8)
    }
}
