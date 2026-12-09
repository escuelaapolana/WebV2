-- 563 · Diario de cambios (pedido por Andrés, 9-dic-2026)
-- Un sitio en el panel donde se ve TODO lo que se va haciendo y cambiando:
-- lo que sube a la web (cada commit, lo trae solo herramientas/diario.py)
-- y lo que no deja rastro en git (datos cambiados por psql, correos,
-- decisiones, cobros…), que apunta quien lo hace: el Claude de Andrés, el
-- de Adriana o una persona desde el propio panel.
-- Solo administración lo ve y lo escribe (RLS). Sin datos sensibles: nada
-- de claves, IBAN ni DNI en estas notas.
-- Vuelta atrás: drop table diario_cambios;

create table if not exists diario_cambios (
  id          bigint generated always as identity primary key,
  cuando      timestamptz not null default now(),
  quien       text not null,              -- «Claude · Andrés», «Claude · Adriana», «Andrés»…
  area        text,                       -- «Web», «Natación», «Base»… (lo de antes de « · » en los commits)
  titulo      text not null,
  detalle     text,
  tipo        text not null default 'cambio'
              check (tipo in ('cambio','arreglo','dato','decision','operativo','pendiente')),
  origen      text not null default 'manual' check (origen in ('git','manual')),
  ref         text,                       -- hash del commit, nº de migración…
  created_at  timestamptz not null default now()
);
create unique index if not exists diario_cambios_commit_unico on diario_cambios (ref) where origen = 'git';
create index if not exists diario_cambios_cuando on diario_cambios (cuando desc);

alter table diario_cambios enable row level security;
drop policy if exists diario_admin_todo on diario_cambios;
create policy diario_admin_todo on diario_cambios for all to authenticated
  using ((select es_admin())) with check ((select es_admin()));
revoke all on diario_cambios from anon;
grant select, insert, update, delete on diario_cambios to authenticated;
