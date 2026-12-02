import Foundation

// Supabase REST + Storage — yalnız işçinin gereksindiği çağrılar. Service role anahtarıyla
// çalışır (RLS'i aşar); anahtar yapılandırma dosyasından okunur, depoya girmez.

struct Job: Decodable {
    let id: String
    let lab_id: String
    let work_order_id: String
    let folder: String
    let attempts: Int
    let created_by: String?
}

struct Supabase {
    let url: URL
    let key: String
    static let bucket = "work-order-photos"

    private func request(_ path: String, method: String = "GET", body: Data? = nil,
                         contentType: String = "application/json", headers: [String: String] = [:]) -> URLRequest {
        var r = URLRequest(url: URL(string: url.absoluteString + path)!)
        r.httpMethod = method
        r.httpBody = body
        r.timeoutInterval = 600
        r.setValue(key, forHTTPHeaderField: "apikey")
        r.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        if body != nil { r.setValue(contentType, forHTTPHeaderField: "Content-Type") }
        for (k, v) in headers { r.setValue(v, forHTTPHeaderField: k) }
        return r
    }

    @discardableResult
    private func send(_ r: URLRequest) async throws -> Data {
        let (data, resp) = try await URLSession.shared.data(for: r)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else {
            throw NSError(domain: "Supabase", code: code, userInfo: [NSLocalizedDescriptionKey:
                "\(r.httpMethod ?? "") \(r.url?.path ?? "") → \(code): \(String(data: data.prefix(300), encoding: .utf8) ?? "")"])
        }
        return data
    }

    private func json(_ o: Any) -> Data { (try? JSONSerialization.data(withJSONObject: o)) ?? Data() }
    private func enc(_ path: String) -> String {
        path.split(separator: "/").map { $0.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? String($0) }
            .joined(separator: "/")
    }
    private static let iso = ISO8601DateFormatter()
    private var now: String { Self.iso.string(from: Date()) }

    // MARK: Kuyruk

    /// Yarıda kalmış işleri (işçi çöktü / Mac kapandı) yeniden sıraya alır; 3 denemeden sonra başarısız sayar.
    func recoverStale(olderThanMinutes m: Int) async {
        let cutoff = Self.iso.string(from: Date().addingTimeInterval(-Double(m) * 60))
        let q = "/rest/v1/scan_hd_jobs?status=eq.processing&started_at=lt.\(cutoff)"
        _ = try? await send(request(q + "&attempts=lt.3", method: "PATCH", body: json(["status": "queued"])))
        _ = try? await send(request(q + "&attempts=gte.3", method: "PATCH",
                                    body: json(["status": "failed", "error": "işçi yarıda kaldı", "finished_at": now])))
    }

    /// Yüklemesi yarıda kalmış işler (telefon kareleri bitiremedi): kareler silinir, iş kapatılır.
    func sweepAbandonedUploads(olderThanMinutes m: Int) async {
        let cutoff = Self.iso.string(from: Date().addingTimeInterval(-Double(m) * 60))
        guard let data = try? await send(request("/rest/v1/scan_hd_jobs?status=eq.uploading&created_at=lt.\(cutoff)&limit=20")),
              let jobs = try? JSONDecoder().decode([Job].self, from: data) else { return }
        for job in jobs {
            let prefix = "\(job.folder)/hd-input"
            guard let names = try? await list(prefix: prefix) else { continue }
            guard (try? await remove(names.map { "\(prefix)/\($0)" })) != nil else { continue }
            await finish(job, status: "failed", detail: nil, error: "yükleme yarıda kaldı", info: [:])
        }
    }

    /// Sıradaki işi alır. Başka bir işçi önce aldıysa nil döner.
    func claim(worker: String) async throws -> Job? {
        let data = try await send(request("/rest/v1/scan_hd_jobs?status=eq.queued&order=created_at.asc&limit=1"))
        guard let job = try JSONDecoder().decode([Job].self, from: data).first else { return nil }
        let patch = json(["status": "processing", "started_at": now, "worker": worker, "attempts": job.attempts + 1])
        let got = try await send(request("/rest/v1/scan_hd_jobs?id=eq.\(job.id)&status=eq.queued", method: "PATCH",
                                         body: patch, headers: ["Prefer": "return=representation"]))
        return try JSONDecoder().decode([Job].self, from: got).first
    }

    func finish(_ job: Job, status: String, detail: String?, error: String?, info: [String: Any]) async {
        var body: [String: Any] = ["status": status, "info": info]
        if status != "queued" { body["finished_at"] = now }
        if let detail { body["detail"] = detail }
        body["error"] = error ?? NSNull()
        _ = try? await send(request("/rest/v1/scan_hd_jobs?id=eq.\(job.id)", method: "PATCH", body: json(body)))
    }

    // MARK: Depo

    func list(prefix: String) async throws -> [String] {
        let body = json(["prefix": prefix, "limit": 1000, "sortBy": ["column": "name", "order": "asc"]])
        let data = try await send(request("/storage/v1/object/list/\(Self.bucket)", method: "POST", body: body))
        let rows = (try JSONSerialization.jsonObject(with: data) as? [[String: Any]]) ?? []
        return rows.compactMap { $0["name"] as? String }
    }

    func download(_ path: String, to dst: URL) async throws {
        let (tmp, resp) = try await URLSession.shared.download(for: request("/storage/v1/object/\(Self.bucket)/\(enc(path))"))
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else {
            throw NSError(domain: "Supabase", code: code, userInfo: [NSLocalizedDescriptionKey: "indirilemedi: \(path) (\(code))"])
        }
        try? FileManager.default.removeItem(at: dst)
        try FileManager.default.moveItem(at: tmp, to: dst)
    }

    func upload(_ file: URL, to path: String, contentType: String) async throws {
        var r = request("/storage/v1/object/\(Self.bucket)/\(enc(path))", method: "POST", body: nil,
                        headers: ["Content-Type": contentType, "x-upsert": "true"])
        r.httpBody = nil
        let (data, resp) = try await URLSession.shared.upload(for: r, fromFile: file)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else {
            throw NSError(domain: "Supabase", code: code, userInfo: [NSLocalizedDescriptionKey:
                "yüklenemedi: \(path) (\(code)) \(String(data: data.prefix(200), encoding: .utf8) ?? "")"])
        }
    }

    func remove(_ paths: [String]) async throws {
        guard !paths.isEmpty else { return }
        try await send(request("/storage/v1/object/\(Self.bucket)", method: "DELETE", body: json(["prefixes": paths])))
    }

    /// Sipariş eki kaydı — dosya siparişin Dosyalar sekmesinde görünür.
    func addOrderFile(job: Job, storagePath: String, caption: String) async throws {
        var row: [String: Any] = ["work_order_id": job.work_order_id, "storage_path": storagePath,
                                  "lab_id": job.lab_id, "caption": caption]
        if let u = job.created_by { row["uploaded_by"] = u }
        try await send(request("/rest/v1/work_order_photos", method: "POST", body: json(row)))
    }
}
