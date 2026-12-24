"""Lector de los PDF de playa de la FSSCV.

En playa no hay tiempos: cada fila trae puesto, nombre, año, club y puntos. En los relevos la primera
línea lleva el club y las siguientes, el resto del equipo.

En los absolutos hay una clasificación general, que es la que da puntos al club, y otras por edad
(juvenil, júnior) con las mismas personas. Esas no se repiten como pruebas: a cada persona se le apunta
su puesto en su grupo de edad ("grupo" y "puesto_grupo").
"""
import re
import pdfplumber
import parser as P

ESTADO = r"Baja|Descalificad[oa]|No [Pp]resentad[oa]|Retirad[oa]|DNS|DNF|DSQ|DQ"
FIN = rf"(\d+|{ESTADO})(?: (\d+))?$"
INDIVIDUAL = re.compile(rf"^(\d+) ({P.NAME}) ((?:19|20)\d{{2}}) ({P.CLUB_A}) {FIN}")
EQUIPO = re.compile(rf"^(\d+) (?:({P.NAME}) )?({P.CLUB_A}) \(([^()]+)\) {FIN}")
COMPANERO = re.compile(rf"^({P.NAME})$")
SEXO = r"(?:[Ff]emenin[ao]|[Mm]asculin[ao]|[Mm]ixt[ao])"
CATEGORIA = r"(?:benjam[ií]n|alev[ií]n|infantil|cadete|juvenil|j[uú]nior|absolut[ao]|m[aá]ster)"
# "Sprint cadete femenina"; en 2023, también "Sprint cadete F", "Relevo de ocean M mixto x6 cadete" y "Banderas en la playa máster"
TITULO = r"(?!Campeonato|Cpto|Cto|Copa|Circuito|Trofeo|Open|Jocs|Jornada)[A-ZÁÉÍÓÚ][a-záéíóú][^\d()]*?"   # no es el nombre del campeonato
PRUEBA = re.compile(rf"^{TITULO}(?:R\d {SEXO}|{SEXO}|(?:x\d )?{CATEGORIA} [FM]|{SEXO} x\d {CATEGORIA}|m[aá]ster)$")
GRUPO = re.compile(rf"^({CATEGORIA})(?: \d\d-\d\d)? \({SEXO}\)$", re.I)
GENERAL = re.compile(r"^(\d+) (.+?) (\d+)$")
FECHA = re.compile(r"^(\d{1,2} \w+\.? \d{4})(?: - \d{1,2} \w+\.? \d{4})? \((?:Playa|Rescue)\)")
INSCRITO = re.compile(rf"^(\d+) ({P.NAME}) ((?:19|20)\d{{2}}) ({P.CLUB_A})$")
INSCRITO_EQUIPO = re.compile(rf"^(\d+) (?:{P.NAME} )?({P.CLUB_A}) \(([^()]+)\)$")
SERIE = re.compile(r"^Serie: (\d+)")
FILA = re.compile(rf"^\d+ .+ {FIN}")   # cualquier línea que parece un resultado, para saber cuántas faltan


def paginas(pdf):
    """Algunos PDF pintan cada letra dos veces: se quitan las repetidas."""
    with pdfplumber.open(pdf) as p:
        for pg in p.pages:
            yield [l.strip() for l in (pg.dedupe_chars().extract_text() or "").splitlines() if l.strip()]


def es_playa(pdf):
    with pdfplumber.open(pdf) as p:
        texto = "\n".join((pg.extract_text() or "") for pg in p.pages[:2])
    if "(Playa)" in texto:
        return True
    return "(Rescue)" in texto and "Piscina" not in texto and not re.search(P.TIME, texto)   # así venía en 2023


def nombre_prueba(l):
    """La misma prueba viene escrita de varias maneras según el año: aquí se dejan todas igual."""
    n = P.clean_event(l)
    n = re.sub(r"\bmaster\b", "máster", n).replace("categoría ", "").replace("máster máster", "máster")
    n = re.sub(r" (?:r\d|x\d|m|en m)(?= )", "", n)                                  # restos de distancias y equipos
    n = re.sub(r" mixto (benjamín|alevín|infantil|cadete)$", r" \1 mixta", n)
    n = n.replace("absoluto", "absoluta").replace("femenino", "femenina").replace("masculino", "masculina")
    n = n.replace("relevo sprint playa", "relevo sprint").replace("relevo de ocean", "relevo ocean")
    return n.replace("correr, nadar, ", "correr, nadar y ")


def cabecera(pdf):
    """El título puede ocupar varias líneas; la app usa el del calendario, así que basta con lugar y fecha."""
    lineas = next(paginas(pdf), [])
    for i, l in enumerate(lineas):
        if m := FECHA.match(l):
            titulo = [x for x in lineas[:i - 1] if not re.match(r"Página|Resultados|Rondas|<|\W", x)]
            return {"nombre": titulo[-1] if titulo else "", "lugar": lineas[i - 1], "fecha": m.group(1)}
    return {}


def leer_resultados(pdf):
    """Devuelve las pruebas, la clasificación oficial de clubes (si el PDF la trae) y cuántas filas se han leído."""
    pruebas, oficial, leidas = {}, {}, 0
    actual, equipo, grupo = None, None, None
    for lineas in paginas(pdf):
        general = any("Clasificación General" in l for l in lineas)
        for l in lineas:
            if general:
                if (m := GENERAL.match(l)) and "Playa" not in l:
                    oficial[m.group(2)] = int(m.group(3))
                continue
            if m := GRUPO.match(l):
                grupo, equipo = "máster" if P.norm(m.group(1)) == "MASTER" else P._cat(m.group(1)), None
                continue
            if PRUEBA.match(l):
                titulo, equipo = nombre_prueba(l), None
                if titulo.endswith("máster"):   # sin sexo: la federación pone primero a las mujeres
                    titulo += " masculina" if f"{titulo} femenina" in pruebas else " femenina"
                if titulo in pruebas or actual is None or not _es_repeticion(titulo, actual["nombre"]):
                    if not (actual and titulo == actual["nombre"]):
                        grupo = None
                    actual = pruebas.setdefault(titulo, {"nombre": titulo, **P.event_meta(titulo), "resultados": []})
                continue
            if actual is None:
                continue
            if m := INDIVIDUAL.match(l):
                n, nombre, anio, club, pos, puntos = m.groups()
                leidas += 1
                fila = {"puesto": int(pos if pos.isdigit() else n), "nombre": P.clean_name(nombre), "anio": int(anio),
                        "club": club.strip(), "id": P.athlete_id(nombre, anio), **_marca(pos, puntos)}
                equipo = None
                if grupo:
                    _apuntar_grupo(actual, fila, grupo)
                else:
                    actual["resultados"].append(fila)
            elif m := EQUIPO.match(l):
                n, nombre, club, cual, pos, puntos = m.groups()
                leidas += 1
                equipo = {"puesto": int(pos if pos.isdigit() else n), "club": club.strip(), "equipo": cual,
                          "integrantes": [P.clean_name(nombre)] if nombre else [], **_marca(pos, puntos)}
                actual["relevo"] = True
                actual["resultados"].append(equipo)
            elif (m := COMPANERO.match(l)) and equipo is not None and len(equipo["integrantes"]) < 8:
                equipo["integrantes"].append(P.clean_name(m.group(1)))
    lista = [p for p in pruebas.values() if p["resultados"]]
    _separar_clubes(lista, oficial)
    return lista, oficial, leidas


def _separar_clubes(pruebas, oficial):
    """'STANCIU, ANTONIO VLAD Club X': si el último nombre se ha pegado al club, vuelve a su sitio."""
    filas = [r for p in pruebas for r in p["resultados"]]
    clubes = set(oficial) | {r["club"] for r in filas if "equipo" not in r}
    for r in filas:
        if r["club"] in oficial or "equipo" in r and r["club"] in clubes:
            continue
        dueno = max((c for c in clubes if r["club"].endswith(" " + c)), key=len, default=None)
        if dueno and (suelto := r["club"][:-len(dueno) - 1]).isupper():
            r["club"] = dueno
            if "equipo" in r and r["integrantes"]:
                r["integrantes"][0] += " " + suelto
            elif "nombre" in r:
                r["nombre"] += " " + suelto
                r["id"] = P.athlete_id(r["nombre"], str(r["anio"]))


def _es_repeticion(titulo, anterior):
    """'Sprint juvenil femenina' o 'Sprint femenina' justo después de 'Sprint absoluta femenina'."""
    base = lambda t: re.sub(r" (absolut[ao]|juvenil)(?= )", "", t)
    return "absolut" in anterior and titulo != anterior and base(titulo) == base(anterior) and "máster" not in titulo


def _marca(pos, puntos):
    estado = "OK" if pos.isdigit() else "No presentado" if P.norm(pos).startswith("NO PRES") else pos
    # Algunos PDF imprimen puntos junto a un descalificado; la clasificación oficial no los cuenta.
    return {"tiempo": None, "segundos": None, "estado": estado, "puntos": int(puntos or 0) if estado == "OK" else 0}


def _apuntar_grupo(prueba, fila, grupo):
    """'absoluta' dentro de los grupos de edad quiere decir 'el resto': no aporta nada."""
    if grupo not in ("juvenil", "júnior"):
        return
    for r in prueba["resultados"]:
        if r.get("id") == fila["id"]:
            r["grupo"] = grupo
            if fila["estado"] == "OK":
                r["puesto_grupo"] = fila["puesto"]
            return


def leer_inscritos(pdf):
    """Listas de salida ('Serie: 1') o listas de inscritos, que no llevan serie: ahí se pone 0."""
    pruebas, actual, serie = {}, None, 0
    for lineas in paginas(pdf):
        for l in lineas:
            if "ampeonato" in l:   # el nombre del campeonato, a veces encima de otra línea: no es una prueba
                actual = None
            elif PRUEBA.match(l):
                titulo = nombre_prueba(l)
                if actual is not pruebas.get(titulo):
                    serie = 0
                actual = pruebas.setdefault(titulo, [])
            elif m := SERIE.match(l):
                serie = int(m.group(1))
            elif actual is None:
                continue
            elif m := INSCRITO.match(l):
                calle, nombre, anio, club = m.groups()
                actual.append({"serie": serie, "calle": int(calle), "nombre": P.clean_name(nombre), "anio": int(anio),
                               "club": club.strip(), "id": P.athlete_id(nombre, anio), "marca": None, "marca_seg": None,
                               "marca_piscina": None})
            elif m := INSCRITO_EQUIPO.match(l):
                calle, club, cual = m.groups()
                actual.append({"serie": serie, "calle": int(calle), "club": club.strip(), "equipo": cual,
                               "marca": None, "marca_seg": None, "marca_piscina": None})
    return pruebas


def filas(pdf):
    """Las líneas del PDF que parecen un resultado, sin la clasificación de clubes: sirven para saber si falta alguna."""
    return [l for ls in paginas(pdf) if not any("Clasificación General" in l for l in ls)
            for l in ls if FILA.match(l) and "(Playa)" not in l and not l.startswith("de Deportes")]


def construir(resultados, series, dorsales):
    """Lo mismo que parser.build, pero de playa. Cada argumento es una lista de PDF (puede estar vacía)."""
    comp = {**cabecera((resultados + series + dorsales)[0]), "medio": "playa", "piscina": None}
    pruebas, oficial, inscritos, leidas = [], {}, {}, 0
    for f in resultados:
        p, o, n = leer_resultados(f)
        pruebas += p
        oficial.update(o)
        leidas += n
    for f in series:
        for k, v in leer_inscritos(f).items():
            inscritos.setdefault(k, []).extend(v)
    por_nombre = {p["nombre"]: p for p in pruebas}
    comp["pruebas"] = []
    for i, n in enumerate(dict.fromkeys(list(por_nombre) + list(inscritos)), 1):
        p = por_nombre.get(n) or {"nombre": n, **P.event_meta(n), "resultados": []}
        lista = inscritos.get(n, [])
        p["relevo"] = p["relevo"] or any("nombre" not in f for f in lista)
        comp["pruebas"].append({"num": i, **p, "hora": None, "series": lista})
    comp["dorsales"] = [d for f in dorsales for d in P.parse_dorsales(f)]
    if oficial:
        comp["clubes_oficial"] = oficial
    return comp, leidas
