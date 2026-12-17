-- 580 · El correo del día 21 («falta activar la cuota») dice cómo se paga según la cuota.
--
-- 17-dic-2026 (Andrés): las cuotas que vienen de SportMember se activan SOLO con IBAN
-- (domiciliación). La tarjeta queda como excepción interna, si alguien la pide, y no se
-- ofrece. El correo del día 21 decía siempre «se paga con tarjeta o con IBAN»; ahora la
-- Edge natacion-cobro-aviso mira el método de cada cuota (sepa / tarjeta / ambos), y para
-- eso esta función lo devuelve. Mismo cuerpo que la 543 + 'metodo'.

create or replace function public.natacion_aviso21_pendientes()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', ce.id,
           'nombre', ce.nombre, 'apellidos', ce.apellidos, 'email', ce.email,
           'importe_cent', ce.importe_cent, 'periodicidad', ce.periodicidad,
           'cargo_inicial_cent', ce.cargo_inicial_cent, 'cargo_inicial_concepto', ce.cargo_inicial_concepto,
           'token', ce.token, 'aviso21_mes', ce.aviso21_mes,
           'metodo', ce.metodo)
         order by ce.created_at), '[]'::jsonb)
    from public.cuotas_entreno ce
   where ce.origen = 'natacion' and ce.suscripcion_estado = 'pendiente'
     and coalesce(ce.cobro_abierto, true) and ce.token is not null
     and nullif(btrim(coalesce(ce.email, '')), '') is not null
     and coalesce(ce.metodo, '') <> 'mes_a_mes'
     and exists (select 1 from public.natacion_inscripciones i where i.activa and i.atleta_id = ce.atleta_id)
     -- 543: quien tiene el cobro en pausa no recibe «actívala»
     and not exists (select 1 from public.natacion_situaciones s where s.estado = 'abierta' and s.sin_cobro and s.cuota_id = ce.id);
$function$;
