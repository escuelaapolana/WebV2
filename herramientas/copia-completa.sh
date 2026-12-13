#!/bin/bash
# ============================================================
# copia-completa.sh · copia de seguridad COMPLETA de Apolana
# ------------------------------------------------------------
# A diferencia de backup.sh (solo el esquema public), esta copia lleva:
#   1. base de datos: esquema public completo (datos, funciones, RLS)
#   2. cuentas de acceso: datos del esquema auth (usuarios, identidades)
#   3. índice de ficheros: datos de storage (buckets y objetos)
#   4. con --ficheros: los FICHEROS de Storage (DNIs, documentos, fotos…)
# Todo va en un .tar.gz CIFRADO (gpg AES256) en ~/Proyectos/Apolana-backups/.
# La clave de cifrado está en .secrets/copia_clave (se crea sola la primera
# vez): guárdala también en el gestor de contraseñas, sin ella no se abre.
#
#   bash herramientas/copia-completa.sh              # base + cuentas (diaria)
#   bash herramientas/copia-completa.sh --ficheros   # además, Storage (semanal)
#
# Para abrir una copia:
#   gpg --batch --passphrase-file .secrets/copia_clave -d FICHERO.gpg | tar xz
# Guarda las 14 últimas diarias y las 6 últimas con ficheros.
# ============================================================
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)"
SECRET="$(cat "$DIR/.secrets/db_password")"
PW="${SECRET#postgresql://postgres.icaxokjsvhlreuwpyxeb:}"
PW="${PW%%@aws-1-eu-central-1.pooler.supabase.com*}"
CLAVE="$DIR/.secrets/copia_clave"
if [ ! -s "$CLAVE" ]; then
  umask 077; openssl rand -base64 33 > "$CLAVE"
  echo "🔑 Creada la clave de cifrado en .secrets/copia_clave (guárdala en el gestor de contraseñas)."
fi

PGDUMP="/opt/homebrew/opt/libpq/bin/pg_dump"
CON=(-h aws-1-eu-central-1.pooler.supabase.com -p 5432 -U postgres.icaxokjsvhlreuwpyxeb -d postgres)
DEST="$HOME/Proyectos/Apolana-backups"
mkdir -p "$DEST"
STAMP="$(date +%Y%m%d_%H%M)"
TIPO="base"; [ "${1:-}" = "--ficheros" ] && TIPO="completa"
# --si-toca (lo usan las tareas de launchd, que se lanzan cada hora): el Mac
# casi nunca está encendido de madrugada, así que en vez de una hora fija se
# hace la copia la primera vez que el Mac está encendido cuando ya toca:
# base si la última tiene más de 20 h, completa si tiene más de 6 días.
if [ "${2:-${1:-}}" = "--si-toca" ] || [ "${1:-}" = "--si-toca" ]; then
  LIMITE_MIN=$([ "$TIPO" = completa ] && echo 8640 || echo 1200)
  if [ -n "$(find "$DEST" -maxdepth 1 -name "apolana_${TIPO}_*.tar.gz.gpg" -mmin -"$LIMITE_MIN" 2>/dev/null | head -1)" ]; then
    exit 0
  fi
  # Si la completa acaba de fallar, se espera 12 h: cada intento descarga ~190 MB.
  if [ "$TIPO" = completa ] && [ -n "$(find "$DEST/registro/completa-fallo.sello" -mmin -720 2>/dev/null)" ]; then
    exit 0
  fi
  echo "— $(date '+%d/%m %H:%M') · toca copia $TIPO"
fi
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/apolana_$STAMP"; W="$TMP/apolana_$STAMP"

echo "1/3 Base de datos (public)…"
PGPASSWORD="$PW" "$PGDUMP" "${CON[@]}" -n public --no-owner > "$W/public.sql"
echo "2/3 Cuentas de acceso (auth) e índice de ficheros (storage)…"
PGPASSWORD="$PW" "$PGDUMP" "${CON[@]}" -n auth --data-only --no-owner > "$W/auth_datos.sql"
PGPASSWORD="$PW" "$PGDUMP" "${CON[@]}" -n storage --data-only --no-owner \
  -t storage.buckets -t storage.objects > "$W/storage_indice.sql"

if [ "$TIPO" = "completa" ]; then
  echo "3/3 Ficheros de Storage…"
  mkdir -p "$W/storage"
  # La lista sale de la base, no de «supabase storage ls»: esa orden contesta en
  # JSON o en texto según quién la lance, y desde launchd la copia salía SIN
  # ficheros y con un ✅ (13-dic).
  PGPASSWORD="$PW" /opt/homebrew/opt/libpq/bin/psql "${CON[@]}" -AtX -v ON_ERROR_STOP=1 -c \
    "select bucket_id||'/'||name from storage.objects order by 1" > "$TMP/esperados.txt"
  for b in $(cut -d/ -f1 "$TMP/esperados.txt" | sort -u); do
    mkdir -p "$W/storage/$b"
    supabase storage cp -r "ss:///$b" "$W/storage/$b" --experimental \
      --project-ref icaxokjsvhlreuwpyxeb >/dev/null 2>"$TMP/error.txt" \
      || { echo "   ⚠️  no se pudo copiar el bucket $b"; tail -3 "$TMP/error.txt"; }
  done
  # Comprobación fichero a fichero: una copia a medias no cuenta como completa.
  # Sin fichero final, la tarea lo vuelve a intentar a las 12 h.
  TOTAL=0; FALTAN=0
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    TOTAL=$((TOTAL+1))
    [ -e "$W/storage/${f%%/*}/$f" ] || { FALTAN=$((FALTAN+1)); [ "$FALTAN" -le 5 ] && echo "   falta: $f"; }
  done < "$TMP/esperados.txt"
  if [ "$TOTAL" -eq 0 ] || [ "$FALTAN" -gt 0 ]; then
    echo "❌ Copia completa NO hecha: faltan $FALTAN de $TOTAL ficheros. Se reintenta en 12 h."
    mkdir -p "$DEST/registro"; touch "$DEST/registro/completa-fallo.sello"; exit 1
  fi
  echo "   $TOTAL ficheros, todos copiados."
else
  echo "3/3 (ficheros de Storage: solo con --ficheros)"
fi

cat > "$W/LEEME.txt" <<TXT
Copia de seguridad de Apolana · $STAMP · tipo: $TIPO
- public.sql: esquema public completo (psql -f public.sql en una base vacía)
- auth_datos.sql: datos de auth (cuentas). Restaurar con cuidado en un proyecto nuevo.
- storage_indice.sql: filas de storage.buckets / storage.objects
- storage/: los ficheros de cada bucket (solo en las copias «completa»)
TXT

OUT="$DEST/apolana_${TIPO}_${STAMP}.tar.gz.gpg"
tar -C "$TMP" -czf - "apolana_$STAMP" \
  | gpg --batch --yes --symmetric --cipher-algo AES256 --passphrase-file "$CLAVE" -o "$OUT"

# Comprobación: la copia se descifra y contiene la base.
LISTA="$(gpg --batch --passphrase-file "$CLAVE" -d "$OUT" 2>/dev/null | tar -tzf - || true)"
case "$LISTA" in
  *public.sql*) ;;
  *) echo "❌ La copia no se puede abrir: algo ha fallado"; exit 1 ;;
esac

# Rotación: 14 copias base y 6 completas. Se guardan los nombres retirados para
# quitar los mismos de Drive más abajo.
VIEJAS="$( { ls -1t "$DEST"/apolana_base_*.tar.gz.gpg 2>/dev/null | tail -n +15
             ls -1t "$DEST"/apolana_completa_*.tar.gz.gpg 2>/dev/null | tail -n +7; } || true)"
while IFS= read -r v; do [ -n "$v" ] && rm -f "$v"; done <<< "$VIEJAS"

# Copia fuera del Mac: a la carpeta privada de Google Drive (Drive para
# escritorio, modo «transmitir»: se sube sola). Misma rotación que en local.
NUBE="${COPIA_NUBE:-$HOME/Library/CloudStorage/GoogleDrive-andres.clavero@atletismoapolana.com/Mi unidad/Apolana · Copia privada (no compartir)}"
EN_DRIVE=false
if [ -d "$NUBE" ]; then
  if cp "$OUT" "$NUBE/"; then
    EN_DRIVE=true
    echo "☁️  Copiada a Drive: $(basename "$OUT")"
    # Por nombre, sin listar la carpeta: lanzado por launchd, macOS deja escribir
    # en Drive pero no hacer «ls», y con set -e el script se cortaba aquí sin
    # apuntar la copia en la base (13-dic).
    while IFS= read -r v; do
      [ -n "$v" ] && { rm -f "$NUBE/$(basename "$v")" 2>/dev/null || true; }
    done <<< "$VIEJAS"
  else
    echo "⚠️  No se pudo copiar a Drive (¿permiso de macOS?). La copia local sí está." >&2
  fi
else
  echo "⚠️  No encuentro la carpeta de Drive ($NUBE). La copia local sí está." >&2
fi

echo "✅ $OUT ($(ls -lh "$OUT" | awk '{print $5}'))"

# Que el servidor sepa que hay copia (mig 567): si deja de haberlas, la
# revisión diaria (salud-diaria) avisa por correo. Si falla, no pasa nada.
PGPASSWORD="$PW" /opt/homebrew/opt/libpq/bin/psql "${CON[@]}" -q -c \
  "insert into public.copias_registro (tipo, fichero, bytes, en_drive) values ('$TIPO', '$(basename "$OUT")', $(stat -f%z "$OUT"), $EN_DRIVE)" \
  >/dev/null 2>&1 || echo "⚠️  No se pudo apuntar la copia en la base (no afecta a la copia)." >&2
