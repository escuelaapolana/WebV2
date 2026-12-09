-- 565 · Registro automático de cambios (plan maestro B3.2)
--
-- Cada vez que alguien crea, cambia o borra una ficha, un papel, un grupo,
-- una cuota o un pago, queda apuntado: quién, cuándo, en qué tabla y qué
-- campos cambiaron (cómo estaban y cómo quedan). Lo ve administración en el
-- Diario de cambios (admin/diario/, filtro «Cambios en datos»).
--
--  · Solo se guardan los campos que cambian, no la fila entera.
--  · Lo delicado (DNI, cuenta, teléfonos, correos, tokens, salud) no se copia:
--    se apunta que cambió, con «(oculto)».
--  · Si solo cambia updated_at (o nada), no se apunta.
--  · Quién: el nombre del perfil que ha entrado; si no hay sesión, lo que diga
--    apolana.autor (psql, generadores); si tampoco, «sistema» (webhooks,
--    tareas programadas).
--  · Nadie puede escribir ni borrar el registro desde la app: solo lo llena el
--    disparador. Administración solo lo lee.

create table if not exists public.registro_cambios (
  id          bigint generated always as identity primary key,
  cuando      timestamptz not null default now(),
  tabla       text not null,
  fila        text,                 -- id de la fila (o atleta:grupo en atleta_grupos)
  accion      text not null check (accion in ('crear','cambiar','borrar')),
  quien       text not null,
  perfil_id   uuid,
  nombre      text,                 -- a quién afecta, legible (nombre de la ficha, concepto…)
  antes       jsonb,
  despues     jsonb
);
create index if not exists registro_cambios_cuando on public.registro_cambios (cuando desc);
create index if not exists registro_cambios_tabla_fila on public.registro_cambios (tabla, fila);

alter table public.registro_cambios enable row level security;
revoke all on public.registro_cambios from anon, authenticated;
grant select on public.registro_cambios to authenticated;
drop policy if exists registro_cambios_admin_lee on public.registro_cambios;
create policy registro_cambios_admin_lee on public.registro_cambios
  for select to authenticated using ((select public.es_admin()));

create or replace function public.registro_cambios_apuntar()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old   jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new   jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_fila  jsonb := coalesce(v_new, v_old);
  v_antes jsonb := '{}';
  v_desp  jsonb := '{}';
  v_k     text;
  v_email text := nullif(auth.jwt() ->> 'email', '');
  v_perfil uuid;
  v_quien text;
  v_nombre text;
  -- lo que no se copia nunca al registro
  v_ocultos text[] := array['dni','tutor_dni','iban','email','email_tutor','telefono','telefono_tutor',
                            'token','token_pago','codigo_acceso','stripe_customer_id','stripe_subscription_id',
                            'contexto_atleta','observaciones','alergias','salud','medicacion','direccion'];
  v_ignorar text[] := array['updated_at'];
begin
  if tg_op = 'UPDATE' then
    for v_k in select jsonb_object_keys(v_new) loop
      continue when v_k = any(v_ignorar);
      if (v_old -> v_k) is distinct from (v_new -> v_k) then
        if v_k = any(v_ocultos) then
          v_antes := v_antes || jsonb_build_object(v_k, '(oculto)');
          v_desp  := v_desp  || jsonb_build_object(v_k, '(oculto)');
        else
          v_antes := v_antes || jsonb_build_object(v_k, v_old -> v_k);
          v_desp  := v_desp  || jsonb_build_object(v_k, v_new -> v_k);
        end if;
      end if;
    end loop;
    if v_desp = '{}' then return null; end if;
  elsif tg_op = 'INSERT' then
    v_desp := (select coalesce(jsonb_object_agg(k, case when k = any(v_ocultos) then '"(oculto)"'::jsonb else v end), '{}')
                 from jsonb_each(v_new) e(k, v) where v <> 'null'::jsonb and not k = any(v_ignorar));
  else
    v_antes := (select coalesce(jsonb_object_agg(k, case when k = any(v_ocultos) then '"(oculto)"'::jsonb else v end), '{}')
                  from jsonb_each(v_old) e(k, v) where v <> 'null'::jsonb and not k = any(v_ignorar));
  end if;

  if v_email is not null then
    select p.id, coalesce(nullif(trim(p.nombre || ' ' || coalesce(p.apellidos, '')), ''), p.email)
      into v_perfil, v_quien
      from public.perfiles p where lower(p.email) = lower(v_email) limit 1;
    v_quien := coalesce(v_quien, v_email);
  end if;
  v_quien := coalesce(v_quien, nullif(current_setting('apolana.autor', true), ''), 'sistema');

  -- a quién afecta, para leerlo sin abrir la fila
  begin
    v_nombre := case tg_table_name
      when 'atletas'  then trim(coalesce(v_fila->>'nombre','') || ' ' || coalesce(v_fila->>'apellidos',''))
      when 'perfiles' then trim(coalesce(v_fila->>'nombre','') || ' ' || coalesce(v_fila->>'apellidos',''))
      when 'grupos'   then v_fila->>'nombre'
      when 'atleta_grupos' then
        (select trim(a.nombre || ' ' || coalesce(a.apellidos,'')) from public.atletas a where a.id = (v_fila->>'atleta_id')::uuid)
        || ' · ' || coalesce((select g.nombre from public.grupos g where g.id = (v_fila->>'grupo_id')::uuid), '?')
      when 'cuotas_entreno' then trim(coalesce(v_fila->>'nombre','') || ' ' || coalesce(v_fila->>'apellidos','')) || ' · ' || coalesce(v_fila->>'concepto','')
      when 'pagos' then
        coalesce((select trim(a.nombre || ' ' || coalesce(a.apellidos,'')) from public.atletas a where a.id = (v_fila->>'atleta_id')::uuid), '')
        || ' · ' || coalesce(v_fila->>'concepto','')
    end;
  exception when others then v_nombre := null;
  end;

  insert into public.registro_cambios (tabla, fila, accion, quien, perfil_id, nombre, antes, despues)
  values (tg_table_name,
          coalesce(v_fila->>'id', (v_fila->>'atleta_id') || ':' || (v_fila->>'grupo_id')),
          case tg_op when 'INSERT' then 'crear' when 'UPDATE' then 'cambiar' else 'borrar' end,
          left(v_quien, 120), v_perfil, left(v_nombre, 200),
          nullif(v_antes, '{}'), nullif(v_desp, '{}'));
  return null;
exception when others then
  -- el registro nunca puede tumbar el cambio que se está haciendo
  raise warning 'registro_cambios: %', sqlerrm;
  return null;
end;
$$;
revoke all on function public.registro_cambios_apuntar() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['atletas','perfiles','atleta_grupos','grupos','cuotas_entreno','pagos'] loop
    execute format('drop trigger if exists zz_registro_cambios on public.%I', t);
    execute format('create trigger zz_registro_cambios after insert or update or delete on public.%I
                    for each row execute function public.registro_cambios_apuntar()', t);
  end loop;
end $$;
