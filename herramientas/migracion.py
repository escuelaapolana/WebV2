#!/usr/bin/env python3
"""
migracion.py · aplicar migraciones dejando constancia (plan maestro B0.3).

  python3 herramientas/migracion.py aplicar migraciones/NNN_algo.sql [--autor "Claude · Andrés"]
      Aplica el fichero en UNA transacción (si falla algo, no queda nada a medias)
      y apunta en migraciones_aplicadas fichero, huella, quién y cuándo.
      Si ya consta como aplicada, para (usa --otra-vez para forzar, p. ej. un
      create or replace que se ha corregido).
  python3 herramientas/migracion.py pendientes
      Lista los ficheros de migraciones/ que no constan como aplicados.
  python3 herramientas/migracion.py estado NNN
      Dice si consta y cuándo.

Usa .secrets/psql.sh (base REAL de producción). Cada uno tiene el suyo.
También deja apolana.autor puesto, para que el registro de cambios (mig 565)
sepa quién ha tocado los datos.
"""
import hashlib, os, re, subprocess, sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PSQL = os.path.join(RAIZ, '.secrets', 'psql.sh')
CARPETA = os.path.join(RAIZ, 'migraciones')


def psql(sql, *extra):
    r = subprocess.run(['bash', PSQL, '-At', '-v', 'ON_ERROR_STOP=1', *extra],
                       input=sql, capture_output=True, text=True)
    return r.returncode, r.stdout, r.stderr


def lit(s):
    return "'" + str(s).replace("'", "''") + "'"


def aplicadas():
    rc, out, err = psql("select fichero from migraciones_aplicadas;")
    if rc:
        raise SystemExit(err.strip())
    return set(l for l in out.splitlines() if l.endswith('.sql'))


def main(a):
    if not a or a[0] not in ('aplicar', 'pendientes', 'estado'):
        raise SystemExit(__doc__)
    if a[0] == 'pendientes':
        hechas = aplicadas()
        falta = sorted(f for f in os.listdir(CARPETA) if re.match(r'^\d{3}_.*\.sql$', f) and f not in hechas)
        print('\n'.join(falta) if falta else 'Todas las migraciones constan como aplicadas.')
        return
    if a[0] == 'estado':
        rc, out, err = psql("select fichero, aplicada_en, aplicada_por, registrada_despues from migraciones_aplicadas "
                            "where fichero like %s order by 1;" % lit(a[1] + '%'), '-F', ' · ')
        print(out.strip() or 'No consta.')
        return
    ruta = a[1]
    autor = a[a.index('--autor') + 1] if '--autor' in a else os.environ.get('APOLANA_AUTOR', 'Claude por psql')
    fichero = os.path.basename(ruta)
    if not re.match(r'^\d{3}_.*\.sql$', fichero):
        raise SystemExit('El nombre tiene que ser NNN_algo.sql')
    if fichero in aplicadas() and '--otra-vez' not in a:
        raise SystemExit('%s ya consta como aplicada. Usa --otra-vez si de verdad hay que repetirla.' % fichero)
    cuerpo = open(ruta, encoding='utf-8').read()
    huella = hashlib.sha1(cuerpo.encode()).hexdigest()
    sql = ("begin;\nselect set_config('apolana.autor', %s, true);\n" % lit(autor) + cuerpo +
           "\n;insert into public.migraciones_aplicadas (fichero, numero, huella, aplicada_por) values (%s, %d, %s, %s)\n"
           " on conflict (fichero) do update set huella = excluded.huella, aplicada_en = now(),"
           " aplicada_por = excluded.aplicada_por, registrada_despues = false;\ncommit;\n"
           % (lit(fichero), int(fichero[:3]), lit(huella), lit(autor)))
    rc, out, err = psql(sql)
    if rc:
        print(err.strip(), file=sys.stderr)
        raise SystemExit('No se ha aplicado nada (transacción deshecha).')
    print('Aplicada y apuntada: %s' % fichero)


if __name__ == '__main__':
    main(sys.argv[1:])
