"""Lector de PDFs de competiciones FSSCV/RFESS -> JSON.

Uso: python parser.py <carpeta_competicion> <salida.json>
La carpeta contiene subcarpetas circular/, dorsales/, series/, resultados/ (un PDF en cada una).
"""
import json, re, sys, unicodedata
from pathlib import Path
import pdfplumber

TIME = r"\d{2}:\d{2}:\d{2}"
STATUS = r"Baja|Descalificado|No presentado|Retirado|DNS|DSQ"
UP = r"A-ZÁÉÍÓÚÜÑÀÈÌÒÙÇÏ"
NAME = rf"[{UP}][{UP}'´`.ªº\- ]*,\s*[{UP}][{UP}'´`.ªº\- ]*?"   # APELLIDOS, NOMBRE en mayúsculas
# Club: "Club Leucante", pero también siglas delante: "PS Water Benidorm", "ASD Gorizia Nuoto", "C. D. SOS La Bañeza"
CLUB = r"(?:[A-ZÁÉÍÓÚ][a-záéíóúàèòçñü]|[A-Z]\. ?[A-Z]\.).*?"
CLUB_A = r"(?:[A-ZÁÉÍÓÚ][a-záéíóúàèòçñü]|[A-Z]{2,5}\.? [A-ZÁÉÍÓÚ0-9]|[A-Z]\. ?[A-Z]\.|[A-Z]\.[A-Z] [A-Z0-9]).*?"   # tras el año no hay duda: admite siglas
TIEMPO2 = rf"(?: {TIME})?"   # algunas competiciones ponen dos tiempos (el bueno es el primero)

EVENT_RE = re.compile(r"^(?:\d+x)?\d+(?:,\d+)? ?m\.? .+\b(femenin[ao]|masculin[ao]|mixt[ao]|absolut[ao]|benjam[ií]n|alev[ií]n|infantil|cadete|juvenil|junior|m[aá]ster)(?: [FMX])?$", re.I)   # formato antiguo: sexo con una letra al final
IND_RES = re.compile(rf"^(\d+) ({NAME}),? (\d{{4}}) ({CLUB_A}) ({TIME}|{STATUS}){TIEMPO2}(?: (\d+))?$")
REL_RES = re.compile(rf"^(\d+) ({NAME}) ({CLUB}) \(([^)]+)\) ({TIME}|{STATUS}){TIEMPO2}(?: (\d+))?$")
REL_RES2 = re.compile(rf"^(\d+) ({CLUB})(?: \(([^)]+)\))? ({TIME}|{STATUS}){TIEMPO2}(?: (\d+))?$")   # relevo sin nombre delante
MEMBER = re.compile(rf"^({NAME})$")
IND_SER = re.compile(rf"^(\d+) ({NAME}),? (\d{{4}}) ({CLUB_A})(?: ({TIME}) (\d+[A-Z]))?$")
REL_SER = re.compile(rf"^(\d+) ({CLUB}) \(([^)]+)\)(?: ({TIME}) (\d+[A-Z]))?$")
DORSAL = re.compile(rf"^(\d+) ({NAME}) (\d{{4}}) ({CLUB_A})$")
POOL = re.compile(r"^(\d{1,2} \w+ \d{4}) \(Piscina/Pool: (\d+) M\)")
TIMING = re.compile(r"^(\d{1,2}:\d{2}) (\d{2}) (.+?) (\d{2}) \d{2}:\d{2}")


def text_lines(pdf):
    with pdfplumber.open(pdf) as p:
        for pg in p.pages:
            yield from (l.strip() for l in (pg.extract_text() or "").splitlines())


def norm(s):
    s = unicodedata.normalize("NFD", s.upper())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", re.sub(r"\s*,\s*", ", ", s)).strip()


def clean_name(s):
    return re.sub(r"\s+,", ",", re.sub(r"\s+", " ", s)).strip()


def athlete_id(name, year):
    return f"{norm(clean_name(name))}|{year}"


def secs(t):
    m, s, c = (int(x) for x in t.split(":"))
    return round(m * 60 + s + c / 100, 2)


def clean_event(name):
    words = name.split()
    out = [w for i, w in enumerate(words) if i == 0 or w.lower() != words[i - 1].lower()]
    n = " ".join(out).lower()  # mismo formato en todas las competiciones
    # formato antiguo "... cadete F" -> "... cadete femenina", como el actual
    return re.sub(r" ([fmx])$", lambda m: {"f": " femenina", "m": " masculina", "x": ""}[m.group(1)], n)


def event_meta(name):
    n = name.lower()
    cat = next((c for c, k in [("benjamín","benjam"), ("alevín","alev"), ("infantil","infantil"), ("cadete","cadete"), ("juvenil","juvenil"), ("junior","junior"), ("absoluto","absolut"), ("máster","máster")] if k in n), "absoluto")   # sin categoría (opens): absoluta
    sexo = "F" if "femenin" in n else "M" if "masculin" in n else "X"
    sexo = "X" if "mixt" in n else sexo
    return {"categoria": cat, "sexo": sexo, "relevo": bool(re.match(r"^\d+x", n))}


def header(pdf):
    lines = list(text_lines(pdf))
    for i, l in enumerate(lines):
        m = POOL.match(l)
        if m:
            return {"nombre": lines[i - 2], "lugar": lines[i - 1], "fecha": m.group(1), "piscina": int(m.group(2))}
    return {}


def parse_results(pdf):
    events, cur, last = [], None, None
    for l in text_lines(pdf):
        if EVENT_RE.match(l):
            name = clean_event(l)
            if not cur or cur["nombre"] != name:
                cur = {"nombre": name, **event_meta(name), "resultados": []}
                events.append(cur)
            last = None
            continue
        if not cur:
            continue
        m = IND_RES.match(l)
        if m and not cur["relevo"]:
            pos, name, year, club, t, pts = m.groups()
            r = {"puesto": int(pos), "nombre": clean_name(name), "anio": int(year), "club": club.strip(), "id": athlete_id(name, year)}
            add_time(r, t, pts)
            cur["resultados"].append(r)
            continue
        m = REL_RES.match(l)
        if m and cur["relevo"]:
            pos, name, club, cat, t, pts = m.groups()
            last = {"puesto": int(pos), "club": club.strip(), "equipo": cat, "integrantes": [clean_name(name)]}
            add_time(last, t, pts)
            cur["resultados"].append(last)
            continue
        m = REL_RES2.match(l)
        if m and cur["relevo"]:
            pos, club, cat, t, pts = m.groups()
            last = {"puesto": int(pos), "club": club.strip(), "equipo": cat or "", "integrantes": []}
            add_time(last, t, pts)
            cur["resultados"].append(last)
            continue
        m = REL_RES.match(l)
        if m and not cur["relevo"]:   # formato antiguo: individual sin año y con la categoría tras el club
            pos, name, club, cat, t, pts = m.groups()
            r = {"puesto": int(pos), "nombre": clean_name(name), "anio": None, "club": club.strip(), "id": athlete_id(name, "")}
            add_time(r, t, pts)
            cur["resultados"].append(r)
            continue
        m = MEMBER.match(l)
        if m and last is not None and len(last["integrantes"]) < 4:
            last["integrantes"].append(clean_name(m.group(1)))
    return events


def add_time(r, t, pts):
    if re.match(TIME, t):
        r["tiempo"], r["segundos"], r["estado"] = t, secs(t), "OK"
        r["puntos"] = int(pts) if pts else 0
    else:
        r["tiempo"], r["segundos"], r["estado"], r["puntos"] = None, None, t, 0
        if pts and t == "Descalificado":
            r["codigo"] = pts


def parse_series(pdf):
    events, cur, serie = {}, None, None
    for l in text_lines(pdf):
        if EVENT_RE.match(l):
            cur = events.setdefault(clean_event(l), [])
            continue
        m = re.match(r"^Serie: (\d+)", l)
        if m:
            serie = int(m.group(1))
            continue
        if cur is None or serie is None:
            continue
        m = IND_SER.match(l)
        if m:
            calle, name, year, club, t, piscina = m.groups()
            cur.append({"serie": serie, "calle": int(calle), "nombre": clean_name(name), "anio": int(year),
                        "club": club.strip(), "id": athlete_id(name, year),
                        "marca": t, "marca_seg": secs(t) if t else None, "marca_piscina": piscina})
            continue
        m = REL_SER.match(l)
        if m:
            calle, club, cat, t, piscina = m.groups()
            cur.append({"serie": serie, "calle": int(calle), "club": club.strip(), "equipo": cat,
                        "marca": t, "marca_seg": secs(t) if t else None, "marca_piscina": piscina})
    return events


def parse_dorsales(pdf):
    out = []
    for l in text_lines(pdf):
        m = DORSAL.match(l)
        if m:
            d, name, year, club = m.groups()
            out.append({"dorsal": int(d), "nombre": clean_name(name), "anio": int(year), "club": club.strip(), "id": athlete_id(name, year)})
    return out


RFESS_DORSAL = re.compile(r"^(\d+)\s+(.+?)\s+((?:19|20)\d{2})\s+(.+)$")


def parse_dorsales_rfess(pdf, conocidos):
    """Dorsales de la RFESS: 'dorsal NOMBRE APELLIDOS año club', con el nombre delante.
    Se casa cada persona con su ficha de las series (mismas palabras y año) para tener
    el mismo nombre e id; si no aparece, se toman las dos últimas palabras como apellidos."""
    clave = lambda nombre, anio: (tuple(sorted(norm(clean_name(nombre)).replace(",", " ").split())), int(anio))
    idx = {clave(n, a): (n, i) for n, a, i in conocidos}
    out = []
    for l in text_lines(pdf):
        m = RFESS_DORSAL.match(re.sub(r"\s+", " ", re.sub(r"\(cid:\d+\)", " ", l)).strip())
        if not m or "Piscina" in m.group(4) or "diciembre" in m.group(2).lower():
            continue
        d, name, year, club = m.groups()
        name = clean_name(name)
        if (k := clave(name, year)) in idx:
            nombre, aid = idx[k]
        else:
            w, ape, n = name.split(), [], 0
            while w and n < 2:   # dos apellidos, con sus partículas (DE, DEL, LA...)
                ape.insert(0, w.pop()); n += 1
                while len(w) > 1 and w[-1].upper() in ("DE", "DEL", "LA", "LAS", "LOS", "Y"):
                    ape.insert(0, w.pop())
            nombre = f"{' '.join(ape)}, {' '.join(w)}" if w else name
            aid = athlete_id(nombre, year)
        out.append({"dorsal": int(d), "nombre": nombre, "anio": int(year), "club": club.strip(), "id": aid})
    return out


# ---------- RFESS en campeonato: preliminares por categoría y composición de finales ----------
CAT_LINE = re.compile(r"^(juvenil|j[uú]nior|absolut[ao])\s*\((femenin[ao]|masculin[ao]|mixt[ao])\)$", re.I)
CAT_FINAL = re.compile(r"\b(juvenil|j[uú]nior|absolut[ao])\b", re.I)
ROW_RFESS = re.compile(rf"^(\d+) (.+?,.+?) ((?:19|20)\d{{2}}) (.+?)(?: ({TIME}|Baja|Descalificad[oa]|No presentad[oa]|Retirad[oa]))?\s*$")


TITULO_CAT = re.compile(r"^\d+(?:x[\d,.]+)? ?m\.? .*\b(juvenil|j[uú]nior|absolut[ao])\b", re.I)   # "50 m. combinada de salvamento junior femenino"


def _cat(t):
    t = norm(t)
    return "júnior" if t.startswith("JUNIOR") else "juvenil" if t.startswith("JUVENIL") else "absoluta"


def parse_preliminares(pdf):
    """'Series Preliminares - Por Pruebas': una clasificación por categoría (juvenil, júnior, absoluta)."""
    nombre, cat, filas = None, None, []
    for l in text_lines(pdf):
        if m := CAT_LINE.match(l):
            cat = _cat(m.group(1)); continue
        if not nombre and EVENT_RE.match(l):
            nombre = clean_event(l); continue
        if cat and (m := ROW_RFESS.match(l)):
            pos, name, year, club, t = m.groups()
            r = {"puesto": int(pos), "nombre": clean_name(name), "anio": int(year), "club": club.strip(),
                 "id": athlete_id(name, year), "cat": cat}
            add_time(r, t or "Baja", None)
            filas.append(r)
    return nombre, filas


EST = r"Baja|Descalificad[oa]|No presentad[oa]|Retirad[oa]|DSQ|DNS|DNF"
ROW_FINAL = re.compile(rf"^(\d+) (.+?,.+?) ((?:19|20)\d{{2}}) (.+?) ({TIME}|{EST})(?: ({TIME}|{EST}))?(?: (\d+))?\s*$")


def parse_resultados_rfess(pdf):
    """Resultados finales por categoría: las de la final con tiempo de preliminares y de final; el resto, solo preliminares."""
    cat, filas = None, []
    for l in text_lines(pdf):
        if m := CAT_LINE.match(l) or TITULO_CAT.match(l):   # algunas páginas traen la categoría solo en el título
            cat = _cat(m.group(1)); continue
        if cat and (m := ROW_FINAL.match(l)):
            pos, name, year, club, t1, t2, pts = m.groups()
            r = {"puesto": int(pos), "nombre": clean_name(name), "anio": int(year), "club": club.strip(),
                 "id": athlete_id(name, year), "cat": cat, "final": bool(t2 and re.match(TIME, t2))}
            add_time(r, t2 or t1, pts)
            if t2 and re.match(TIME, t1):
                r["elim"] = secs(t1)
            filas.append(r)
    return filas


def parse_finales(pdf):
    """Composición de finales: una final por categoría; el número de la izquierda es la calle."""
    cat, filas = None, []
    for l in text_lines(pdf):
        if EVENT_RE.match(l) or re.match(r"^\d+ ?m\.? ", l) and CAT_FINAL.search(l):
            if m := CAT_FINAL.search(l):
                cat = _cat(m.group(1))
            continue
        if cat and (m := ROW_RFESS.match(l)):
            calle, name, year, club, t = m.groups()
            filas.append({"calle": int(calle), "nombre": clean_name(name), "anio": int(year), "club": club.strip(),
                          "id": athlete_id(name, year), "cat": cat, **({"tiempo": t} if t else {})})
    return filas


def parse_timing(pdf):
    """Horario estimado de cada prueba, en orden. Ignora filas que no son pruebas
    (calentamiento, desmontar obstáculos) y duplica las filas 'femenino y masculino'."""
    horas = []
    for l in text_lines(pdf):
        m = re.match(r"^(\d{1,2}:\d{2}) \d{2} ((?:\d+x)?\d+(?:,\d+)? ?m\b.*)", l, re.I)
        if m:
            horas.append(m.group(1))
            if re.search(r"femenino y masculin", m.group(2), re.I):
                horas.append(m.group(1))
    return {i: h for i, h in enumerate(horas, 1)}


def first_pdf(folder, sub):
    files = sorted((folder / sub).glob("*.pdf")) if (folder / sub).exists() else []
    return files[0] if files else None


def all_pdfs(folder, sub):
    """Todos los PDF de la carpeta, en orden de número (la RFESS publica uno por prueba: 01-..., 02-..., 10-...)."""
    files = list((folder / sub).glob("*.pdf")) if (folder / sub).exists() else []
    num = lambda f: int(m.group(0)) if (m := re.match(r"\d+", f.name)) else 0
    return sorted(files, key=lambda f: (num(f), f.name))


def build(folder):
    folder = Path(folder)
    res_pdfs, ser_pdfs = all_pdfs(folder, "resultados"), all_pdfs(folder, "series")
    res_pdf, ser_pdf = (res_pdfs or [None])[0], (ser_pdfs or [None])[0]
    dor_pdf, cir_pdf = first_pdf(folder, "dorsales"), first_pdf(folder, "circular")
    comp = header(res_pdf or ser_pdf or dor_pdf)
    # RFESS en campeonato: los resultados de las pruebas con preliminares van por categoría y se leen aparte
    num = lambda f: (re.match(r"\d+", f.name) or [None])[0]
    con_pre = {num(f) for f in all_pdfs(folder, "preliminares")}
    res_cat = {num(f): parse_resultados_rfess(f) for f in res_pdfs if num(f) in con_pre}
    res_pdfs = [f for f in res_pdfs if num(f) not in res_cat]
    results = [ev for f in res_pdfs for ev in parse_results(f)]
    series = {}
    for f in ser_pdfs:
        for k, v in parse_series(f).items():
            series.setdefault(k, []).extend(v)
    timing = parse_timing(cir_pdf) if cir_pdf else {}
    names = list(dict.fromkeys(e["nombre"] for e in results)) or list(series)
    if len(res_pdfs) > 1 and series:   # pruebas sueltas en pleno campeonato: también las que aún no tienen resultados
        names = list(series) + [x for x in names if x not in series]
    elif series and results and set(names) < set(series):
        # resultados a medias en plena jornada: se mantienen todas las pruebas de las series, en su orden
        names = list(series)
    pruebas = []
    for i, name in enumerate(names, 1):
        ev = next((e for e in results if e["nombre"] == name), {"nombre": name, **event_meta(name), "resultados": []})
        pruebas.append({"num": i, **ev, "hora": timing.get(i), "series": series.get(name, [])})
    # RFESS en campeonato: preliminares y composición de finales, emparejadas por el número del archivo (01-...)
    pre = {num(f): parse_preliminares(f) for f in all_pdfs(folder, "preliminares")}
    fin = {num(f): parse_finales(f) for f in all_pdfs(folder, "finales")}
    por_nombre = {p["nombre"]: p for p in pruebas}
    for k, (nombre, filas) in pre.items():
        p = por_nombre.get(nombre)
        if p is None or not filas:
            continue
        p["preliminares"] = filas
        if fin.get(k):
            p["finales"] = fin[k]
        if res_cat.get(k):
            p["resultados"] = res_cat[k]
    comp["pruebas"] = pruebas
    comp["dorsales"] = parse_dorsales(dor_pdf) if dor_pdf else []
    if dor_pdf and not comp["dorsales"]:   # formato RFESS (nombre antes que apellidos)
        conocidos = {(r["nombre"], r["anio"], r["id"]) for p in pruebas for r in p["series"] + p["resultados"] if r.get("nombre") and r.get("anio")}
        comp["dorsales"] = parse_dorsales_rfess(dor_pdf, conocidos)
    return comp


if __name__ == "__main__":
    data = build(sys.argv[1])
    Path(sys.argv[2]).write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    n_res = sum(len(p["resultados"]) for p in data["pruebas"])
    n_ser = sum(len(p["series"]) for p in data["pruebas"])
    print(f"{data.get('nombre')} | {len(data['pruebas'])} pruebas | {n_res} resultados | {n_ser} en series | {len(data['dorsales'])} dorsales")
