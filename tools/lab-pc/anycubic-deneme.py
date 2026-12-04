#!/usr/bin/env python3
"""Anycubic bulutundan YALNIZ OKUYAN tek seferlik deneme.

Yazıcıya komut göndermez, dosya yüklemez/silmez; yalnız GET istekleri yapar.
Uç noktalar ve imza düzeni topluluk projesinden alındı (WaresWichall/hass-anycubic_cloud, GPL-3.0);
gayriresmîdir, Anycubic değiştirirse çalışmayabilir.

Kullanım:
    ANYCUBIC_TOKEN='...' python3 anycubic-deneme.py
Anahtar ekrana yazılmaz, hiçbir yere kaydedilmez.
"""
import hashlib, json, os, sys, time, uuid, urllib.parse, urllib.request

TOKEN = os.environ.get("ANYCUBIC_TOKEN", "").strip().strip('"')
if not TOKEN:
    sys.exit("ANYCUBIC_TOKEN ortam değişkeni boş. Kullanım: ANYCUBIC_TOKEN='...' python3 anycubic-deneme.py")

API = "https://cloud-universe.anycubic.com/p/p/workbench/api"
AID = "f9b3528877c94d5c9c5af32245db46ef"
SEC = "0cf75926606049a3937f56b0373b99fb"
VER = "1.0.0"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36")


def headers():
    ts = str(int(time.time() * 1000))
    nonce = str(uuid.uuid1())
    sig = hashlib.md5(f"{AID}{ts}{VER}{SEC}{nonce}{AID}".encode()).hexdigest()
    return {
        "Xx-Device-Type": "web", "Xx-Is-Cn": "1", "Xx-Nonce": nonce,
        "Xx-Signature": sig, "Xx-Timestamp": ts, "Xx-Version": VER,
        "Content-Type": "application/json", "XX-Token": TOKEN, "XX-LANGUAGE": "US",
        "User-Agent": UA, "Origin": "https://uc.makeronline.com",
    }


def get(path, **params):
    url = f"{API}{path}" + (f"?{urllib.parse.urlencode(params)}" if params else "")
    req = urllib.request.Request(url, headers=headers(), method="GET")
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read().decode("utf-8", "replace"))
    except Exception as e:  # noqa: BLE001
        return {"_hata": f"{type(e).__name__}: {e}"}


def show(title, data, limit=4000):
    print(f"\n===== {title} =====")
    txt = json.dumps(data, ensure_ascii=False, indent=2)
    print(txt[:limit] + ("\n... (kısaltıldı)" if len(txt) > limit else ""))


user = get("/user/profile/userInfo")
ok = isinstance(user, dict) and user.get("code") in (1, 200) and user.get("data")
print("Giriş:", "BAŞARILI" if ok else "BAŞARISIZ", "| code =", user.get("code"), "| msg =", user.get("msg") or user.get("_hata"))
if not ok:
    sys.exit("Anahtar geçersiz ya da süresi dolmuş olabilir. Siteye yeniden girip yeni anahtar alın.")

printers = get("/work/printer/getPrinters")
show("YAZICILAR", printers)
show("YAZICI DURUMLARI", get("/work/printer/printersStatus"))

for p in (printers.get("data") or [])[:3]:
    pid = p.get("id")
    if pid:
        show(f"YAZICI BİLGİSİ id={pid}", get("/v2/printer/info", id=pid))

projects = get("/work/project/getProjects", page=1, limit=5)
show("SON BASKILAR (5)", projects)
plist = projects.get("data") or []
if isinstance(plist, list) and plist and plist[0].get("id"):
    show(f"EN SON BASKI DETAYI id={plist[0]['id']}", get("/v2/project/info", id=plist[0]["id"]))

print("\nBitti. Bu çıktıyı gönderebilirsiniz; anahtar içinde yer almıyor.")
