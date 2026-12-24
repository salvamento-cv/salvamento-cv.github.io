"""Junta el calendario y las competiciones procesadas en app/data.js.

Uso: python build_data.py datos app/data.js
- datos/calendario.json: lista de competiciones de la web de la federación (fecha, lugar, cartel, PDFs).
- datos/<id>.json: datos extraídos de los PDFs con parser.py; el nombre del archivo es el id del calendario.
"""
import json, sys
from pathlib import Path

src, out = Path(sys.argv[1]), Path(sys.argv[2])
cal = json.loads((src / "calendario.json").read_text(encoding="utf-8"))
comps = []
for p in sorted(src.glob("*.json")):
    if p.name in ("calendario.json", "estado.json", "robot-log.json", "previstas.json", "ranking-rfess.json", "records-rfess.json", "minimas.json", "liveheats.json", "videos.json", "retirados.json"):
        continue
    c = json.loads(p.read_text(encoding="utf-8"))
    c["id"] = p.stem
    comps.append(c)
ids = {c["id"] for c in comps if c.get("medio") != "playa"}   # la playa va en su propio archivo (data/playa.js), que lee la app
# Horario por prueba que la federación publica aparte (datos/horarios/<id>.json, p. ej. la "Previsión horaria" de la RFESS)
for c in comps:
    hp = src / "horarios" / f"{c['id']}.json"
    if hp.exists():
        hs = json.loads(hp.read_text(encoding="utf-8"))["pruebas"]
        for pr in c.get("pruebas", []):
            if pr["nombre"] in hs:
                pr["horas"] = hs[pr["nombre"]]
for e in cal:
    e["conDatos"] = e["id"] in ids

# Calendario anual de la federación (PDF): añade el plazo de inscripción a las que ya tienen página
# y crea como "previstas" las que aún no la tienen.
from datetime import date, timedelta
prev_p = src / "previstas.json"
if prev_p.exists():
    prev = json.loads(prev_p.read_text(encoding="utf-8"))
    d = lambda s: date.fromisoformat(s)
    web = list(cal)  # solo las que tienen página en la federación
    for x in prev["competiciones"]:
        if x.get("ambito", "autonomico") != "autonomico":
            gemela = next((e for e in web if x.get("web") and e.get("url") == x["web"]), None)   # ya la sigue el robot
        else:
          gemela = next((e for e in web if abs((d(e["inicio"]) - d(x["inicio"])).days) <= 1
                       and (x["medio"] == "playa") == ("playa" in e["titulo"].lower())), None)
        if gemela:
            if x.get("inscripcion"): gemela.setdefault("inscripcion", x["inscripcion"])
            for k in ("directo", "resultados", "ambito", "organiza"):
                if x.get(k): gemela.setdefault(k, x[k])
            for k in ("videos", "directo_etiqueta", "directo2", "horarios"):   # vídeo en directo: lo revisado a mano manda
                if x.get(k): gemela[k] = x[k]
            if x.get("videos") and x.get("directo"): gemela["directo"] = x["directo"]
            continue
        y, m = int(x["inicio"][:4]), int(x["inicio"][5:7])
        slug = "".join(c if c.isalnum() else "-" for c in x["titulo"].lower())[:40].strip("-")
        cal.append({"id": f"prev-{x['inicio']}-{slug}", "temporada": prev["temporada"], "inicio": x["inicio"], "fin": x["fin"],
                    "horario": "", "titulo": x["titulo"], "categorias": x["categorias"], "lugar": x["lugar"],
                    "url": x.get("web") or prev["pagina"], "cartel": x.get("cartel"), "prevista": True, "inscripcion": x.get("inscripcion"), "conDatos": False,
                    "ambito": x.get("ambito", "autonomico"), "organiza": x.get("organiza", ""),
                    "web": x.get("web"), "directo": x.get("directo"), "resultados": x.get("resultados"),
                    "directo2": x.get("directo2"), "videos": x.get("videos"), "directo_etiqueta": x.get("directo_etiqueta"), "horarios": x.get("horarios"), "resultados_vivo": x.get("resultados_vivo"),
                    "tipo": x.get("tipo"), "nota": x.get("nota")})
out.parent.mkdir(parents=True, exist_ok=True)
# Resultados antiguos sin año de nacimiento: se completa si el mismo nombre aparece con un único año en otras competiciones.
import unicodedata, re as _re
def _n(s):
    s = unicodedata.normalize("NFD", (s or "").upper()); s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return _re.sub(r"\s+", " ", _re.sub(r"\s*,\s*", ", ", s)).strip()
anios = {}
for c in comps:
    for p in c.get("pruebas", []):
        for r in p.get("resultados", []):
            if r.get("anio"): anios.setdefault(_n(r.get("nombre")), set()).add(r["anio"])
    for d in c.get("dorsales", []):
        if d.get("anio") and d.get("nombre"): anios.setdefault(_n(d["nombre"]), set()).add(d["anio"])
# Club con una marca pegada al final ("Club X 00:34:01"): la marca se separa del nombre del club.
_T = _re.compile(r"\s+(\d{2}):(\d{2})[:.,](\d{2})$")
limpiados = 0
for c in comps:
    filas = list(c.get("dorsales", []))
    for p in c.get("pruebas", []):
        filas += p.get("resultados", []) + p.get("series", [])
    for r in filas:
        m = _T.search(r.get("club") or "")
        if not m:
            continue
        r["club"] = r["club"][:m.start()]; limpiados += 1
        if "serie" in r and not r.get("marca"):
            r["marca"] = m.group(0).strip(); r["marca_seg"] = round(int(m.group(1))*60 + int(m.group(2)) + int(m.group(3))/100, 2)
# Lanzamiento de cuerda pegado al final de la prueba anterior: filas sin año al final de una prueba individual
# (tiempos de 10-30 s). Se separan en su propia prueba, que cuenta como prueba por parejas.
separadas = 0
for c in comps:
    nuevas = []
    for p in c.get("pruebas", []):
        rs = p.get("resultados", [])
        if p.get("relevo") or not rs:
            continue
        # punto de corte: la clasificación vuelve a empezar en 1 y los tiempos caen a menos del 60 % de los anteriores
        cola = 0
        for i in range(3, len(rs)):
            prev = sorted(r["segundos"] for r in rs[:i] if r.get("segundos"))
            r = rs[i]
            if r.get("puesto") == 1 and rs[i - 1].get("puesto") != 1 and r.get("segundos") and prev and r["segundos"] < 0.6 * prev[len(prev) // 2]:
                cola = len(rs) - i
                break
        if cola:
            sueltas, p["resultados"] = rs[-cola:], rs[:-cola]
            for r in sueltas:
                r["integrantes"] = [r.pop("nombre")]; r.pop("anio", None); r.pop("id", None); r["equipo"] = ""
            nuevas.append({"num": f"{p['num']}L", "nombre": f"Lanzamiento de cuerda {p.get('categoria') or ''}".strip(), "categoria": p.get("categoria"),
                           "sexo": "mixta", "relevo": True, "resultados": sueltas, "hora": "", "series": []})
            separadas += len(sueltas)
    c["pruebas"] += nuevas
# Clubes que solo cambiaron de nombre: se muestran con el nombre actual (confirmado por Juan).
MISMO_CLUB = {
    "Club Natación Red Mar Top Ten Alicante": "Club Natación Top Ten Alicante",
}
for c in comps:
    filas = list(c.get("dorsales", []))
    for p in c.get("pruebas", []):
        filas += p.get("resultados", []) + p.get("series", [])
    for r in filas:
        if r.get("club") in MISMO_CLUB:
            r["club"] = MISMO_CLUB[r["club"]]
    if c.get("clubes_oficial"):
        c["clubes_oficial"] = {MISMO_CLUB.get(k, k): v for k, v in c["clubes_oficial"].items()}
completados = 0
for c in comps:
    for p in c.get("pruebas", []):
        p["categoria"] = p.get("categoria") or "absoluto"   # opens sin categoría
for c in comps:
    for p in c.get("pruebas", []):
        for r in p.get("resultados", []):
            if r.get("nombre") and not r.get("anio"):
                a = anios.get(_n(r["nombre"]))
                if a and len(a) == 1:
                    r["anio"] = a.pop() if False else next(iter(a)); r["id"] = f"{_n(r['nombre'])}|{r['anio']}"; completados += 1

# Privacidad: se publica el primer apellido entero y solo la inicial del segundo ("GARCIA L., ANA").
# Las partículas que van delante del segundo apellido (DE, LA...) se quitan. El id se rehace con el nombre corto.
PARTICULAS = {"DE", "DEL", "LA", "LAS", "LOS", "Y", "I", "DA", "DO", "DOS", "VAN", "VON"}
def _corta(tokens, n=1):
    if len(tokens) < 2: return tokens
    ult = tokens[-1]; resto = tokens[:-1]
    while len(resto) > 1 and _n(resto[-1]) in PARTICULAS: resto = resto[:-1]
    return resto + [ult[:n] + "."]
# Clave que no depende del orden (FSSCV pone "APELLIDOS, NOMBRE" y la RFESS "NOMBRE APELLIDOS")
_clave = lambda nombre, anio: " ".join(sorted(_re.sub(r"[^A-Z0-9 ]", " ", _n(nombre)).split())) + f"|{anio}"
LETRAS = {}   # clave del nombre completo -> letras del segundo apellido que hacen falta para no confundirlo
def abreviar(nombre, anio=None):
    if not nombre: return nombre
    n = LETRAS.get(_clave(nombre, anio), 1) if anio else 1
    if "," in nombre:                                   # FSSCV: "APELLIDO1 APELLIDO2, NOMBRE"
        ap, no = nombre.split(",", 1)
        return " ".join(_corta(ap.split(), n)) + ", " + no.strip()
    return " ".join(_corta(nombre.split(), n))        # RFESS: "NOMBRE APELLIDO1 APELLIDO2"
# 0) Personas que han pedido no salir (datos/retirados.json): se quitan antes de todo lo demás
ret_p = src / "retirados.json"
RETIRADOS = {_clave(x["nombre"], x.get("anio")) for x in (json.loads(ret_p.read_text(encoding="utf-8")).get("personas", []) if ret_p.exists() else [])}
RET_SIN_ANIO = {k.rsplit("|", 1)[0] for k in RETIRADOS}
def retirado(nombre, anio=None):
    if not nombre or not RETIRADOS: return False
    return _clave(nombre, anio) in RETIRADOS if anio else _clave(nombre, "").rsplit("|", 1)[0] in RET_SIN_ANIO
if RETIRADOS:
    quitadas = 0
    for c in comps:
        antes = len(c.get("dorsales", []))
        c["dorsales"] = [r for r in c.get("dorsales", []) if not retirado(r.get("nombre"), r.get("anio"))]
        quitadas += antes - len(c["dorsales"])
        for p in c.get("pruebas", []):
            for k in ("resultados", "series", "preliminares", "finales"):
                antes = len(p.get(k, []))
                p[k] = [r for r in p.get(k, []) if not retirado(r.get("nombre"), r.get("anio"))]
                quitadas += antes - len(p[k])
                for r in p[k]:
                    if r.get("integrantes"):
                        r["integrantes"] = [n for n in r["integrantes"] if not retirado(n)]
    print(f"{len(RETIRADOS)} personas retiradas a petición ({quitadas} filas quitadas)")

# 1) Personas distintas que quedarían iguales (María Martínez Moreno y María Martínez Márquez, mismo año):
#    a esas se les deja el segundo apellido con más letras hasta que se distingan ("Martínez Mor." / "Martínez Már.").
#    Si los dos nombres son casi iguales es una errata del PDF y se tratan como la misma persona.
from difflib import SequenceMatcher
completos = {}
for c in comps:
    filas = list(c.get("dorsales", []))
    for p in c.get("pruebas", []):
        filas += p.get("resultados", []) + p.get("series", []) + p.get("preliminares", []) + p.get("finales", [])
    for r in filas:
        if r.get("nombre") and r.get("anio"):
            completos.setdefault(f"{_n(abreviar(r['nombre']))}|{r['anio']}", {})[_n(r["nombre"])] = r["nombre"]
distinguidos = 0
for corto, grupo in completos.items():
    nombres = list(grupo)
    if len(nombres) < 2: continue
    personas = []                                       # agrupa erratas
    for x in nombres:
        for g in personas:
            if SequenceMatcher(None, x, g[0]).ratio() >= 0.9: g.append(x); break
        else: personas.append([x])
    if len(personas) < 2: continue
    anio = corto.rsplit("|", 1)[1]
    for n in range(2, 30):
        cortos = {_n(" ".join(_corta(g[0].split(",")[0].split(), n))) for g in personas}
        if len(cortos) == len(personas): break
    for g in personas:
        for x in g: LETRAS[_clave(grupo[x], anio)] = n
    distinguidos += len(personas)
# Récords batidos (tabla de la página de la RFESS): los nombres vienen completos ("Nombre Apellido Apellido").
# Se casan con la persona de la competición para acortarlos igual que en el resto de la app.
por_id = {c["id"]: c for c in comps}
for e in cal:
    recs = e.get("records_batidos")
    if not recs:
        continue
    c = por_id.get(e["id"], {})
    idx = {}
    filas = list(c.get("dorsales", []))
    for p in c.get("pruebas", []):
        filas += p.get("resultados", []) + p.get("series", []) + p.get("preliminares", [])
    for r in filas:
        if r.get("nombre") and r.get("anio"):
            idx[frozenset(_n(r["nombre"]).replace(",", " ").split())] = (r["nombre"], r["anio"])
    for rc in recs:
        cortos = []
        for nm in rc.get("nombres", []):
            full, anio = idx.get(frozenset(_n(nm).replace(",", " ").split()), (None, None))
            if not full:
                w = nm.split()
                full = f"{' '.join(w[1:])}, {w[0]}" if len(w) > 1 else nm
            if RETIRADOS and retirado(full, anio):
                continue
            cortos.append(abreviar(full, anio))
        rc["nombres"] = cortos
# 2) Se aplica a todas las filas y se rehace el id con el nombre corto
for c in comps:
    filas = list(c.get("dorsales", []))
    for p in c.get("pruebas", []):
        filas += p.get("resultados", []) + p.get("series", []) + p.get("preliminares", []) + p.get("finales", [])
    for r in filas:
        if r.get("nombre"):
            r["nombre"] = abreviar(r["nombre"], r.get("anio"))
            if r.get("id"):
                r["id"] = f"{_n(r['nombre'])}|{r['id'].rsplit('|', 1)[1]}"
        if r.get("integrantes"):
            r["integrantes"] = [abreviar(x) for x in r["integrantes"]]
print(f"{distinguidos} personas con el segundo apellido más largo para no confundirlas")

# Vídeo en directo de cada canal (datos/videos.json, lo rellena scripts/youtube.py)
vid_p = src / "videos.json"
if vid_p.exists():
    vids = json.loads(vid_p.read_text(encoding="utf-8"))
    for e in cal:
        for v in e.get("videos") or []:
            if vids.get(v["canal"]): v["video"] = vids[v["canal"]]["id"]

# Españoles en internacionales de Liveheats (datos/liveheats.json, lo rellena scripts/liveheats.py): se cuelgan de su competición.
lh_p = src / "liveheats.json"
if lh_p.exists():
    lh = json.loads(lh_p.read_text(encoding="utf-8")).get("competiciones", {})
    corto3 = lambda n: abreviar(n) if n and len(n.split()) >= 3 else n   # "Nombre Apellido1 Apellido2" -> "Nombre Apellido1 A."
    for e in cal:
        d = lh.get(f"{e['inicio']}|{e['titulo']}")
        if not d: continue
        for ev in d["eventos"]:
            for pr in ev["pruebas"]:
                for se in pr["series"]:
                    if se.get("ganador"): se["ganador"].pop("parciales", None)
                    for t in se.get("todos") or []:
                        if " Team " in (t["n"] or ""): t["eq"] = True
                        if not t.get("eq"): t["n"] = corto3(t["n"])
                    se["espanoles"] = [f for f in se["espanoles"] if f.get("relevo") or not retirado(f["nombre"])]
                    if se.get("todos"): se["todos"] = [t for t in se["todos"] if t.get("eq") or not retirado(t["n"])]
                    for f in se["espanoles"]:
                        f["miembros"] = [m for m in f.get("miembros") or [] if not retirado(m)]
                        f.pop("parciales", None)   # no se usan en la app y pesan mucho
                        if " Team " in (f["nombre"] or ""): f["relevo"] = True        # "ESP - Spain Team A - ...": es un equipo
                        if not f.get("relevo"): f["nombre"] = corto3(f["nombre"])   # el nombre de un club no se recorta
                        f["miembros"] = [corto3(m) for m in f.get("miembros") or []]
        e["lh"] = d

robot = {}
log_p = src / "robot-log.json"
if log_p.exists():
    lg = json.loads(log_p.read_text(encoding="utf-8"))
    robot = {k: (len(v) if isinstance(v, list) else v) for k, v in lg.items() if k in ("fin", "modo", "competiciones_revisadas", "nuevas", "procesadas", "pendientes")}
    # Solo cuentan como error los fallos leyendo competiciones; los de YouTube y Liveheats son pasajeros y van aparte.
    extras = ("youtube", "liveheats")
    errs = lg.get("errores") or []
    robot["errores"] = sum(1 for e in errs if not str(e.get("url", "")).startswith(extras))
    robot["avisos"] = sorted({("vídeo de YouTube" if str(e.get("url", "")).startswith("youtube") else "Liveheats")
                              for e in errs if str(e.get("url", "")).startswith(extras)}
                             | ({"web de la FSSCV"} if lg.get("avisos") else set()))
# Ranking Nacional de la RFESS, en su propio archivo (se carga aparte)
rk_p = src / "ranking-rfess.json"
rc_p, mn_p = src / "records-rfess.json", src / "minimas.json"
leer_js = lambda f: f.read_text(encoding="utf-8") if f.exists() else "null"
def rfess_corto(f):
    if not f.exists(): return "null"
    rk = json.loads(f.read_text(encoding="utf-8"))
    for k, filas in list(rk.get("pruebas", {}).items()):
        filas[:] = [f for f in filas if not retirado(f[1], f[2])]
        for fila in filas: fila[1] = abreviar(fila[1], fila[2])
    return json.dumps(rk, ensure_ascii=False)
(out.parent / "rfess.js").write_text("window.RFESS = " + rfess_corto(rk_p) + ";\nwindow.RECORDS = " + leer_js(rc_p) +
                                     ";\nwindow.MINIMAS = " + leer_js(mn_p) + ";\n", encoding="utf-8")
playas = [c for c in comps if c.get("medio") == "playa"]
# Entre la inscripción y el día, a veces se cambia una prueba por otra. Cuando ya ha pasado, las que no
# tienen resultados no se hicieron: se quitan para que no salgan como pendientes.
fin_de = {e["id"]: e.get("fin") or e["inicio"] for e in cal}
for c in playas:
    if fin_de.get(c["id"], "9999") < date.today().isoformat() and any(p["resultados"] for p in c["pruebas"]):
        c["pruebas"] = [p for p in c["pruebas"] if p["resultados"]]
comps = [c for c in comps if c.get("medio") != "playa"]
texto = json.dumps({"calendario": cal, "competiciones": comps, "robot": robot}, ensure_ascii=False)
# Huella de los datos: la app abierta consulta data/version.json (pocos bytes) para saber si hay datos nuevos.
import hashlib
huella = hashlib.sha1(texto.encode("utf-8")).hexdigest()[:12]
out.write_text("window.DATA = " + texto + ";\nwindow.DATA_V = " + json.dumps(huella) + ";\n", encoding="utf-8")
# Playa: puestos y puntos, sin tiempos. Lleva su propia huella para que la app sepa cuándo cambia.
playa = json.dumps({"competiciones": playas}, ensure_ascii=False)
huella_playa = hashlib.sha1(playa.encode("utf-8")).hexdigest()[:12]
(out.parent / "playa.js").write_text("window.PLAYA = " + playa + ";\nwindow.PLAYA_V = " + json.dumps(huella_playa) + ";\n", encoding="utf-8")
(out.parent / "version.json").write_text(json.dumps({"v": huella, "playa": huella_playa}), encoding="utf-8")
print(f"{limpiados} clubes limpiados; {separadas} filas de lanzamiento separadas; {completados} años completados; {len(cal)} en calendario, {len(comps)} con datos, {len(playas)} de playa -> {out}")
