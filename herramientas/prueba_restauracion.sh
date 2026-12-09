#!/bin/bash
# prueba_restauracion.sh · comprueba que una copia de seguridad se puede
# RECUPERAR de verdad (plan maestro B0.2). Hecho por primera vez el 9-dic-2026.
#
#   bash herramientas/prueba_restauracion.sh [fichero.gpg]   (por defecto, la última copia)
#
# 1. Descifra la copia en una carpeta temporal privada.
# 2. La carga en el proyecto de PRUEBAS (apolana-pruebas-restauracion,
#    .secrets/psql_pruebas.sh), NUNCA en la base del club: cuentas (auth),
#    esquema y datos (public) e índice de ficheros (storage).
# 3. Compara con la base real: cuentas, buckets, objetos, tablas, funciones,
#    políticas, vistas y filas tabla por tabla. Lo que cambie entre la hora de
#    la copia y ahora (asistencia, feedback, registros…) sale como diferencia
#    pequeña y es normal; una tabla que falte o con muchas menos filas, no.
# 4. BORRA lo restaurado del proyecto de pruebas y la carpeta temporal: los
#    datos personales no se quedan en ningún sitio más.
# Errores esperables al cargar: «permission denied to change default
# privileges», «schema public already exists» y auth.schema_migrations.
set -uo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
REAL() { bash "$DIR/.secrets/psql.sh" "$@"; }
PRU()  { bash "$DIR/.secrets/psql_pruebas.sh" "$@"; }
F="${1:-$(ls -t "$HOME/Proyectos/Apolana-backups"/apolana_*.gpg | head -1)}"
T="$(mktemp -d)"; chmod 700 "$T"
limpiar() {
  echo "Borrando lo restaurado del proyecto de pruebas…"
  PRU -q -c "drop schema if exists public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role; grant all on schema public to postgres, service_role;
              set session_replication_role = replica; delete from storage.objects; delete from storage.buckets; delete from auth.identities; delete from auth.users;" 2>&1 | grep ERROR
  rm -rf "$T"
}
trap limpiar EXIT
echo "Copia: $(basename "$F")"
gpg --batch --quiet --passphrase-file "$DIR/.secrets/copia_clave" -d "$F" | tar -xz -C "$T" || { echo "No se ha podido descifrar"; exit 1; }
C="$(ls -d "$T"/*/)"
PRU -q -c "create extension if not exists btree_gist with schema public; create extension if not exists unaccent with schema public;"
echo "1/3 cuentas";   { echo "set session_replication_role = replica;"; cat "$C/auth_datos.sql"; }    | PRU -q 2>&1 | grep -c ERROR
echo "2/3 public";    PRU -q -f "$C/public.sql" 2>&1 | grep ERROR | sed 's/psql:[^ ]*: //' | sort | uniq -c
echo "3/3 storage";   { echo "set session_replication_role = replica;"; cat "$C/storage_indice.sql"; } | PRU -q 2>&1 | grep -c ERROR
Q="select 'auth.users', count(*) from auth.users union all select 'auth.identities', count(*) from auth.identities
   union all select 'storage.buckets', count(*) from storage.buckets union all select 'storage.objects', count(*) from storage.objects
   union all select 'tablas', count(*) from pg_tables where schemaname='public'
   union all select 'funciones', count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where nspname='public'
   union all select 'politicas', count(*) from pg_policies where schemaname='public'
   union all select 'vistas', count(*) from pg_views where schemaname='public'"
echo; echo "Estructura y cuentas (real · copia):"
join -t'|' <(REAL -At -F'|' -c "$Q" | sort) <(PRU -At -F'|' -c "$Q" | sort) | awk -F'|' '{printf "  %-16s %7s · %-7s %s\n",$1,$2,$3,($2==$3?"✓":"≠")}'
GEN="select string_agg(format('select %L, count(*) from public.%I', tablename, tablename), ' union all ') from pg_tables where schemaname='public'"
PRU -At -F'|' -c "$(PRU -At -c "$GEN")" | sort > "$T/p"
REAL -At -F'|' -c "begin; set transaction read only; $(REAL -At -c "$GEN"); rollback;" | grep '|' | sort > "$T/r"
echo; echo "Tablas que solo están en la real (creadas después de la copia o perdidas): $(comm -23 <(cut -d'|' -f1 "$T/r") <(cut -d'|' -f1 "$T/p") | tr '\n' ' ')"
join -t'|' "$T/r" "$T/p" | awk -F'|' '$2!=$3{printf "  ≠ %-32s real %-7s copia %s\n",$1,$2,$3} {n++; if($2==$3)ok++} END{printf "Filas: %d de %d tablas iguales.\n", ok, n}'
