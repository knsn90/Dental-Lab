import Foundation
import simd

// Tanı ölçümleri: bir OBJ ağının sayısal özeti. Ağa DOKUNMAZ (yalnız okur).
// Telefonda (tanı modu) ve Mac'teki karşılaştırma aracında (tools/scan-hd-worker bench) aynı kod.
//
// Ölçüler: köşe/yüz sayısı, sınır kutusu, yüzey alanı + yoğunluk, sınır kenarı (tek yüzün
// kullandığı kenar = açık kenar), sınır halkası (her delik ve dış kenar bir halka), manifold
// olmayan kenar, bağlı parça sayısı.

struct MeshData {
    var vertices: [SIMD3<Float>] = []
    var faces: [[Int]] = []          // 0 tabanlı köşe indeksleri

    static func load(_ url: URL) -> MeshData? {
        guard let text = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        var m = MeshData()
        text.enumerateLines { line, _ in
            if line.hasPrefix("v ") {
                let p = line.dropFirst(2).split(whereSeparator: { $0 == " " || $0 == "\t" })
                if p.count >= 3, let x = Float(p[0]), let y = Float(p[1]), let z = Float(p[2]) {
                    m.vertices.append(SIMD3<Float>(x, y, z))
                }
            } else if line.hasPrefix("f ") {
                var idx: [Int] = []
                for tok in line.dropFirst(2).split(whereSeparator: { $0 == " " || $0 == "\t" }) {
                    guard let s = tok.split(separator: "/", omittingEmptySubsequences: false).first,
                          let raw = Int(s) else { continue }
                    idx.append(raw > 0 ? raw - 1 : m.vertices.count + raw)
                }
                if idx.count >= 3, idx.allSatisfy({ $0 >= 0 && $0 < m.vertices.count }) { m.faces.append(idx) }
            }
        }
        return m
    }
}

enum MeshStats {
    /// OBJ'nin ölçüleri. `unit`: dosyanın birimi ("mm" ya da "m") — alan/yoğunluk mm²'ye çevrilir.
    static func compute(_ url: URL, unit: String) -> [String: Any] {
        guard let m = MeshData.load(url) else { return ["error": "okunamadı"] }
        return compute(m, unit: unit)
    }

    static func compute(_ m: MeshData, unit: String) -> [String: Any] {
        var out: [String: Any] = ["vertices": m.vertices.count, "faces": m.faces.count, "unit": unit]
        guard !m.vertices.isEmpty else { return out }
        let toMM: Float = unit == "m" ? 1000 : 1
        // "model": model kurucunun kendi birimi (ölçeksiz) → anahtarlar MM eki taşımaz
        let sfx = unit == "model" ? "" : "MM"

        // Yalnız yüzlerin kullandığı köşelerden sınır kutusu
        var lo = SIMD3<Float>(repeating: .greatestFiniteMagnitude), hi = -lo
        var used = [Bool](repeating: false, count: m.vertices.count)
        for f in m.faces { for i in f { used[i] = true } }
        for (i, p) in m.vertices.enumerated() where used[i] { lo = simd_min(lo, p); hi = simd_max(hi, p) }
        if lo.x <= hi.x {
            out["bboxMin" + sfx] = [lo.x, lo.y, lo.z].map { Double($0 * toMM) }
            out["bboxMax" + sfx] = [hi.x, hi.y, hi.z].map { Double($0 * toMM) }
            out["bboxSize" + sfx] = [hi.x - lo.x, hi.y - lo.y, hi.z - lo.z].map { Double($0 * toMM) }
        }

        // Alan (yelpaze üçgenleme)
        var area: Double = 0
        for f in m.faces {
            let a = m.vertices[f[0]]
            for k in 1..<(f.count - 1) {
                area += Double(simd_length(simd_cross(m.vertices[f[k]] - a, m.vertices[f[k + 1]] - a))) * 0.5
            }
        }
        let areaMM2 = area * Double(toMM * toMM)
        if unit == "model" { out["area"] = area } else {
            out["areaMM2"] = areaMM2
            out["facesPerCM2"] = areaMM2 > 0 ? Double(m.faces.count) / (areaMM2 / 100) : 0
        }

        // Kenar kullanımı: anahtar = küçük<<32 | büyük
        var edgeUse: [UInt64: Int32] = [:]
        edgeUse.reserveCapacity(m.faces.count * 3)
        for f in m.faces {
            for k in 0..<f.count {
                let a = f[k], b = f[(k + 1) % f.count]
                let key = UInt64(min(a, b)) << 32 | UInt64(max(a, b))
                edgeUse[key, default: 0] += 1
            }
        }
        var boundary: [(Int, Int)] = []
        var nonManifold = 0
        for (key, n) in edgeUse {
            if n == 1 { boundary.append((Int(key >> 32), Int(key & 0xffff_ffff))) }
            else if n > 2 { nonManifold += 1 }
        }
        out["edges"] = edgeUse.count
        out["boundaryEdges"] = boundary.count
        out["nonManifoldEdges"] = nonManifold

        // Sınır halkaları: sınır kenarlarının oluşturduğu bağlı kümeler (dış kenar + her delik)
        var uf = UnionFind(m.vertices.count)
        for (a, b) in boundary { uf.union(a, b) }
        var loopRoots = Set<Int>()
        for (a, _) in boundary { loopRoots.insert(uf.find(a)) }
        out["boundaryLoops"] = loopRoots.count

        // Bağlı parçalar (yüz paylaşan köşeler)
        var cf = UnionFind(m.vertices.count)
        for f in m.faces { for k in 1..<f.count { cf.union(f[0], f[k]) } }
        var compSize: [Int: Int] = [:]
        for f in m.faces { compSize[cf.find(f[0]), default: 0] += 1 }
        out["components"] = compSize.count
        out["largestComponentFaces"] = compSize.values.max() ?? 0
        return out
    }

    /// `a`'nın köşelerinden `b`'nin köşelerine en yakın uzaklık dağılımı (mm). Ortak çerçeve kontrolü:
    /// iki ağ aynı yerdeyse medyan ~ağ aralığı kadardır (birkaç mm), çerçeve kaymışsa santimetreler.
    /// Izgara ile yaklaşık: `maxMM`'den uzak eşleşme "eşleşmedi" sayılır.
    static func nearestDistances(_ a: MeshData, _ b: MeshData, toMMa: Float, toMMb: Float,
                                 maxMM: Float = 20, samples: Int = 20000) -> [String: Any] {
        guard !a.vertices.isEmpty, !b.vertices.isEmpty else { return ["error": "boş ağ"] }
        let cell = maxMM
        func key(_ p: SIMD3<Float>) -> SIMD3<Int32> {
            SIMD3<Int32>(Int32((p.x / cell).rounded(.down)), Int32((p.y / cell).rounded(.down)), Int32((p.z / cell).rounded(.down)))
        }
        var grid: [SIMD3<Int32>: [SIMD3<Float>]] = [:]
        for v in b.vertices { let p = v * toMMb; grid[key(p), default: []].append(p) }
        let step = max(1, a.vertices.count / samples)
        var ds: [Float] = []
        var unmatched = 0
        var i = 0
        while i < a.vertices.count {
            let p = a.vertices[i] * toMMa
            let k = key(p)
            var best = Float.greatestFiniteMagnitude
            for dx: Int32 in -1...1 { for dy: Int32 in -1...1 { for dz: Int32 in -1...1 {
                if let list = grid[SIMD3<Int32>(k.x + dx, k.y + dy, k.z + dz)] {
                    for q in list { best = min(best, simd_distance(p, q)) }
                }
            } } }
            if best <= maxMM { ds.append(best) } else { unmatched += 1 }
            i += step
        }
        ds.sort()
        func pct(_ q: Double) -> Double { ds.isEmpty ? -1 : Double(ds[min(ds.count - 1, Int(Double(ds.count) * q))]) }
        return ["sampled": ds.count + unmatched, "unmatched": unmatched,
                "medianMM": pct(0.5), "p90MM": pct(0.9), "p99MM": pct(0.99), "maxMatchMM": Double(maxMM)]
    }
}

struct UnionFind {
    var parent: [Int32]
    init(_ n: Int) { parent = (0..<n).map { Int32($0) } }
    mutating func find(_ x: Int) -> Int {
        var r = x
        while Int(parent[r]) != r { r = Int(parent[r]) }
        var c = x
        while Int(parent[c]) != r { let n = Int(parent[c]); parent[c] = Int32(r); c = n }
        return r
    }
    mutating func union(_ a: Int, _ b: Int) {
        let ra = find(a), rb = find(b)
        if ra != rb { parent[rb] = Int32(ra) }
    }
}
