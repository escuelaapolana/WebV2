-- 568 · Código de 6 cifras para verificar el correo (plan maestro B1.1, D5)
--
-- Antes, los formularios públicos creaban la cuenta con el correo que
-- escribiera cualquiera: se podía ocupar la cuenta de otro o crear una a la
-- que nadie puede entrar (correo mal escrito). Ahora:
--   1. la Edge `correo-codigo` (accion «enviar») pide un código aquí y lo manda
--      por correo; aquí solo se guarda su huella (sha256), nunca el código;
--   2. la persona lo escribe y la Edge (accion «comprobar») lo valida aquí:
--      queda «verificado» 30 minutos;
--   3. la función que crea la cuenta (socio-cuenta, y luego las demás) llama a
--      correo_codigo_usar(): si no hay verificación reciente, no crea nada.
-- Frenos: 15 min de vida, 5 intentos por código, 5 códigos por correo y hora.
-- Todo solo para service_role (las Edge); nadie más puede llamarlo.

create table if not exists public.correo_codigos (
  id            bigint generated always as identity primary key,
  email         text not null,
  codigo_hash   text not null,
  creado_en     timestamptz not null default now(),
  caduca_en     timestamptz not null default now() + interval '15 minutes',
  intentos      int not null default 0,
  verificado_en timestamptz,
  usado_en      timestamptz
);
create index if not exists correo_codigos_email on public.correo_codigos (lower(email), creado_en desc);
alter table public.correo_codigos enable row level security;
revoke all on public.correo_codigos from anon, authenticated;

create or replace function public.correo_codigo_nuevo(p_email text)
returns text language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_email text := lower(trim(p_email)); v_cod text; v_n int;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return null; end if;
  select count(*) into v_n from public.correo_codigos where lower(email) = v_email and creado_en > now() - interval '1 hour';
  if v_n >= 5 then return null; end if;
  delete from public.correo_codigos where creado_en < now() - interval '2 days';
  v_cod := lpad((floor(random() * 1000000))::int::text, 6, '0');
  -- un código nuevo deja sin valor los anteriores de ese correo
  update public.correo_codigos set caduca_en = now() where lower(email) = v_email and verificado_en is null and caduca_en > now();
  insert into public.correo_codigos (email, codigo_hash) values (v_email, encode(digest(v_email || ':' || v_cod, 'sha256'), 'hex'));
  return v_cod;
end $$;

create or replace function public.correo_codigo_comprobar(p_email text, p_codigo text)
returns boolean language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_email text := lower(trim(p_email)); r record;
begin
  select * into r from public.correo_codigos
   where lower(email) = v_email and verificado_en is null and caduca_en > now()
   order by creado_en desc limit 1 for update;
  if r.id is null then return false; end if;
  if r.intentos >= 5 then return false; end if;
  if r.codigo_hash = encode(digest(v_email || ':' || regexp_replace(coalesce(p_codigo, ''), '\D', '', 'g'), 'sha256'), 'hex') then
    update public.correo_codigos set verificado_en = now() where id = r.id;
    return true;
  end if;
  update public.correo_codigos set intentos = intentos + 1 where id = r.id;
  return false;
end $$;

create or replace function public.correo_codigo_usar(p_email text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id bigint;
begin
  select id into v_id from public.correo_codigos
   where lower(email) = lower(trim(p_email)) and verificado_en > now() - interval '30 minutes' and usado_en is null
   order by verificado_en desc limit 1 for update;
  if v_id is null then return false; end if;
  update public.correo_codigos set usado_en = now() where id = v_id;
  return true;
end $$;

revoke all on function public.correo_codigo_nuevo(text), public.correo_codigo_comprobar(text, text), public.correo_codigo_usar(text) from public, anon, authenticated;
grant execute on function public.correo_codigo_nuevo(text), public.correo_codigo_comprobar(text, text), public.correo_codigo_usar(text) to service_role;
