"""Vídeo en directo de cada canal de YouTube de una competición (campo "videos" de datos/previstas.json).

YouTube no deja incrustar de forma fiable "el directo del canal", pero sí un vídeo concreto. Este script abre
https://www.youtube.com/channel/<id>/live, que YouTube redirige al directo en marcha (o al próximo programado),
y apunta el id de ese vídeo en datos/videos.json. La app incrusta ese vídeo.

Se ejecuta desde un día antes hasta un día después de la competición. Lo llama robot.py.
"""
import json, re, time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen

DATOS = Path(__file__).resolve().parent.parent / "datos"
SALIDA = DATOS / "videos.json"
UA = "Mozilla/5.0 (compatible; SalvamentoCV/1.0; +https://salvamento-cv.github.io)"


def del_feed(canal):
    """Último vídeo publicado en el canal en las últimas 36 h (los directos aparecen en el RSS al empezar)."""
    req = Request(f"https://www.youtube.com/feeds/videos.xml?channel_id={canal}", headers={"User-Agent": UA})
    with urlopen(req, timeout=30) as r:
        xml = r.read().decode("utf-8", "replace")
    e = re.search(r"<entry>.*?<yt:videoId>([\w-]{11})</yt:videoId>.*?<title>([^<]*)</title>.*?<published>([^<]+)</published>", xml, re.S)
    if not e:
        return None
    pub = datetime.fromisoformat(e.group(3).replace("Z", "+00:00"))
    if datetime.now(timezone.utc) - pub > timedelta(hours=36):
        return None
    return {"id": e.group(1), "en_directo": None, "titulo": e.group(2)}


def video_en_directo(canal):
    # La cookie de consentimiento evita la página "Antes de ir a YouTube" que a veces sale en vez del vídeo.
    req = Request(f"https://www.youtube.com/channel/{canal}/live",
                  headers={"User-Agent": UA, "Accept-Language": "es-ES,es;q=0.9", "Cookie": "CONSENT=YES+1; SOCS=CAI"})
    with urlopen(req, timeout=30) as r:
        final = r.geturl()
        html = r.read(2_000_000).decode("utf-8", "replace")
    m = (re.search(r'rel="canonical" href="https://www\.youtube\.com/watch\?v=([\w-]{11})', html)
         or re.search(r'"videoDetails":\{"videoId":"([\w-]{11})"', html))
    if not m:
        print(f"  ({canal}: {final[:80]}, {len(html)} bytes, consent={'consent' in final})")
        return del_feed(canal)                       # plan B: el último vídeo del canal según su RSS
    vivo = '"isLiveNow":true' in html or '"isLive":true' in html
    t = re.search(r'<meta name="title" content="([^"]*)"', html)
    return {"id": m.group(1), "en_directo": vivo, "titulo": t.group(1) if t else ""}


def actualizar(ahora=None, log=None):
    """Devuelve True si ha cambiado datos/videos.json."""
    log = log if log is not None else {"errores": []}
    hoy = (ahora or datetime.now(timezone.utc)).date()
    prev = json.loads((DATOS / "previstas.json").read_text(encoding="utf-8"))["competiciones"]
    anterior = json.loads(SALIDA.read_text(encoding="utf-8")) if SALIDA.exists() else {}
    nuevo = dict(anterior)
    for x in prev:
        if not x.get("videos"):
            continue
        ini, fin = date.fromisoformat(x["inicio"]), date.fromisoformat(x.get("fin") or x["inicio"])
        if not (ini - timedelta(days=1) <= hoy <= fin + timedelta(days=1)):
            continue
        for v in x["videos"]:
            try:
                d = video_en_directo(v["canal"])
                time.sleep(1)
            except Exception as ex:
                log["errores"].append({"url": f"youtube:{v['canal']}", "error": f"{type(ex).__name__}: {ex}"[:200]})
                continue
            log.setdefault("videos_vistos", {})[v["nombre"]] = d["id"] if d else "sin directo"
            print(f"YouTube {v['nombre']}: {d['id'] + (' (en directo)' if d['en_directo'] else ' (último del RSS)' if d['en_directo'] is None else ' (programado o último)') if d else 'sin directo'}")
            if d:
                nuevo[v["canal"]] = d
    if nuevo == anterior:
        return False
    SALIDA.write_text(json.dumps(nuevo, ensure_ascii=False, indent=1), encoding="utf-8")
    return True


if __name__ == "__main__":
    log = {"errores": []}
    print(actualizar(log=log), log)
