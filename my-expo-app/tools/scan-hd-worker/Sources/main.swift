import Foundation
import RealityKit

// Siman yüksek detaylı tarama işçisi.
//
//   scan-hd-worker run                       kuyruğu izler (sürekli)
//   scan-hd-worker once                      sıradaki tek işi yapar, çıkar
//   scan-hd-worker local <girdi> <çıktı> [reduced|medium|full]
//                                            ağ olmadan, yerel klasörden kurar (deneme / alt süreç)
//   scan-hd-worker bench <paket> <çıktı> [--sets original,masked] [--details reduced,medium,full]
//                                            tanı paketiyle yerel karşılaştırma (ağ/anahtar YOK, katı kip)
//
// Yapılandırma: ~/.config/siman-scan-hd/config.json
//   { "supabaseUrl": "https://….supabase.co", "serviceRoleKey": "…", "detail": "medium", "pollSeconds": 30 }

struct Config: Decodable {
    let supabaseUrl: String
    let serviceRoleKey: String
    var detail: String?
    var pollSeconds: Int?

    static var path: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".config/siman-scan-hd/config.json")
    }
    static func load() -> Config? {
        guard let d = try? Data(contentsOf: path) else { return nil }
        return try? JSONDecoder().decode(Config.self, from: d)
    }
}

let caption = "3D Yüz Tarama (HD)"

func mime(_ url: URL) -> String {
    switch url.pathExtension.lowercased() {
    case "obj": return "model/obj"
    case "mtl": return "text/plain"
    case "png": return "image/png"
    case "jpg", "jpeg": return "image/jpeg"
    case "usdz": return "model/vnd.usdz+zip"
    case "stl": return "model/stl"
    default: return "application/octet-stream"
    }
}

/// Kurulumu ayrı süreçte çalıştırır: iş başına bellek sıfırlanır, kurucu çökerse izleyici ayakta kalır.
func runLocal(input: URL, work: URL, detail: String) -> (ok: Bool, result: [String: Any]) {
    let p = Process()
    p.executableURL = URL(fileURLWithPath: CommandLine.arguments[0])
    p.arguments = ["local", input.path, work.path, detail]
    do { try p.run() } catch { return (false, ["error": "alt süreç başlatılamadı: \(error.localizedDescription)"]) }
    p.waitUntilExit()
    let url = work.appendingPathComponent("result.json")
    let result = (try? JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]) ?? [:]
    let ok = p.terminationStatus == 0 && (result["ok"] as? Bool) == true
    if !ok, result["error"] == nil {
        return (false, ["error": "kurucu beklenmedik biçimde kapandı (çıkış \(p.terminationStatus))"])
    }
    return (ok, result)
}

func process(_ job: Job, api: Supabase, detail wanted: String) async {
    let fm = FileManager.default
    let base = fm.temporaryDirectory.appendingPathComponent("scan-hd-\(job.id)", isDirectory: true)
    try? fm.removeItem(at: base)
    defer { try? fm.removeItem(at: base) }
    let input = base.appendingPathComponent("input", isDirectory: true)
    let prefix = "\(job.folder)/hd-input"
    do {
        try fm.createDirectory(at: input, withIntermediateDirectories: true)
        let names = try await api.list(prefix: prefix)
        guard names.contains(HeadScanHDInput.fileName) else { throw Reconstruct.err("hd_input.json depoda yok") }
        log("iş \(job.id): \(names.count) dosya indiriliyor")
        for n in names { try await api.download("\(prefix)/\(n)", to: input.appendingPathComponent(n)) }

        // İstenen ayrıntı tutmazsa (bellek yetmedi vb.) bir alt seviyeyle yeniden denenir.
        let ladder = wanted == "full" ? ["full", "medium"] : [wanted]
        var done: (detail: String, result: [String: Any])?
        var lastError = "bilinmeyen hata"
        for d in ladder {
            let work = base.appendingPathComponent("work-\(d)", isDirectory: true)
            try fm.createDirectory(at: work, withIntermediateDirectories: true)
            log("iş \(job.id): kuruluyor (\(d))")
            let r = runLocal(input: input, work: work, detail: d)
            if r.ok { done = (d, r.result); break }
            lastError = (r.result["error"] as? String) ?? lastError
            log("iş \(job.id): \(d) tutmadı — \(lastError)")
        }
        guard let done, let files = done.result["files"] as? [String] else { throw Reconstruct.err(lastError) }

        // Sonuç telefondaki klasörün yanına: facescan-<ts>-hd/ (dosya adları OBJ→MTL→doku bağını korur)
        let outFolder = job.folder + "-hd"
        for f in files {
            let url = URL(fileURLWithPath: f)
            let path = "\(outFolder)/\(url.lastPathComponent)"
            try await api.upload(url, to: path, contentType: mime(url))
            try await api.addOrderFile(job: job, storagePath: path, caption: caption)
        }
        // Hasta yüz kareleri: iş bitti, depodan silinir.
        try? await api.remove(names.map { "\(prefix)/\($0)" })
        await api.finish(job, status: "done", detail: done.detail, error: nil,
                         info: (done.result["info"] as? [String: Any]) ?? [:])
        log("iş \(job.id): bitti (\(done.detail), \(files.count) dosya)")
    } catch {
        let msg = error.localizedDescription
        log("iş \(job.id): HATA — \(msg)")
        // Geçici hatada (ağ) yeniden denensin; 3. denemede kalıcı başarısız ve kareler silinir.
        if job.attempts >= 3 {   // claim, deneme sayısını artırılmış döndürür
            if let names = try? await api.list(prefix: prefix) { try? await api.remove(names.map { "\(prefix)/\($0)" }) }
            await api.finish(job, status: "failed", detail: nil, error: msg, info: [:])
        } else {
            await api.finish(job, status: "queued", detail: nil, error: msg, info: [:])
        }
    }
}

let args = CommandLine.arguments
guard args.count >= 2 else {
    print("kullanım: scan-hd-worker run | once | local <girdi> <çıktı> [reduced|medium|full] | bench <paket> <çıktı>")
    exit(2)
}
guard PhotogrammetrySession.isSupported else { print("Bu Mac model kurmayı desteklemiyor."); exit(3) }

switch args[1] {
case "bench":
    exit(await Bench.main(Array(args.dropFirst(2))))

case "local", "bench-one":
    guard args.count >= 4 else { print("kullanım: scan-hd-worker local <girdi> <çıktı> [ayrıntı]"); exit(2) }
    let work = URL(fileURLWithPath: args[3], isDirectory: true)
    try? FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
    var result: [String: Any]
    do {
        // bench-one: aşama ağları + ölçüler work/diag altına (yalnız karşılaştırma aracı)
        let out = try await Reconstruct.run(inputDir: URL(fileURLWithPath: args[2], isDirectory: true),
                                            workDir: work, detailName: args.count > 4 ? args[4] : "medium",
                                            diag: args[1] == "bench-one" ? work.appendingPathComponent("diag") : nil)
        result = ["ok": true, "files": out.files.map(\.path), "info": out.info]
    } catch {
        result = ["ok": false, "error": error.localizedDescription]
    }
    let ok = (result["ok"] as? Bool) == true
    if let d = try? JSONSerialization.data(withJSONObject: ScanDiagnostics.clean(result), options: [.prettyPrinted, .sortedKeys]) {
        try? d.write(to: work.appendingPathComponent("result.json"))
        if !ok { FileHandle.standardError.write(d) }
    }
    exit(ok ? 0 : 1)

case "run", "once":
    guard let cfg = Config.load(), let url = URL(string: cfg.supabaseUrl) else {
        print("Yapılandırma okunamadı: \(Config.path.path)"); exit(2)
    }
    let api = Supabase(url: url, key: cfg.serviceRoleKey)
    let worker = Host.current().localizedName ?? "mac"
    let detail = cfg.detail ?? "medium"
    log("işçi başladı (\(worker), ayrıntı: \(detail))")
    while true {
        await api.recoverStale(olderThanMinutes: 180)
        await api.sweepAbandonedUploads(olderThanMinutes: 360)
        do {
            if let job = try await api.claim(worker: worker) {
                await process(job, api: api, detail: detail)
                if args[1] == "once" { exit(0) }
                continue
            }
        } catch { log("kuyruk okunamadı: \(error.localizedDescription)") }
        if args[1] == "once" { log("sırada iş yok"); exit(0) }
        try? await Task.sleep(nanoseconds: UInt64(max(5, cfg.pollSeconds ?? 30)) * 1_000_000_000)
    }

default:
    print("bilinmeyen komut: \(args[1])"); exit(2)
}
