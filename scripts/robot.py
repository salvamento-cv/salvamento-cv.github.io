"""Robot de la app: recorre la web de la FSSCV, descarga los PDFs nuevos o cambiados,
los lee con parser.py, comprueba que no se pierde ninguna fila y actualiza los datos.

Uso: python scripts/robot.py --modo diario|directo [--max N]
  diario:  recorre la lista de competiciones de la federación (una vez al día).
  directo: solo actúa si hoy hay competición y estamos en su horario; consulta únicamente esa competición.
           Si no, termina sin hacer ninguna petición a la web de la federación.
Se ejecuta en GitHub Actions (ver .github/workflows/robot.yml).
Escribe datos/estado.json (qué PDF se procesó y su huella) y datos/robot-log.json (resumen de la última ejecución).
"""
import hashlib, html, json, os, re, sys, tempfile, time, unicodedata
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

import pdfplumber

sys.path.insert(0, str(Path(__file__).parent))
import parser as P  # noqa: E402
import playa as PY  # noqa: E402
import ranking_rfess as RK  # noqa: E402
import records_rfess as RC  # noqa: E402
import liveheats as LH  # noqa: E402
import youtube as YT  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
DATOS = RAIZ / "datos"
LISTADO = "https://fsscv.es/proximas-competiciones/"
UA = "SalvamentoCV-robot/1.0 (+https://salvamento-cv.github.io; app no oficial)"
PAUSA = 2.0  # segundos entre peticiones, para no cargar la web de la federación
DOCS = ["Circular", "Dorsales", "Series", "Resultados", "Preliminares", "Finales"]
SOLO_ROBOT = ("Preliminares", "Finales")   # se leen, pero no salen como botón en la app
MESES = {m: i for i, m in enumerate(["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
                                     "septiembre", "octubre", "noviembre", "diciembre"], 1)}
LECTOR = hashlib.sha256(b"".join((Path(__file__).parent / f).read_bytes() for f in ("parser.py", "playa.py"))).hexdigest()[:12]  # versión del lector
log = {"inicio": datetime.now(timezone.utc).isoformat(timespec="seconds"), "nuevas": [], "procesadas": [],
       "pendientes": [], "errores": [], "sin_cambios": 0}


# ---------- red ----------
PERMITIDOS = ("fsscv.es", "rfess.es")   # solo las webs de la federación valenciana y la española


def es_fsscv(url):
    h = urlparse(url).hostname or ""
    return urlparse(url).scheme == "https" and any(h == d or h.endswith("." + d) for d in PERMITIDOS)


def bajar_si_cambia(url, previo):
    """Descarga solo si el archivo ha cambiado (ETag / Last-Modified). Devuelve (bytes|None, cabeceras)."""
    if not es_fsscv(url):
        raise ValueError(f"dominio no permitido: {url}")
    h = {"User-Agent": UA}
    if previo.get("etag"): h["If-None-Match"] = previo["etag"]
    if previo.get("lm"): h["If-Modified-Since"] = previo["lm"]
    time.sleep(PAUSA)
    try:
        with urlopen(Request(url, headers=h), timeout=60) as r:
            return r.read(), {"etag": r.headers.get("ETag"), "lm": r.headers.get("Last-Modified")}
    except HTTPError as e:
        if e.code == 304:
            return None, previo
        raise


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


NOMBRES_PROPIOS = ["Liga Española de Clubes", "Jocs Esportius", "Full Life Guard", "Full Lifeguard Cup", "Open", "Trofeo de Navidad",
                   "Campeonato Autonómico", "Cpto. Autonómico", "Copa Autonómica", "Circuito de Playa", "Comunidad Valenciana",
                   "Jornada", "Trofeo", "Cup", "Distancias Cortas", "Heroes Open Rescue", "Beach", "Pool", "FSSCV", "RFESS"]


def bonito(t):
    """Pasa a minúsculas los títulos escritos todo en mayúsculas, respetando números romanos y nombres propios."""
    letras = [c for c in t if c.isalpha()]
    if not letras or sum(c.isupper() for c in letras) / len(letras) < 0.7:
        return t
    t = t.lower()
    t = re.sub(r"\b(i{1,3}|iv|v|vi{1,3}|ix|x)\b", lambda m: m.group(1).upper(), t)
    for n in NOMBRES_PROPIOS:
        t = re.sub(re.escape(n.lower()), n, t)
    t = t.replace(" – ", ", ").replace(" - ", ", ")
    return t[:1].upper() + t[1:]


def records_batidos(h):
    """Tabla "Récords batidos" de la página de un campeonato de la RFESS (nadador o relevo, club, categoría, sexo, prueba, tiempos)."""
    m = re.search(r"R[ÉE]CORDS\s+BATIDOS.*?(<table.*?</table>)", h, re.S | re.I)
    if not m:
        return []
    out = []
    for fila in re.findall(r"<tr[^>]*>(.*?)</tr>", m.group(1), re.S):
        celdas = re.findall(r"<td[^>]*>(.*?)</td>", fila, re.S)
        if len(celdas) < 8:
            continue
        nombres = [texto(x) for x in re.split(r"<br\s*/?>", celdas[1]) if texto(x)]
        t = lambda x: (lambda m: round(int(m[1]) * 60 + int(m[2]) + int(m[3]) / 100, 2) if m else None)(re.search(r"(\d+)\D+(\d+)\D+(\d+)", texto(x)))
        out.append({"nombres": nombres, "club": texto(celdas[2]), "categoria": texto(celdas[3]), "sexo": texto(celdas[4]),
                    "prueba": texto(celdas[5]), "segundos": t(celdas[6]), "anterior": t(celdas[7])})
    return out


def leer_competicion(url, h):
    meta = lambda prop: (re.search(rf'<meta[^>]+property="{prop}"[^>]+content="([^"]*)"', h) or
                         re.search(rf'<meta[^>]+content="([^"]*)"[^>]+property="{prop}"', h))
    m = meta("og:title")
    titulo = html.unescape(m.group(1)) if m else texto((re.search(r"<h1[^>]*>(.*?)</h1>", h, re.S) or [None, ""])[1])
    titulo = re.sub(r"\s*[|–-]\s*(FSSCV|Federaci[oó]n.*)$", "", titulo).strip()
    titulo = bonito(titulo)
    m = meta("og:image")
    cartel = html.unescape(m.group(1)) if m and es_fsscv(html.unescape(m.group(1))) else None
    if not cartel:  # la web no usa og:image: primera imagen del contenido que no sea un logo
        cands = []
        for tag in re.findall(r"<img\b[^>]*>", h, re.I):
            src = re.search(r'(?:data-src|src)="([^"]+)"', tag)
            if not src:
                continue
            u = urljoin(url, html.unescape(src.group(1)))
            nom = Path(urlparse(u).path).name.lower()
            if "/wp-content/uploads/" in u and es_fsscv(u) and not re.search(r"logo|icon|favicon|banner|patrocin", nom):
                cands.append(re.sub(r"-\d+x\d+(?=\.\w+$)", "", u))  # quita el sufijo de miniatura
        cartel = next((c for c in cands if "cartel" in c.lower()), cands[0] if cands else None)
    docs, partes = {}, {"Resultados": [], "Series": [], "Preliminares": [], "Finales": []}
    for href, cuerpo in re.findall(r'<a[^>]+href="([^"]+\.pdf)"[^>]*>(.*?)</a>', h, re.S | re.I):
        u = urljoin(url, html.unescape(href))
        if not es_fsscv(u):
            continue
        etiqueta = texto(cuerpo).lower()
        nombre = Path(urlparse(u).path).name.lower()
        # La RFESS, durante el campeonato, publica un PDF por prueba en una tabla con enlaces "VER"
        if "rfess.es" in u and re.match(r"\d{1,3}[-_]", nombre):
            if "preliminar" in nombre and u not in partes["Preliminares"]:
                partes["Preliminares"].append(u)
            elif "final" in nombre and "resultado" not in nombre and u not in partes["Finales"]:
                partes["Finales"].append(u)   # composición de finales (quién nada la final y en qué calle)
            elif "resultados" in nombre and u not in partes["Resultados"]:
                partes["Resultados"].append(u)
            elif re.search(r"listas?de?salidas?|listas?-de-salidas?", nombre) and u not in partes["Series"]:
                partes["Series"].append(u)
            continue
        if etiqueta.startswith("lista de salidas") and "Series" not in docs:   # así llama la RFESS a las series
            docs["Series"] = u
        if "rfess.es" in u and "resultados" in (etiqueta + nombre) and re.search(r"espa[ñn]a|nacional", etiqueta):
            docs["Resultados"] = u   # la RFESS publica varios: preferimos el del Campeonato de España
        for d in DOCS:
            if d not in docs and (etiqueta.startswith(d.lower()) or nombre.startswith(d.lower())):
                docs[d] = u
        if "Circular" not in docs and "circular" in etiqueta:
            docs["Circular"] = u
    # Si no hay PDF con todo junto, se leen las pruebas sueltas (en orden de número)
    orden = lambda u: int(re.match(r"\d+", Path(urlparse(u).path).name).group(0))
    sueltas = {}
    for d in ("Resultados", "Series", "Preliminares", "Finales"):
        if partes[d] and d not in docs:
            sueltas[d] = sorted(partes[d], key=orden)
            docs[d] = sueltas[d][0]
    t = texto(h)
    fecha = None
    m = re.search(r"(\d{1,2})\s*(?:de\s+)?(" + "|".join(MESES) + r")\s*(?:de\s+)?(\d{4})", t, re.I)
    if m:
        fecha = f"{m.group(3)}-{MESES[m.group(2).lower()]:02d}-{int(m.group(1)):02d}"
    hm = re.search(r"(\d{1,2}:\d{2})\s*(?:-|–|—|a)\s*(\d{1,2}:\d{2})", t)
    horario = f"{hm.group(1)}–{hm.group(2)}" if hm else ""
    lm = (re.search(r'class="[^"]*venue[^"]*"[^>]*>\s*(?:<a[^>]*>)?([^<]{4,80})<', h, re.I) or
          re.search(r'href="[^"]*/(?:recinto|venue|lugar)/[^"]*"[^>]*>([^<]{4,80})<', h, re.I))
    lugar = html.unescape(lm.group(1)).strip() if lm else ""
    cats = [c for c in ["Benjamín", "Alevín", "Infantil", "Cadete", "Juvenil", "Júnior", "Absoluta", "Máster"]
            if re.search(c[:5].lower() if c != "Júnior" else "j[uú]nior", unicodedata.normalize("NFC", titulo.lower()).replace("benjamin", "benjamín").replace("alevin", "alevín"))]
    categorias = (", ".join(cats[:-1]) + " y " + cats[-1]).capitalize() if len(cats) > 1 else (cats[0] if cats else "")
    try:
        records = records_batidos(h) if "rfess.es" in url else []
    except Exception:   # la tabla de récords nunca para la lectura de la competición
        records = []
    return {"url": url, "titulo": titulo, "cartel": cartel, "docs": docs, "partes": sueltas, "fecha": fecha, "records": records,
            "horario": horario, "lugar": lugar, "categorias": categorias}


# ---------- validación ----------
FILA_RES = re.compile(r"^\d+ [A-ZÁÉÍÓÚÑÜ].*(\d{2}:\d{2}:\d{2}|Baja|Descalificado|No presentado|Retirado)( \d+)?$")


def filas_pdf(pdf):
    with pdfplumber.open(pdf) as p:
        return [l.strip() for pg in p.pages for l in (pg.extract_text() or "").splitlines() if FILA_RES.match(l.strip())]


def no_leidas(filas, data):
    """Filas del PDF cuyo nombre no aparece en lo leído: sirven para mejorar el lector."""
    nombres = {P.norm(r.get("nombre") or "") for p in data["pruebas"] for r in p["resultados"]}
    nombres |= {P.norm(r["integrantes"][0]) for p in data["pruebas"] for r in p["resultados"] if r.get("integrantes")}
    titulos = [p["nombre"] for p in data["pruebas"]]
    fuera = [f for f in filas if not any(n and n in P.norm(f) for n in nombres)]
    return {"filas": fuera[:15], "pruebas_leidas": titulos}


def huella(b):
    return hashlib.sha256(b).hexdigest()[:16]


def slug(t):
    t = unicodedata.normalize("NFD", t.lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:40]


# ---------- proceso ----------
def procesar(comp, cal_e, estado):
    """Comprueba si los PDFs de una competición han cambiado y, si es así, regenera su JSON."""
    docs = comp["docs"]
    if not ("Resultados" in docs or "Series" in docs):
        return False
    prev = estado.get(cal_e["id"], {})
    http_prev = prev.get("http", {})
    pendiente_viejo = prev.get("estado") == "pendiente" and prev.get("lector") != LECTOR  # lector mejorado: reintentar
    existe = (DATOS / f"{cal_e['id']}.json").exists() or (prev.get("estado") == "pendiente" and not pendiente_viejo)
    # Cada documento puede ser un PDF o varios (pruebas sueltas de la RFESS): clave "Resultados" o "Resultados|07-...pdf"
    partes = comp.get("partes") or {}
    piezas = []
    for d in DOCS:
        if d not in docs:
            continue
        us = partes.get(d) or [docs[d]]
        for u in us:
            piezas.append((d, u, d if len(us) == 1 else f"{d}|{Path(urlparse(u).path).name}"))
    urls_prev = {**prev.get("urls", {}), **prev.get("urls_partes", {})}
    contenidos, http_nuevo, cambios = {}, {}, False
    for d, u, k in piezas:
        mismo_url = urls_prev.get(k) == u
        b, cab = bajar_si_cambia(u, http_prev.get(k, {}) if (mismo_url and existe) else {})
        http_nuevo[k] = cab
        if b is not None:
            contenidos[k] = b
            if prev.get("huellas", {}).get(k) != huella(b):
                cambios = True
    if {k for _, _, k in piezas} != set(prev.get("huellas", {})) and existe:
        cambios = True   # han aparecido (o desaparecido) pruebas sueltas
    if not cambios and existe:
        estado.setdefault(cal_e["id"], {})["http"] = http_nuevo
        log["sin_cambios"] += 1
        return False
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        for d, u, k in piezas:
            b = contenidos.get(k) or bajar(u, binario=True)  # el resto, solo si algo cambió
            contenidos[k] = b
            (tmp / d.lower()).mkdir(exist_ok=True)
            (tmp / d.lower() / Path(urlparse(u).path).name).write_bytes(b)
        huellas = {k: huella(b) for k, b in contenidos.items()}
        base = {"huellas": huellas, "http": http_nuevo, "urls": dict(docs), "lector": LECTOR,
                **({"urls_partes": {k: u for _, u, k in piezas if "|" in k}} if any("|" in k for _, _, k in piezas) else {})}
        res_pdfs = P.all_pdfs(tmp, "resultados")
        res_pdf = res_pdfs[0] if res_pdfs else None
        ser_pdfs, dor_pdfs = P.all_pdfs(tmp, "series"), P.all_pdfs(tmp, "dorsales")
        playa = PY.es_playa((res_pdfs + ser_pdfs)[0])
        if playa:   # la playa no lleva tiempos: tiene su propio lector
            data, leidas = PY.construir(res_pdfs, ser_pdfs, dor_pdfs)
            filas = [f for rp in res_pdfs for f in PY.filas(rp)]
        else:
            data = P.build(tmp)
            leidas = sum(len(p["resultados"]) for p in data["pruebas"])
            filas = [f for rp in res_pdfs for f in filas_pdf(rp)]
        esperadas = len(filas)
        if res_pdf and "--diagnostico" in sys.argv and leidas != esperadas:   # copia del texto para mejorar el lector
            (DATOS / "diagnostico").mkdir(exist_ok=True)
            txt = ""
            for rp in res_pdfs:
                with pdfplumber.open(rp) as pp:
                    txt += "\n".join(l.strip() for pg in pp.pages for l in (pg.extract_text() or "").splitlines()) + "\n"
            (DATOS / "diagnostico" / f"{cal_e['id']}.txt").write_text(txt, encoding="utf-8")
        # Se publica si se lee al menos el 97 % de las filas; las que falten quedan anotadas para mejorar el lector.
        # En la RFESS el lanzamiento de cuerda sale con los nombres superpuestos: allí basta el 90 %
        umbral = 0.90 if "rfess.es" in (comp.get("url") or "") else 0.97
        if res_pdf and (esperadas == 0 or leidas < esperadas * umbral):
            estado[cal_e["id"]] = {**base, "estado": "pendiente", "motivo": f"filas PDF {esperadas}, leídas {leidas}",
                                   "muestra": no_leidas(filas, data)}
            log["pendientes"].append({"id": cal_e["id"], "titulo": cal_e["titulo"], "motivo": estado[cal_e["id"]]["motivo"]})
            return True
        if data.get("piscina") is None and not playa:
            data["piscina"] = 25
        (DATOS / f"{cal_e['id']}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        extra = {"faltan": esperadas - leidas, "muestra": no_leidas(filas, data)} if res_pdf and leidas < esperadas else {}
        estado[cal_e["id"]] = {**base, "estado": "ok", "resultados": leidas, **extra,
                               "fecha_proceso": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        log["procesadas"].append({"id": cal_e["id"], "titulo": cal_e["titulo"], "resultados": leidas})
        return True


HORAS_DIARIO = (7, 17)            # rastreos de cada día (hora de Madrid)
HORA_DIRECTO = (9 * 60, 21 * 60)  # días de competición: de 9:00 a 21:00


def en_horario(e, ahora):
    """¿Hoy es día de esta competición y estamos entre 1 h antes del inicio y 2 h después del final?"""
    hoy = ahora.strftime("%Y-%m-%d")
    if not (e.get("inicio", "") <= hoy <= e.get("fin", e.get("inicio", ""))):
        return False
    hs = re.findall(r"(\d{1,2}):(\d{2})", e.get("horario") or "")
    ini = int(hs[0][0]) * 60 + int(hs[0][1]) if hs else 8 * 60
    fin = int(hs[-1][0]) * 60 + int(hs[-1][1]) if len(hs) > 1 else 21 * 60
    m = ahora.hour * 60 + ahora.minute
    return ini - 60 <= m <= fin + 120


def es_dia_competicion(cal, dia):
    """¿Hay competición ese día según la web o el calendario anual en PDF de la federación?"""
    prev_p = DATOS / "previstas.json"
    previstas = json.loads(prev_p.read_text(encoding="utf-8"))["competiciones"] if prev_p.exists() else []
    previstas = [x for x in previstas if x.get("ambito", "autonomico") == "autonomico"   # los nacionales no se leen de fsscv.es
                 or (x.get("liveheats") and LH.hay_clave())           # salvo las que se leen de Liveheats
                 or x.get("videos")]                                                    # o tienen directo de YouTube que seguir
    return any(x["inicio"] <= dia <= x.get("fin", x["inicio"]) for x in cal + previstas)


def leer_previstas():
    prev_p = DATOS / "previstas.json"
    return json.loads(prev_p.read_text(encoding="utf-8"))["competiciones"] if prev_p.exists() else []


def ajustar_directo(cal, ahora):
    """Enciende el aviso de cada 15 min de cron-job.org solo los días de competición; el resto, lo apaga."""
    clave, job = os.environ.get("CRONJOB_API_KEY"), os.environ.get("CRONJOB_DIRECTO")
    if not (clave and job):
        return
    dia = ahora.strftime("%Y-%m-%d")
    hoy = es_dia_competicion(cal, dia)
    # Durante una internacional de Liveheats (Sudáfrica va 1 h por delante) se empieza a las 6:00; si no, a las 9:00.
    temprano = hoy and LH.hay_clave() and any(
        x.get("liveheats") and x["inicio"] <= dia <= x.get("fin", x["inicio"]) for x in leer_previstas())
    horario = {"timezone": "Europe/Madrid", "expiresAt": 0, "hours": list(range(6 if temprano else 9, 22)),
               "mdays": [-1], "minutes": [0, 15, 30, 45], "months": [-1], "wdays": [-1]}
    req = Request(f"https://api.cron-job.org/jobs/{job}", method="PATCH",
                  data=json.dumps({"job": {"enabled": bool(hoy), "schedule": horario}}).encode(),
                  headers={"Authorization": f"Bearer {clave}", "Content-Type": "application/json"})
    try:
        with urlopen(req, timeout=20) as r:
            log["aviso_directo"] = (f"encendido desde las {horario['hours'][0]}:00" if hoy else "apagado") + f" (HTTP {r.status})"
    except Exception as ex:
        log["errores"].append({"url": "cron-job.org", "error": f"{type(ex).__name__}: {ex}"[:300]})


def actualizar_ranking(estado, ahora):
    """Una vez al día: el Ranking Nacional de la RFESS de la temporada en curso (solo los PDF que cambian)."""
    y = ahora.year if ahora.month >= 9 else ahora.year - 1
    temporada = f"{y}/{str(y + 1)[2:]}"
    pag = bajar(RK.PAGINA)
    pdfs = list(dict.fromkeys(urljoin(RK.PAGINA, html.unescape(u)) for u in re.findall(r'href="([^"]+\.pdf)"', pag, re.I) if "ranking" in u.lower()))
    vistos = estado.setdefault("ranking_rfess", {})
    hechos = []
    for url in pdfs:
        if vistos.get(url, {}).get("descartado"):
            continue   # de otra temporada o sin pruebas que leer: no se vuelve a bajar
        data, cab = bajar_si_cambia(url, vistos.get(url, {}))
        if data is None:
            continue
        with tempfile.NamedTemporaryFile(suffix=".pdf") as tmp:
            tmp.write(data); tmp.flush()
            try:
                t, _, _ = RK.leer(tmp.name)
            except Exception:
                t = None
            if t != temporada:
                vistos[url] = {**cab, "descartado": True}
                continue
            try:
                hechos.append(RK.fusionar(DATOS / "ranking-rfess.json", tmp.name, url))
                vistos[url] = cab
            except ValueError:
                vistos[url] = {**cab, "descartado": True}
    if hechos:
        log["ranking_rfess"] = [f"{', '.join(h[2])} ({h[1]})" for h in hechos]
    return bool(hechos)


def actualizar_records(estado):
    """Una vez al día: Récords de España de la RFESS (piscina de 25 m y distancias cortas). Solo si cambia algún PDF."""
    pag = bajar(RC.PAGINA)
    pdfs = list(dict.fromkeys(urljoin(RC.PAGINA, html.unescape(u)) for u in re.findall(r'href="([^"]+\.pdf)"', pag, re.I)
                              if re.search(r"records-.*(p25|distancias)", u.lower()) and "master" not in u.lower() and "relacion" not in u.lower()))
    if not pdfs:
        return False
    vistos = estado.setdefault("records_rfess", {})
    cambios = set(pdfs) != set(vistos)
    for u in pdfs:
        b, cab = bajar_si_cambia(u, vistos.get(u, {}))
        if b is not None:
            cambios = True
        vistos[u] = cab
    if not cambios and (DATOS / "records-rfess.json").exists():
        return False
    with tempfile.TemporaryDirectory() as t:
        pares = []
        for i, u in enumerate(pdfs):
            f = Path(t) / f"{i}.pdf"; f.write_bytes(bajar(u, binario=True)); pares.append((f, u))
        n, avisos = RC.guardar(DATOS / "records-rfess.json", pares)
    for u in list(vistos):
        if u not in pdfs:
            del vistos[u]
    log["records_rfess"] = f"{n} récords leídos" + (f"; páginas sin leer: {'; '.join(avisos)}" if avisos else "")
    return True


def seguir_nacionales(cal, por_url, ahora):
    """Las del calendario anual con página en rfess.es pasan al calendario del robot desde una semana antes."""
    prev_p = DATOS / "previstas.json"
    if not prev_p.exists():
        return
    hoy = ahora.date()
    for x in json.loads(prev_p.read_text(encoding="utf-8"))["competiciones"]:
        url = x.get("web") or ""
        if "rfess.es" not in url or url in por_url:
            continue
        ini, fin = datetime.strptime(x["inicio"], "%Y-%m-%d").date(), datetime.strptime(x["fin"], "%Y-%m-%d").date()
        if not (ini.toordinal() - 7 <= hoy.toordinal() <= fin.toordinal() + 21):
            continue
        y, m = ini.year, ini.month
        e = {"id": f"{x['inicio']}-{slug(x['titulo'])}", "temporada": f"{y}/{str(y+1)[2:]}" if m >= 9 else f"{y-1}/{str(y)[2:]}",
             "inicio": x["inicio"], "fin": x["fin"], "horario": "", "titulo": x["titulo"], "categorias": x.get("categorias", ""),
             "lugar": x.get("lugar", ""), "url": url, "cartel": None, "ambito": x.get("ambito", "nacional"),
             "organiza": x.get("organiza", "RFESS"), "inscripcion": x.get("inscripcion"), "directo": x.get("directo"),
             "resultados": x.get("resultados")}
        cal.append(e); por_url[url] = e
        log["nuevas"].append({"id": e["id"], "titulo": e["titulo"]})


def actualizar(url, cal, por_url, estado):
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
        e["docs"] = {**e.get("docs", {}), **{k: v for k, v in comp["docs"].items() if k not in SOLO_ROBOT}}
    if comp.get("records"):
        e["records_batidos"] = comp["records"]
    for k in ("cartel", "horario", "lugar", "categorias"):  # completa lo que falte, sin pisar lo revisado a mano
        if not e.get(k) and comp.get(k):
            e[k] = comp[k]
    return procesar(comp, e, estado)


def probar(url):
    """--probar URL: lee la página y sus PDF y cuenta lo leído, sin guardar nada (para comprobar el lector)."""
    comp = leer_competicion(url, bajar(url))
    if "--partes" in sys.argv:   # fuerza las pruebas sueltas aunque haya PDF con todo
        h = bajar(url)
        for d in ("Resultados", "Series"):
            us = sorted({urljoin(url, html.unescape(x)) for x in re.findall(r'href="([^"]+\.pdf)"', h, re.I)
                         if re.match(r"\d{1,3}[-_]", Path(urlparse(x).path).name) and
                         (("resultados" in x.lower()) if d == "Resultados" else ("salida" in x.lower()))},
                        key=lambda u: int(re.match(r"\d+", Path(urlparse(u).path).name).group(0)))
            if us:
                comp["partes"][d] = us; comp["docs"][d] = us[0]
    print("Documentos:", json.dumps(comp["docs"], ensure_ascii=False))
    print("Pruebas sueltas:", {d: len(v) for d, v in comp["partes"].items()})
    global DATOS
    real = DATOS
    with tempfile.TemporaryDirectory() as t:
        DATOS = Path(t)
        e = {"id": "prueba", "titulo": comp["titulo"]}
        est = {}
        procesar(comp, e, est)
        r = est.get("prueba", {})
        print("Estado:", r.get("estado"), r.get("motivo", ""), "resultados:", r.get("resultados"))
        f = DATOS / "prueba.json"
        if f.exists():
            d = json.loads(f.read_text(encoding="utf-8"))
            print(f"{len(d['pruebas'])} pruebas, {sum(len(p['resultados']) for p in d['pruebas'])} resultados, "
                  f"{sum(len(p['series']) for p in d['pruebas'])} en series, {len(d['dorsales'])} dorsales")
            for p in d["pruebas"][:40]:
                print(f"  {p['num']:>3} {p['nombre'][:60]:60} res {len(p['resultados']):>3} ser {len(p['series']):>3}")
        if r.get("muestra"):
            print("Muestra de filas no leídas:", json.dumps(r["muestra"], ensure_ascii=False)[:1500])
    DATOS = real


def volcar(urls):
    """--volcar URL[,URL]: imprime el texto de PDFs de fsscv.es o rfess.es (para preparar un lector nuevo)."""
    for u in urls.split(","):
        b = bajar(u, binario=True)
        with tempfile.NamedTemporaryFile(suffix=".pdf") as t:
            t.write(b); t.flush()
            with pdfplumber.open(t.name) as p:
                print(f"===== {u} ({len(p.pages)} páginas)")
                for i, pg in enumerate(p.pages[:4]):
                    print(f"--- página {i+1} (ancho {pg.width:.0f})")
                    print(pg.extract_text(layout=True) or "")


def main():
    if "--html" in sys.argv:   # imprime el trozo de HTML de una tabla de la página (para preparar un lector nuevo)
        u, palabra = sys.argv[sys.argv.index("--html") + 1].split("|")
        h = bajar(u); i = h.upper().find(palabra.upper())
        print(h[i:i + 6000] if i >= 0 else "NO ENCONTRADO"); return
    if "--volcar" in sys.argv:
        volcar(sys.argv[sys.argv.index("--volcar") + 1])
        return
    if "--lh-org" in sys.argv:   # lista los eventos de una organización de Liveheats, sin guardar nada
        for org in sys.argv[sys.argv.index("--lh-org") + 1].split(","):
            LH.listar(org)
        sys.exit(0)
    if "--probar" in sys.argv:
        probar(sys.argv[sys.argv.index("--probar") + 1])
        return
    modo = sys.argv[sys.argv.index("--modo") + 1] if "--modo" in sys.argv else "diario"
    maximo = int(sys.argv[sys.argv.index("--max") + 1]) if "--max" in sys.argv else 999
    limite = time.time() + 60 * (int(sys.argv[sys.argv.index("--minutos") + 1]) if "--minutos" in sys.argv else 45)
    cal_p, est_p = DATOS / "calendario.json", DATOS / "estado.json"
    cal = json.loads(cal_p.read_text(encoding="utf-8"))
    estado = json.loads(est_p.read_text(encoding="utf-8")) if est_p.exists() else {}
    por_url = {e["url"]: e for e in cal}
    log["modo"] = modo

    ahora = datetime.now(ZoneInfo("Europe/Madrid"))
    seguir_nacionales(cal, por_url, ahora)
    try:  # vídeo en directo de los canales de YouTube de la competición
        if YT.actualizar(ahora, log):
            log["videos"] = "actualizado"
    except Exception as ex:
        log["errores"].append({"url": "youtube", "error": f"{type(ex).__name__}: {ex}"[:300]})
    try:  # españoles en internacionales de Liveheats (solo con la clave del proyecto registrado)
        if LH.actualizar(ahora, log):
            log["liveheats"] = "actualizado"
    except Exception as ex:
        log["errores"].append({"url": "liveheats", "error": f"{type(ex).__name__}: {ex}"[:300]})
    a_mano = "--ya" in sys.argv          # lanzado a mano: sin comprobar la hora
    if modo == "directo":
        # Día de competición (según la web o el calendario anual en PDF) y entre las 9:00 y las 21:00.
        hoy_txt = ahora.strftime("%Y-%m-%d")
        prev_p = DATOS / "previstas.json"
        previstas = json.loads(prev_p.read_text(encoding="utf-8"))["competiciones"] if prev_p.exists() else []
        es_dia = es_dia_competicion(cal, hoy_txt)
        en_hora = HORA_DIRECTO[0] <= ahora.hour * 60 + ahora.minute <= HORA_DIRECTO[1]
        hoy = [e for e in cal if e.get("inicio", "") <= hoy_txt <= e.get("fin", e.get("inicio", ""))]
        if not (es_dia and (en_hora or a_mano)) or not hoy:
            print("Hoy no hay competición en horario: no se consulta la web de la federación.")
            return
        urls = [e["url"] for e in hoy]
    else:
        if not a_mano and ahora.hour not in HORAS_DIARIO:   # el aviso llega con dos horarios (invierno y verano): solo vale uno
            print(f"Son las {ahora:%H:%M} en Madrid: el rastreo diario es a las {HORAS_DIARIO[0]}:00 y a las {HORAS_DIARIO[1]}:00.")
            return
        ajustar_directo(cal, ahora)
        todas = []
        for intento in range(3):   # si la web de la FSSCV no responde, se reintenta y, si sigue caída, se sigue con el resto
            try:
                todas = enlaces_competiciones(bajar(LISTADO))[:maximo]
                break
            except Exception as ex:
                if intento == 2:
                    log.setdefault("avisos", []).append({"url": LISTADO, "error": f"web de la FSSCV sin respuesta: {type(ex).__name__}: {ex}"[:300]})
                else:
                    time.sleep(20)
        hoy = ahora
        completo = "--completo" in sys.argv or (hoy.weekday() == 0 and hoy.hour == HORAS_DIARIO[0])   # repaso completo solo los lunes
        if completo:
            urls = todas
        else:
            # a diario solo se abren las competiciones nuevas, las próximas y las de las últimas 3 semanas
            desde = (hoy.date().toordinal() - 21)
            def viva(u):
                e = por_url.get(u)
                if not e: return True
                try: return datetime.strptime(e.get("fin") or e["inicio"], "%Y-%m-%d").date().toordinal() >= desde
                except ValueError: return True
            urls = [u for u in todas if viva(u)]
        urls += [e["url"] for e in cal if "rfess.es" in e.get("url", "") and e["url"] not in urls]   # nacionales que seguimos
        log["repaso"] = "completo" if completo else f"{len(urls)} de {len(todas)} (nuevas, próximas y recientes)"
    log["competiciones_revisadas"] = len(urls)

    def guardar():
        cal.sort(key=lambda e: e["inicio"], reverse=True)
        cal_p.write_text(json.dumps(cal, ensure_ascii=False, indent=1), encoding="utf-8")
        est_p.write_text(json.dumps(estado, ensure_ascii=False, indent=1), encoding="utf-8")

    algo = False
    for i, url in enumerate(urls):
        if time.time() > limite:  # se acaba el tiempo: guarda y sigue en la próxima ejecución
            log["sin_tiempo"] = f"revisadas {i} de {len(urls)}; el resto, en la próxima ejecución"
            break
        try:
            algo = actualizar(url, cal, por_url, estado) or algo
        except Exception as ex:  # una competición rota no para al resto
            log["errores"].append({"url": url, "error": f"{type(ex).__name__}: {ex}"[:300]})
        guardar()
    guardar()
    if modo == "diario" and ahora.hour == HORAS_DIARIO[0] or "--ranking" in sys.argv:   # ranking nacional, una vez al día
        try:
            algo = actualizar_ranking(estado, ahora) or algo
            guardar()
        except Exception as ex:
            log["errores"].append({"url": RK.PAGINA, "error": f"{type(ex).__name__}: {ex}"[:300]})
        try:
            algo = actualizar_records(estado) or algo
            guardar()
        except Exception as ex:
            log["errores"].append({"url": RC.PAGINA, "error": f"{type(ex).__name__}: {ex}"[:300]})
    if modo == "diario":  # avisa si la federación sube otro calendario anual en PDF
        try:
            pag = bajar("https://fsscv.es/calendario-deportivo/")
            pdfs = [html.unescape(u) for u in re.findall(r'href="([^"]+\.pdf)"', pag) if "calendario" in u.lower()]
            prev_p = DATOS / "previstas.json"
            actual = json.loads(prev_p.read_text(encoding="utf-8")).get("fuente") if prev_p.exists() else None
            if pdfs and pdfs[0] != actual:
                log["calendario_anual_nuevo"] = pdfs[0]
        except Exception as ex:
            log["errores"].append({"url": "calendario-deportivo", "error": f"{type(ex).__name__}: {ex}"[:300]})
    log["fin"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    # el informe se guarda en la revisión diaria o cuando hay novedades, para no crear cambios cada 15 minutos
    if modo == "diario" or algo or log["errores"] or log["nuevas"]:
        (DATOS / "robot-log.json").write_text(json.dumps(log, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: (len(v) if isinstance(v, list) else v) for k, v in log.items()}, ensure_ascii=False))


if __name__ == "__main__":
    main()
