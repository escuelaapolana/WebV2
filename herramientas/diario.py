#!/usr/bin/env python3
"""
diario.py · lleva cada commit de la web al «Diario de cambios» del panel
(tabla diario_cambios, mig 563; se ve en admin/diario/).

    python3 herramientas/diario.py            # trae los commits que falten
    python3 herramientas/diario.py --nota "Área" "Título" ["detalle"] [--tipo dato] [--quien "Claude · Adriana"]

Los commits se leen de origin/main (hace `git fetch` antes), así entran
también los de Adriana aunque este Mac no haya hecho pull. Cada commit
entra una sola vez (índice único por hash). Quién lo hizo se deduce:
autor + «Co-Authored-By: Claude» → «Claude · <autor>».

Necesita .secrets/psql.sh (la base real). Se lanza solo cada hora desde
launchd (com.apolana.diario) y se puede lanzar a mano cuando se quiera.
"""
import csv, io, os, subprocess, sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PSQL = ['bash', os.path.join(RAIZ, '.secrets', 'psql.sh'), '-v', 'ON_ERROR_STOP=1', '-q']
SEP_C, SEP_F = '\x1e', '\x1f'


def corto(nombre):
    n = (nombre or '').strip()
    if n.lower().startswith('andr'):
        return 'Andrés'
    if n.lower().startswith('adriana'):
        return 'Adriana'
    return n or 'Desconocido'


def commits():
    subprocess.run(['git', '-C', RAIZ, 'fetch', '-q', 'origin'], check=False)
    fmt = SEP_C + '%H' + SEP_F + '%aI' + SEP_F + '%an' + SEP_F + '%B'
    out = subprocess.run(['git', '-C', RAIZ, 'log', 'origin/main', '--format=' + fmt],
                         capture_output=True, text=True, check=True).stdout
    filas = []
    for bloque in out.split(SEP_C)[1:]:
        h, cuando, autor, cuerpo = bloque.split(SEP_F, 3)
        lineas = [l for l in cuerpo.strip().splitlines()]
        claude = any('co-authored-by: claude' in l.lower() for l in lineas)
        texto = '\n'.join(l for l in lineas if not l.lower().startswith('co-authored-by')).strip()
        primera = texto.splitlines()[0] if texto else ''
        area, resto = (primera.split(' · ', 1) + [''])[:2] if ' · ' in primera[:60] else ('', primera)
        titulo = resto.split('. ')[0].strip()
        if len(titulo) > 180:
            titulo = titulo[:177].rstrip() + '…'
        detalle = texto if texto != (area + ' · ' + titulo if area else titulo) else ''
        quien = ('Claude · ' + corto(autor)) if claude else corto(autor)
        filas.append([cuando, quien, area.strip() or None, titulo or '(sin mensaje)', detalle or None, h])
    return filas


def sincronizar():
    filas = commits()
    buf = io.StringIO()
    w = csv.writer(buf)
    for f in filas:
        w.writerow(['' if v is None else v for v in f])
    sql = (
        "begin;\n"
        "select set_config('apolana.autor','diario.py (commits de la web)', true);\n"
        "create temp table _d (cuando timestamptz, quien text, area text, titulo text, detalle text, ref text) on commit drop;\n"
        "\\copy _d from stdin with (format csv)\n" + buf.getvalue() + "\\.\n"
        "insert into diario_cambios (cuando, quien, area, titulo, detalle, tipo, origen, ref)\n"
        "  select cuando, quien, nullif(area,''), titulo, nullif(detalle,''), 'cambio', 'git', ref from _d\n"
        "  on conflict (ref) where origen = 'git' do nothing;\n"
        "select 'nuevos: ' || count(*) from diario_cambios where origen='git' and created_at > now() - interval '1 minute';\n"
        "commit;\n")
    r = subprocess.run(PSQL + ['-At'], input=sql, capture_output=True, text=True)
    if r.returncode:
        sys.exit('No se pudo guardar en el diario: ' + r.stderr.strip())
    print((r.stdout.strip().splitlines() or ['ok'])[-1], '· commits leídos:', len(filas))


def nota(args):
    tipo, quien = 'operativo', 'Claude · Andrés'
    if '--tipo' in args:
        i = args.index('--tipo'); tipo = args[i + 1]; del args[i:i + 2]
    if '--quien' in args:
        i = args.index('--quien'); quien = args[i + 1]; del args[i:i + 2]
    area, titulo = args[0], args[1]
    detalle = args[2] if len(args) > 2 else None
    lit = lambda s: 'null' if s is None else "'" + s.replace("'", "''") + "'"
    sql = ("begin; select set_config('apolana.autor','diario.py (nota)', true);\n"
           "insert into diario_cambios (quien, area, titulo, detalle, tipo) values (%s,%s,%s,%s,%s);\ncommit;\n"
           % (lit(quien), lit(area), lit(titulo), lit(detalle), lit(tipo)))
    r = subprocess.run(PSQL, input=sql, capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stderr.strip())
    print('Apuntado en el diario.')


if __name__ == '__main__':
    a = sys.argv[1:]
    if a and a[0] == '--nota':
        nota(a[1:])
    else:
        sincronizar()
