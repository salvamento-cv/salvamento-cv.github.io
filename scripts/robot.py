"""Robot de la app: recorre la web de la FSSCV, descarga los PDFs nuevos o cambiados,
los lee con parser.py, comprueba que no se pierde ninguna fila y actualiza los datos.

Uso: python scripts/robot.py [--max N] [--solo-recientes]
Se ejecuta en GitHub Actions (ver .github/workflows/robot.yml).
Escribe datos/estado.json (qué PDF se procesó y su huella) y datos/robot-log.json (resumen de la última ejecución).
"""
import hashlib, html, json, re, sys, tempfile, time, unicodedata
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

import pdfplumber

sys.path.insert(0, str(Path(__file__).parent))
import parser as P  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
DATOS = RAIZ / "datos"
LISTADO = "https://fsscv.es/proximas-competiciones/"
UA = "SalvamentoCV-robot/1.0 (+https://salvamento-cv.github.io; app no oficial)"
PAUSA = 2.0  # segundos entre peticiones, para no cargar la web de la federación
DOCS = ["Circular", "Dorsales", "Series", "Resultados"]
MESES = {m: i for i, m in enumerate(["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
                                     "septiembre", "octubre", "noviembre", "diciembre"], 1)}
log = {"inicio": datetime.now(timezone.utc).isoformat(timespec="seconds"), "nuevas": [], "procesadas": [],
       "pendientes": [], "errores": [], "sin_cambios": 0}


# ---------- red ----------
def es_fsscv(url):
    h = urlparse(url).hostname or ""
    return urlparse(url).scheme == "https" and (h == "fsscv.es" or h.endswith(".fsscv.es"))


def bajar(url, binario=False):
    if not es_fsscv(url):
        raise ValueError(f"dominio no permitido: {url}")
    time.sleep(PAUSA)
    with urlopen(Request(url, headers={"User-Agent": UA}), timeout=60) as r:
        data = r.read()
    return data if binario else data.decode("utf-8", "replace")


# ---------- lectura de páginas ----------
def texto(h):
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", h))).strip()


def enlaces_competiciones(h):
    urls = []
    for href in re.findall(r'href="([^"]+)"', h):
        u = urljoin(LISTADO, html.unescape(href)).split("#")[0]
        if es_fsscv(u) and re.search(r"/(competiciones|events)/[^/]+/?$", urlparse(u).path) and u not in urls:
            urls.append(u if u.endswith("/") else u + "/")
    return urls


def leer_competicion(url, h):
    meta = lambda prop: (re.search(rf'<meta[^>]+property="{prop}"[^>]+content="([^"]*)"', h) or
                         re.search(rf'<meta[^>]+content="([^"]*)"[^>]+property="{prop}"', h))
    m = meta("og:title")
    titulo = html.unescape(m.group(1)) if m else texto((re.search(r"<h1[^>]*>(.*?)</h1>", h, re.S) or [None, ""])[1])
    titulo = re.sub(r"\s*[|–-]\s*(FSSCV|Federaci[oó]n.*)$", "", titulo).strip()
    m = meta("og:image")
    cartel = html.unescape(m.group(1)) if m and es_fsscv(html.unescape(m.group(1))) else None
    docs = {}
    for href, cuerpo in re.findall(r'<a[^>]+href="([^"]+\.pdf)"[^>]*>(.*?)</a>', h, re.S | re.I):
        u = urljoin(url, html.unescape(href))
        if not es_fsscv(u):
            continue
        etiqueta = texto(cuerpo).lower()
        nombre = Path(urlparse(u).path).name.lower()
        for d in DOCS:
            if d not in docs and (etiqueta.startswith(d.lower()) or nombre.startswith(d.lower())):
                docs[d] = u
        if "Circular" not in docs and "circular" in etiqueta:
            docs["Circular"] = u
    t = texto(h)
    fecha = None
    m = re.search(r"(\d{1,2})\s*(?:de\s+)?(" + "|".join(MESES) + r")\s*(?:de\s+)?(\d{4})", t, re.I)
    if m:
        fecha = f"{m.group(3)}-{MESES[m.group(2).lower()]:02d}-{int(m.group(1)):02d}"
    return {"url": url, "titulo": titulo, "cartel": cartel, "docs": docs, "fecha": fecha}


# ---------- validación ----------
FILA_RES = re.compile(r"^\d+ [A-ZÁÉÍÓÚÑÜ].*(\d{2}:\d{2}:\d{2}|Baja|Descalificado|No presentado|Retirado)( \d+)?$")


def filas_pdf(pdf):
    with pdfplumber.open(pdf) as p:
        return sum(1 for pg in p.pages for l in (pg.extract_text() or "").splitlines() if FILA_RES.match(l.strip()))


def huella(b):
    return hashlib.sha256(b).hexdigest()[:16]


def slug(t):
    t = unicodedata.normalize("NFD", t.lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:40]


# ---------- proceso ----------
def procesar(comp, cal_e, estado):
    """Descarga los PDFs de una competición si han cambiado y regenera su JSON."""
    docs = comp["docs"]
    if not ("Resultados" in docs or "Series" in docs):
        return
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        cambios, huellas = False, {}
        for d in DOCS:
            if d not in docs:
                continue
            b = bajar(docs[d], binario=True)
            huellas[d] = huella(b)
            if estado.get(cal_e["id"], {}).get("huellas", {}).get(d) != huellas[d]:
                cambios = True
            (tmp / d.lower()).mkdir()
            (tmp / d.lower() / Path(urlparse(docs[d]).path).name).write_bytes(b)
        if not cambios and (DATOS / f"{cal_e['id']}.json").exists():
            log["sin_cambios"] += 1
            return
        data = P.build(tmp)
        leidas = sum(len(p["resultados"]) for p in data["pruebas"])
        res_pdf = next((tmp / "resultados").glob("*.pdf"), None) if (tmp / "resultados").exists() else None
        esperadas = filas_pdf(res_pdf) if res_pdf else 0
        if res_pdf and (esperadas == 0 or leidas != esperadas):
            estado[cal_e["id"]] = {"huellas": huellas, "estado": "pendiente", "motivo": f"filas PDF {esperadas}, leídas {leidas}"}
            log["pendientes"].append({"id": cal_e["id"], "titulo": cal_e["titulo"], "motivo": estado[cal_e["id"]]["motivo"]})
            return
        if data.get("piscina") is None:
            data["piscina"] = 25
        (DATOS / f"{cal_e['id']}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        estado[cal_e["id"]] = {"huellas": huellas, "estado": "ok", "resultados": leidas,
                               "fecha_proceso": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        log["procesadas"].append({"id": cal_e["id"], "titulo": cal_e["titulo"], "resultados": leidas})


def main():
    maximo = int(sys.argv[sys.argv.index("--max") + 1]) if "--max" in sys.argv else 999
    cal_p, est_p = DATOS / "calendario.json", DATOS / "estado.json"
    cal = json.loads(cal_p.read_text(encoding="utf-8"))
    estado = json.loads(est_p.read_text(encoding="utf-8")) if est_p.exists() else {}
    por_url = {e["url"]: e for e in cal}

    urls = enlaces_competiciones(bajar(LISTADO))
    log["competiciones_en_web"] = len(urls)
    for url in urls[:maximo]:
        try:
            comp = leer_competicion(url, bajar(url))
            e = por_url.get(url)
            if not e:
                fid = comp["fecha"] or datetime.now().strftime("%Y-%m-%d")
                y, mth = int(fid[:4]), int(fid[5:7])
                temp = f"{y}/{str(y+1)[2:]}" if mth >= 9 else f"{y-1}/{str(y)[2:]}"
                e = {"id": f"{fid}-{slug(comp['titulo'])}", "temporada": temp, "inicio": fid, "fin": fid, "horario": "",
                     "titulo": comp["titulo"], "categorias": "", "lugar": "", "url": url, "cartel": comp["cartel"]}
                cal.append(e); por_url[url] = e
                log["nuevas"].append({"id": e["id"], "titulo": e["titulo"]})
            if comp["docs"]:
                e["docs"] = {**e.get("docs", {}), **comp["docs"]}
            if not e.get("cartel") and comp["cartel"]:
                e["cartel"] = comp["cartel"]
            procesar(comp, e, estado)
        except Exception as ex:  # una competición rota no para al resto
            log["errores"].append({"url": url, "error": f"{type(ex).__name__}: {ex}"[:300]})

    cal.sort(key=lambda e: e["inicio"], reverse=True)
    cal_p.write_text(json.dumps(cal, ensure_ascii=False, indent=1), encoding="utf-8")
    est_p.write_text(json.dumps(estado, ensure_ascii=False, indent=1), encoding="utf-8")
    log["fin"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    (DATOS / "robot-log.json").write_text(json.dumps(log, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: (len(v) if isinstance(v, list) else v) for k, v in log.items()}, ensure_ascii=False))


if __name__ == "__main__":
    main()
