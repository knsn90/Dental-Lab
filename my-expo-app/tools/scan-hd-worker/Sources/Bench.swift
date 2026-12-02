import Foundation
import simd

// Yerel karşılaştırma (Faz 1): telefondan dışa aktarılan tanı paketiyle, ağ / veritabanı / anahtar
// OLMADAN çalışır.
//
//   scan-hd-worker bench <paket> <çıktı> [--sets original,masked] [--details reduced,medium,full]
//
// <paket>: telefonun "Tanı paketini dışa aktar" zip'inin açılmış hâli (Images/, ImagesMasked/,
// Model/hd_input.json, diag/capture.json …).
//
// Her (küme × ayrıntı) için TEK kurulum yapılır (ayrı alt süreç → bellek her kurulumda sıfırlanır);
// kesim KAPALI (02_transformed) ve AÇIK (03_cropped) ağlar aynı kurulumdan çıkar → 6 kurulum, 12 ağ.
//
// Katı kip: istenen ayrıntı tutmazsa bir alttakine İNİLMEZ; kurulum "başarısız" yazılır. Aynı ayrıntıda
// yeni oturumla bir kez yeniden deneme (işçinin kendi davranışı) yapılabilir; rapora "attempt" olarak geçer.
//
// Ortak çerçeve: bütün kurulumlar aynı kafa çerçevesine (çapa + merkez düzeltmesi) oturtulur.
// Kaynak: paketteki Model/hd_input.json'un çerçevesi (telefonun kullandığı); yoksa ilk başarılı
// kurulumun çerçevesi ötekilere verilir. Rapor, karşılaştırmadan önce bunu ÖLÇEREK doğrular
// (çerçeve değerleri aynı mı + 02 ağları arası en yakın nokta uzaklığı).

enum Bench {
    struct Run {
        let set: String, detail: String
        var ok = false
        var error: String?
        var info: [String: Any] = [:]
        var stages: [String: Any] = [:]
        var seconds: Double = 0
        var work: URL
    }

    static func main(_ args: [String]) async -> Int32 {
        guard args.count >= 2 else {
            print("kullanım: scan-hd-worker bench <paket> <çıktı> [--sets original,masked] [--details reduced,medium,full]")
            return 2
        }
        let pkg = URL(fileURLWithPath: args[0], isDirectory: true)
        let out = URL(fileURLWithPath: args[1], isDirectory: true)
        var sets = ["original", "masked"], details = ["reduced", "medium", "full"]
        var i = 2
        while i + 1 < args.count {
            if args[i] == "--sets" { sets = args[i + 1].split(separator: ",").map(String.init) }
            if args[i] == "--details" { details = args[i + 1].split(separator: ",").map(String.init) }
            i += 2
        }
        // Katı kip: bilinmeyen ayrıntı adı sessizce "medium"a dönmesin
        let known = ["reduced", "medium", "full", "raw"]
        if let bad = details.first(where: { !known.contains($0) }) { print("bilinmeyen ayrıntı: \(bad) (\(known))"); return 2 }
        if let bad = sets.first(where: { !["original", "masked"].contains($0) }) { print("bilinmeyen küme: \(bad)"); return 2 }
        let fm = FileManager.default
        try? fm.createDirectory(at: out, withIntermediateDirectories: true)

        // Girdi kaydı: telefonun hd_input'u (çerçeve dahil) yoksa kurulum öncesi capture.json
        let hdURL = pkg.appendingPathComponent("Model").appendingPathComponent(HeadScanHDInput.fileName)
        let capURL = pkg.appendingPathComponent("diag").appendingPathComponent("capture.json")
        guard var base = HeadScanHDInput.read(from: hdURL) ?? HeadScanHDInput.read(from: capURL) else {
            log("paket okunamadı: \(hdURL.path) ya da \(capURL.path) yok"); return 2
        }
        var frameSource = base.frame != nil ? "package(phone)" : "none"
        log("çerçeve kaynağı: \(frameSource) · kümeler \(sets) · ayrıntılar \(details)")

        var runs: [Run] = []
        for set in sets {
            let src = pkg.appendingPathComponent(set == "masked" ? "ImagesMasked" : "Images", isDirectory: true)
            for detail in details {
                let name = "\(set)-\(detail)"
                let work = out.appendingPathComponent(name, isDirectory: true)
                var run = Run(set: set, detail: detail, work: work)
                try? fm.removeItem(at: work)
                let input = out.appendingPathComponent("_input-\(name)", isDirectory: true)
                defer { try? fm.removeItem(at: input) }   // yalnız bench'in kendi klonları
                do {
                    try prepareInput(from: src, to: input, base: base, masked: set == "masked")
                } catch {
                    run.error = "girdi hazırlanamadı: \(error.localizedDescription)"; runs.append(run)
                    log("\(name): \(run.error!)"); continue
                }
                log("\(name): kuruluyor (katı kip, ayrıntı \(detail))")
                let t0 = Date()
                let r = runOne(input: input, work: work, detail: detail)
                run.seconds = Date().timeIntervalSince(t0)
                run.ok = r.ok
                run.error = r.ok ? nil : (r.result["error"] as? String ?? "bilinmeyen")
                run.info = (r.result["info"] as? [String: Any]) ?? [:]
                let stagesURL = work.appendingPathComponent("diag/stages/stages.json")
                run.stages = (try? JSONSerialization.jsonObject(with: Data(contentsOf: stagesURL)) as? [String: Any]) ?? [:]
                log("\(name): \(r.ok ? "tamam" : "BAŞARISIZ — \(run.error!)") (\(Int(run.seconds)) sn)")
                // Paket çerçevesizse ilk başarılı kurulumun çerçevesi ötekilere sabitlenir
                if base.frame == nil, r.ok, let f = run.info["frameOut"] as? [String: Any],
                   let c = f["center"] as? [Double], let fr = f["front"] as? [Double], let s = f["shift"] as? [Double] {
                    base.frameAnchorCenter = c.map(Float.init); base.frameAnchorFront = fr.map(Float.init)
                    base.frameShift = s.map(Float.init)
                    frameSource = "first-success(\(name))"
                }
                runs.append(run)
            }
        }
        let report = buildReport(runs, frameSource: frameSource, package: pkg)
        ScanDiagnostics.writeJSON(report.json, to: out.appendingPathComponent("report.json"))
        try? report.md.write(to: out.appendingPathComponent("report.md"), atomically: true, encoding: .utf8)
        print(report.md)
        return runs.contains { $0.ok } ? 0 : 1
    }

    /// Kareleri (APFS klonu) + çerçeveli hd_input.json'u kurulum girdisine koyar. Paket DEĞİŞMEZ.
    static func prepareInput(from src: URL, to input: URL, base: HeadScanHDInput, masked: Bool) throws {
        let fm = FileManager.default
        try? fm.removeItem(at: input)
        try fm.createDirectory(at: input, withIntermediateDirectories: true)
        let shots = try fm.contentsOfDirectory(at: src, includingPropertiesForKeys: nil)
            .filter { HeadSampleStore.shotId(from: $0) != nil && $0.pathExtension.lowercased() == "jpg" }
        guard !shots.isEmpty else { throw Reconstruct.err("\(src.lastPathComponent) boş") }
        for s in shots { try fm.copyItem(at: s, to: input.appendingPathComponent(s.lastPathComponent)) }
        var hd = HeadScanHDInput(masked: masked, anchor: base.anchor ?? HeadAnchor(center: .zero, front: SIMD3<Float>(0, 0, 1)),
                                 metas: base.metas, photosDir: nil)
        hd.frameAnchorCenter = base.frameAnchorCenter; hd.frameAnchorFront = base.frameAnchorFront
        hd.frameShift = base.frameShift
        hd.write(to: input)
    }

    /// Tek kurulum ayrı süreçte (`bench-one`): katı, alt ayrıntıya inmez.
    static func runOne(input: URL, work: URL, detail: String) -> (ok: Bool, result: [String: Any]) {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: CommandLine.arguments[0])
        p.arguments = ["bench-one", input.path, work.path, detail]
        do { try p.run() } catch { return (false, ["error": "alt süreç başlatılamadı"]) }
        p.waitUntilExit()
        let url = work.appendingPathComponent("result.json")
        let result = (try? JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]) ?? [:]
        let ok = p.terminationStatus == 0 && (result["ok"] as? Bool) == true
        if !ok, result["error"] == nil {
            return (false, ["error": "kurucu beklenmedik biçimde kapandı (çıkış \(p.terminationStatus); bellek yetmemiş olabilir)"])
        }
        return (ok, result)
    }

    // MARK: Rapor

    static func buildReport(_ runs: [Run], frameSource: String, package: URL) -> (json: [String: Any], md: String) {
        var rows: [[String: Any]] = []
        var md = "# Tarama karşılaştırması (Faz 1)\n\nPaket: `\(package.lastPathComponent)` · çerçeve kaynağı: **\(frameSource)**\n\n"
        md += "| Küme | İstenen | Gerçek | Kesim | Köşe | Yüz | Sınır kenarı | Halka | Parça | Kutu (mm) | Atılan (hacim/kapak/adacık/ön) | Süre sn | fitScale | Kurulum kutusu | Deneme |\n"
        md += "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n"
        for r in runs {
            let crop = r.stages["crop"] as? [String: Any] ?? [:]
            let removed = "\(crop["removedVolume"] ?? "-")/\(crop["removedFlatCap"] ?? "-")/\(crop["removedIslands"] ?? "-")/\(crop["removedAnteriorZgt50mm"] ?? "-")"
            let fit = (r.stages["finalize_fitScale"] as? Double).map { String(format: "%.4f", $0) } ?? "-"
            for (label, key) in [("KAPALI", "02_transformed"), ("AÇIK", "03_cropped")] {
                let s = r.stages[key] as? [String: Any] ?? [:]
                let size = (s["bboxSizeMM"] as? [Double])?.map { String(format: "%.0f", $0) }.joined(separator: "×") ?? "-"
                var row: [String: Any] = ["set": r.set, "detailRequested": r.detail,
                                          "detailActual": r.ok ? r.detail : "none", "crop": key, "ok": r.ok,
                                          "seconds": r.seconds, "stats": s, "attempt": r.info["attempt"] ?? "-",
                                          "box": r.info["box"] ?? "-", "fitScale": r.stages["finalize_fitScale"] ?? "-"]
                if key == "03_cropped" { row["removed"] = crop }
                if let e = r.error { row["error"] = e }
                rows.append(row)
                md += "| \(r.set) | \(r.detail) | \(r.ok ? r.detail : "—") | \(label) | \(s["vertices"] ?? "-") | \(s["faces"] ?? "-") | "
                md += "\(s["boundaryEdges"] ?? "-") | \(s["boundaryLoops"] ?? "-") | \(s["components"] ?? "-") | \(size) | "
                md += "\(key == "03_cropped" ? removed : "") | \(Int(r.seconds)) | \(fit) | \(r.info["box"] ?? "-") | \(r.info["attempt"] ?? "-") |\n"
            }
        }
        let errors = runs.filter { !$0.ok }
        if !errors.isEmpty {
            md += "\n## Başarısız kurulumlar (katı kip: alt ayrıntıya inilmedi)\n\n"
            for r in errors { md += "- \(r.set)-\(r.detail): \(r.error ?? "?")\n" }
        }

        // Model kurucunun kendi kutusu: kesim KAPALI ağ yine de bu kutuyla kırpılmış olabilir
        md += "\n## Kurulum kutusu teması (kesim KAPALI ağın ham hâli)\n\n"
        md += "| Kurulum | Kutu düzlemine değen köşe | Bunlardan yüz önünde (z>50 mm) | Kutu kafa çerçevesinde (mm) | Sonuç |\n|---|---|---|---|---|\n"
        for r in runs {
            let b = r.stages["reconBox"] as? [String: Any] ?? [:]
            let lo = (b["boxCornersHeadFrameMinMM"] as? [Double])?.map { String(format: "%.0f", $0) }.joined(separator: ",") ?? "-"
            let hi = (b["boxCornersHeadFrameMaxMM"] as? [Double])?.map { String(format: "%.0f", $0) }.joined(separator: ",") ?? "-"
            md += "| \(r.set)-\(r.detail) | \(b["verticesOnBoxPlanes"] ?? "-") | \(b["anteriorOnBoxPlanes_zgt50mm"] ?? "-") | [\(lo)]…[\(hi)] | \(b["verdict"] ?? b["status"] ?? "-") |\n"
        }

        // Ortak çerçeve doğrulaması
        var frameCheck: [String: Any] = ["source": frameSource]
        let okRuns = runs.filter { $0.ok }
        let frames = okRuns.compactMap { r -> String? in
            guard let f = r.info["frameOut"] as? [String: Any] else { return nil }
            let all = ((f["center"] as? [Double]) ?? []) + ((f["front"] as? [Double]) ?? []) + ((f["shift"] as? [Double]) ?? [])
            return all.map { String(format: "%.5f", $0) }.joined(separator: ",")
        }
        frameCheck["identicalFrameValues"] = Set(frames).count <= 1 && frames.count == okRuns.count
        md += "\n## Ortak koordinat sistemi doğrulaması\n\n"
        md += "- Çerçeve değerleri (çapa + merkez düzeltmesi) bütün başarılı kurulumlarda aynı: **\(frameCheck["identicalFrameValues"]!)**\n"
        var nn: [[String: Any]] = []
        // Referans: en yoğun kesimsiz ağ (köşeden köşeye uzaklık seyrek referansta şişer)
        let ref = okRuns.max { (($0.stages["02_transformed"] as? [String: Any])?["faces"] as? Int ?? 0)
                              < (($1.stages["02_transformed"] as? [String: Any])?["faces"] as? Int ?? 0) }
        if let ref, let refMesh = MeshData.load(ref.work.appendingPathComponent("diag/stages/02_transformed").appendingPathComponent(objName(in: ref.work.appendingPathComponent("diag/stages/02_transformed")))) {
            md += "- Referans: \(ref.set)-\(ref.detail) (kesim KAPALI). Öteki ağların köşelerinden referansa en yakın uzaklık:\n\n"
            md += "| Ağ | medyan mm | p90 mm | eşleşmeyen (>20 mm) | Sonuç |\n|---|---|---|---|---|\n"
            for r in okRuns where r.work != ref.work {
                let dir = r.work.appendingPathComponent("diag/stages/02_transformed")
                guard let m = MeshData.load(dir.appendingPathComponent(objName(in: dir))) else { continue }
                var d = MeshStats.nearestDistances(m, refMesh, toMMa: 1, toMMb: 1)
                let med = d["medianMM"] as? Double ?? -1
                let sampled = Double(d["sampled"] as? Int ?? 1), un = Double(d["unmatched"] as? Int ?? 0)
                // Aynı çerçevede yüzey yüzeye oturur: medyan birkaç mm; büyük kayma = çerçeve farkı
                let pass = med >= 0 && med < 3 && un / max(1, sampled) < 0.2
                d["mesh"] = "\(r.set)-\(r.detail)"; d["pass"] = pass
                nn.append(d)
                md += "| \(r.set)-\(r.detail) | \(String(format: "%.2f", med)) | \(String(format: "%.2f", d["p90MM"] as? Double ?? -1)) | "
                md += "\(Int(un))/\(Int(sampled)) | \(pass ? "aynı çerçeve" : "**KONTROL ET**") |\n"
            }
        } else {
            md += "- Başarılı kurulum yok; uzaklık kontrolü yapılamadı.\n"
        }
        frameCheck["nearestToReference"] = nn
        md += "\nNot: kesim KAPALI = `02_transformed`, AÇIK = `03_cropped`; ikisi aynı kurulumdan. "
        md += "Atılan yüzler `03_removed.obj`, kesim hacmi `crop_volume.obj` (aynı çerçeve, mm). "
        md += "Hiçbir ağa düzeltme, yumuşatma ya da delik doldurma uygulanmadı.\n"
        return (["runs": rows, "frameCheck": frameCheck, "frameSource": frameSource], md)
    }

    static func objName(in dir: URL) -> String {
        ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? [])
            .first { $0.lowercased().hasSuffix(".obj") } ?? "model.obj"
    }
}
