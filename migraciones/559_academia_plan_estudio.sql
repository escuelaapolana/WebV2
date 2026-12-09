-- 559 · Academia · Plan de estudio del entrenador (petición de Andrés, 6-dic-2026)
-- Un temario por bloques (planificación, fuerza, velocidad, 400, vallas, medio
-- fondo, saltos, lanzamientos, lesiones) con el resumen de cada tema, sus
-- preguntas para comprobar que se sabe y sus fuentes. Cada entrenador marca su
-- avance (pendiente · estudiando · hecho) y apunta lo que se queda y sus dudas.
-- Así Claude sabe lo que ya domina y por dónde ampliar.
-- Los temas los lee el staff; el avance es de cada uno (lo lee y lo escribe él).
-- Sin acceso para anon.

create table if not exists public.academia_estudio_temas (
  id          uuid primary key default gen_random_uuid(),
  codigo      text not null unique,
  bloque      text not null,
  bloque_orden int  not null default 0,
  orden       int  not null default 0,
  titulo      text not null,
  resumen     text,
  contenido   text not null default '',
  preguntas   jsonb not null default '[]'::jsonb check (jsonb_typeof(preguntas) = 'array'),
  fuentes     jsonb not null default '[]'::jsonb check (jsonb_typeof(fuentes) = 'array'),
  atletas     text,
  creado_en   timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table if not exists public.academia_estudio_progreso (
  perfil_id   uuid not null,
  tema_id     uuid not null references public.academia_estudio_temas(id) on delete cascade,
  estado      text not null default 'pendiente' check (estado in ('pendiente','estudiando','hecho')),
  notas       text,
  dudas       text,
  actualizado_en timestamptz not null default now(),
  primary key (perfil_id, tema_id)
);

alter table public.academia_estudio_temas enable row level security;
alter table public.academia_estudio_progreso enable row level security;

drop policy if exists "estudio temas: staff lee" on public.academia_estudio_temas;
create policy "estudio temas: staff lee" on public.academia_estudio_temas
  for select to authenticated using ((select public.es_staff()));

drop policy if exists "estudio progreso: el suyo" on public.academia_estudio_progreso;
create policy "estudio progreso: el suyo" on public.academia_estudio_progreso
  for all to authenticated
  using (perfil_id = (select public.mi_perfil_id()) and (select public.es_staff()))
  with check (perfil_id = (select public.mi_perfil_id()) and (select public.es_staff()));

revoke all on public.academia_estudio_temas from anon, authenticated;
revoke all on public.academia_estudio_progreso from anon, authenticated;
grant select on public.academia_estudio_temas to authenticated;
grant select, insert, update, delete on public.academia_estudio_progreso to authenticated;

create index if not exists academia_estudio_temas_orden on public.academia_estudio_temas (bloque_orden, orden);
