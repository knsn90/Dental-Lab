import Foundation
import simd

// OBJ → ikili STL. Uygulamadaki STLExporter ARKit ağ türlerine bağlı olduğu için Mac'te
// derlenmez; biçim basit olduğundan işçi kendi yazıcısını taşır (çokgenler yelpaze üçgenlenir).
enum STL {
    static func binary(fromOBJ url: URL, header: String = "siman scan-hd STL") -> Data? {
        guard let text = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        var verts: [SIMD3<Float>] = []
        var tris: [(Int, Int, Int)] = []
        text.enumerateLines { line, _ in
            if line.hasPrefix("v ") {
                let p = line.dropFirst(2).split(separator: " ")
                if p.count >= 3, let x = Float(p[0]), let y = Float(p[1]), let z = Float(p[2]) {
                    verts.append(SIMD3<Float>(x, y, z))
                }
            } else if line.hasPrefix("f ") {
                let idx = line.dropFirst(2).split(separator: " ").compactMap { tok -> Int? in
                    guard let s = tok.split(separator: "/", omittingEmptySubsequences: false).first, let i = Int(s) else { return nil }
                    return i > 0 ? i - 1 : verts.count + i
                }
                if idx.count >= 3 { for k in 1..<(idx.count - 1) { tris.append((idx[0], idx[k], idx[k + 1])) } }
            }
        }
        guard !tris.isEmpty else { return nil }
        var data = Data(count: 80)
        let h = Array(header.utf8.prefix(80))
        data.replaceSubrange(0..<h.count, with: h)
        var n = UInt32(tris.count)
        withUnsafeBytes(of: &n) { data.append(contentsOf: $0) }
        data.reserveCapacity(84 + tris.count * 50)
        for (a, b, c) in tris {
            guard a >= 0, b >= 0, c >= 0, a < verts.count, b < verts.count, c < verts.count else { continue }
            let p0 = verts[a], p1 = verts[b], p2 = verts[c]
            var nrm = simd_cross(p1 - p0, p2 - p0)
            let len = simd_length(nrm)
            nrm = len > 0 ? nrm / len : SIMD3<Float>(0, 0, 1)
            for v in [nrm, p0, p1, p2] {
                var f = [v.x, v.y, v.z]
                f.withUnsafeMutableBytes { data.append(contentsOf: $0) }
            }
            data.append(contentsOf: [0, 0])
        }
        return data
    }
}
