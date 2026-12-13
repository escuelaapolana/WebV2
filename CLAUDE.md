# CLAUDE.md — Club Atletismo Apolana

Orientación estable del proyecto (se carga en cada sesión). Los hechos que
cambian con el tiempo van en la memoria (`memory/MEMORY.md` + `memory/*.md`),
no aquí.

## Qué es
Web pública + portal/app del **Club Atletismo Apolana** (Alicante). Sitio
**estático servido por GitHub Pages** (repo `escuelaapolana/WebV2`) con
**backend en Supabase**. Andrés (itakadyr@gmail.com) es admin/entrenador.

## Cómo se despliega
- **La web se publica con `git push` a `main`** (GitHub Pages). No hay build.
- **La web vive en `https://atletismoapolana.com/`** (GitHub Pages con dominio propio; el repo tiene `CNAME`). **YA MIGRADA e INDEXABLE** (sep 2026): la home va con `robots: index, follow` y los `canonical`/`og` apuntan a `atletismoapolana.com`. Para compartir enlaces usar SIEMPRE `https://atletismoapolana.com/...` (NO el viejo `escuelaapolana.github.io/WebV2/`). El SEO lo centraliza `herramientas/seo.py` (`--base https://atletismoapolana.com/ --canonical --indexable`).
- **Edge Functions de Supabase**: `supabase functions deploy <n> --project-ref icaxokjsvhlreuwpyxeb` (CLI ya autenticado; el aviso de Docker es inofensivo). **Sin `--no-verify-jwt`**: el `verify_jwt` de cada función lo fija `supabase/config.toml` (dos van en true: altas-export y correo-natacion-horarios); una función nueva se añade allí. NO se despliegan con git.

## Base de datos (Supabase)
- Project ref: `icaxokjsvhlreuwpyxeb`.
- **`bash .secrets/psql.sh` = psql a la base REAL de producción (superusuario).** Con eso se leen/escriben datos. **Las migraciones se aplican con `python3 herramientas/migracion.py aplicar migraciones/NNN_x.sql --autor "Claude · Andrés"`** (una transacción + fila en `migraciones_aplicadas`, mig 566); `migracion.py pendientes` dice cuáles no constan. Antes de numerar, mira también origin/main (puede haber otra sesión). Las de demostración están en `migraciones/demo/`. Cuidado: es producción. Insertar/actualizar sí; **borrar sesiones con feedback NO** (cascade).
- Clave pública del front (REST/functions sin sesión): `sb_publishable_ABwJ5L9azzN30mqKg6igxA_zq6pB3MH`. **Nunca** poner claves secretas (sk_*, service_role) en el repo — van solo en secretos de Supabase, las mete Andrés.
- RLS activada en las tablas sensibles; hay funciones de permiso (`es_admin()`, `es_staff()`, `mis_atletas()`, `veo_bateria()`…).
- **Desde la mig 386 (15-oct-2026) las funciones nuevas NO quedan abiertas a `anon`**: por defecto solo `authenticated` y `service_role`. Una RPC para visitantes sin sesión necesita su `grant execute on function … to anon` explícito. En políticas RLS, las funciones sin argumentos van SIEMPRE envueltas: `(select es_admin())`, `(select auth.uid())` (mig 387, ~15× más rápido).
- **`atletas` da SELECT por columnas (mig 570, 13-dic-2026):** nada de `select('*')`; `dni`, `aviso_salud`, `observaciones` y `contexto_entrenador` salen solo de `atletas_reservado(ids)` (en el front, `APOLANA_RESERVADO(sb, fichas)` de `db.js`), que decide según el papel. Una columna nueva necesita `grant select (col) on public.atletas to authenticated` en su misma migración.

## Estructura
- `admin/` — panel de gestión (usa `APOLANA_ADMIN.listo(sb)`).
- `portal/` — vistas del portal por papel (atleta, entrenador, tests…) (usa `APOLANA_PORTAL.listo(sb, perfil)`; `APOLANA_UI`/`APX` existen aquí, NO en admin).
- Carpetas de la web pública (club, escuela, cubo, tienda, legal, contacto…).
- `assets/js/` — JS compartido (`papeles.js`, `descansos.js`, `db.js`…).
- `migraciones/` — SQL numerado. `herramientas/` — scripts Python (seo.py, export…).
- Carpetas `portal/_maqueta*` y `*_maqueta*` son **maquetas locales, NO commitear**.

## Cómo trabajar aquí
- **App en uso real** — tocar con cuidado; cambios aditivos y aislados mejor que reescrituras.
- **Node y ffmpeg instalados (15-oct-2026, Homebrew)** — para skills de vídeo/documentos; la web sigue SIN build (no meter npm en el repo). Comprobar sintaxis JS: `node --check fichero.js` (o `osascript -l JavaScript` + `new Function(script)`). Python3 sí está. Deno no.
- Truco de caché para ver cambios en el navegador: `?n=` en la URL.
- Los **documentos legales** (`legal/*`) son **borradores pendientes de asesoría** — no darlos por validados.
- Commits: mensajes en español, estilo «Área · qué se hizo». Push solo cuando Andrés lo pida (o cuando algo tiene que estar live para que funcione, avisándole).
- **Diario de cambios del panel (`admin/diario/`, tabla `diario_cambios`, mig 563):** lo ve Andrés y lo consultan los Claude cuando no se acuerdan de algo. Los commits entran solos (`herramientas/diario.py`, desde origin/main). Lo que NO pasa por git (datos cambiados por psql, correos enviados, cobros, decisiones) apúntalo al terminar cada cosa: `python3 herramientas/diario.py --nota "Área" "Qué se hizo" "detalle" --tipo dato|operativo|decision|pendiente --quien "Claude · Andrés"` (o `"Claude · Adriana"`; si no hay psql, desde el panel con «Apuntar algo»). Sin claves, IBAN ni DNI.
- **Diario de trabajo:** al cerrar cada tanda, anota en `DIARIO.md` (raíz, privado vía `.gitignore`) qué se hizo / qué quedó pendiente (y de quién) / decisiones. Es la bitácora cronológica, también de lo **operativo** que el `git log` no ve (correos, psql, cobros, decisiones). Al empezar sesión, ojea las últimas entradas. Lo último, arriba.

## Idioma
Todo (UI, commits, respuestas) en **español**.
