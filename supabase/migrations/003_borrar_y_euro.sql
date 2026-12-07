-- Finanzas Carlos & Sofía · 003: borrar de verdad y precio en euros
-- Cómo usarlo: Supabase → SQL Editor → pegar este archivo completo → Run.
-- Se puede correr más de una vez sin error y no borra datos al correrlo.
-- Hay que correrlo ANTES de abrir la versión nueva de la app.
--
-- Qué hace:
--  1) Los movimientos aceptan el precio en "€ a BCV" (moneda EUR_BCV).
--  2) La corrección manual de tasas guarda también la tasa BCV del euro.
--  3) Funciones para borrar una categoría, un fondo o una deuda pasando lo que tenían a otro.
--     Las usa cualquiera de los dos; mueven también lo que anotó el otro, pero nunca cambian
--     montos ni personas. Hacen lo mismo que src/core/borrar.ts.
--  Las columnas "archivada" se quedan; la app ya no las cambia.

-- 1) Precio en euros. Se quitan las reglas que mencionan "moneda" y se ponen las nuevas.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.movimientos'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%moneda%'
  loop
    execute format('alter table public.movimientos drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.movimientos add constraint movimientos_moneda_v3
  check (moneda in ('USD', 'VES', 'USD_BCV', 'EUR_BCV'));
alter table public.movimientos add constraint movimientos_tasa_compra_v3
  check (moneda = 'USD' or tasa_compra is not null);
alter table public.movimientos add constraint movimientos_tasa_bcv_v3
  check (moneda not in ('USD_BCV', 'EUR_BCV') or tasa_bcv is not null);

-- 2) Tasa del euro en las correcciones a mano (vacía = se usa la automática).
alter table public.tasas_manual add column if not exists euro numeric(14, 4) check (euro > 0);

-- 3) Borrar.

-- Pasa el monto de una clave a otra dentro de un objeto {id: centavos}, sumando; sin destino la quita.
create or replace function public._pasar_clave(obj jsonb, p_id text, p_destino text) returns jsonb
language sql immutable as $$
  select case
    when obj is null or jsonb_typeof(obj) <> 'object' or not (obj ? p_id) then obj
    when p_destino is null or coalesce((obj ->> p_id)::numeric, 0) = 0 then obj - p_id
    else (obj - p_id) || jsonb_build_object(
      p_destino, coalesce((obj ->> p_destino)::numeric, 0) + (obj ->> p_id)::numeric)
  end
$$;

-- ¿Es la categoría de la renta en algún plan? (La elegida en el plan, o la de la casa llamada "Renta".)
create or replace function public._es_renta(p_id text) returns boolean
language sql stable set search_path = public as $$
  select exists (
      select 1 from planes p
      where p.data ->> 'rentaId' = p_id and exists (select 1 from categorias c where c.id = p_id)
    )
    or exists (
      select 1 from categorias c
      where c.id = p_id and c.grupo = 'casa' and not c.archivada and lower(trim(c.nombre)) = 'renta'
        and (
          not exists (select 1 from planes)
          or exists (
            select 1 from planes p
            where not exists (select 1 from categorias c2 where c2.id = p.data ->> 'rentaId')
          )
        )
    )
$$;

-- Grupo para saber a dónde pueden ir los gastos: la casa (casa + imprevisto), los dos, o una persona.
create or replace function public._cubo(c public.categorias) returns text
language sql immutable as $$
  select case when c.grupo = 'personal' then 'p:' || c.persona when c.grupo = 'dos' then 'dos' else 'casa' end
$$;

-- Pasa los pendientes de un fondo o deuda a otro. Si los dos tienen una línea del mismo mes y persona,
-- quedan en una: se suman los montos marcados y la tasa se promedia por monto.
create or replace function public._fusionar_aportes(p_id text, p_destino text) returns void
language plpgsql set search_path = public as $$
declare
  a record;
  b record;
  v_monto bigint;
  v_tasa numeric;
begin
  for a in select * from aportes_mes where clave = p_id loop
    select * into b from aportes_mes where clave = p_destino and mes = a.mes and persona = a.persona;
    if not found then
      update aportes_mes set clave = p_destino, updated_at = now()
        where clave = p_id and mes = a.mes and persona = a.persona;
      continue;
    end if;
    if a.hecho or b.hecho then
      v_monto := (case when a.hecho then a.monto_cents else 0 end)
               + (case when b.hecho then b.monto_cents else 0 end);
      if v_monto > 0 and (not a.hecho or a.tasa_compra is not null)
                     and (not b.hecho or b.tasa_compra is not null) then
        v_tasa := round(((case when a.hecho then a.monto_cents * a.tasa_compra else 0 end)
                       + (case when b.hecho then b.monto_cents * b.tasa_compra else 0 end)) / v_monto, 4);
      else
        v_tasa := coalesce(b.tasa_compra, a.tasa_compra);
      end if;
      update aportes_mes set monto_cents = v_monto, hecho = true, tasa_compra = v_tasa, updated_at = now()
        where clave = p_destino and mes = a.mes and persona = a.persona;
    end if;
    delete from aportes_mes where clave = p_id and mes = a.mes and persona = a.persona;
  end loop;
end $$;

-- Pasa el aporte planificado de un fondo o deuda a otro en todas las versiones del plan.
create or replace function public._pasar_aportes_plan(p_id text, p_destino text) returns void
language sql set search_path = public as $$
  update planes set
    data = data || jsonb_build_object('aportes', jsonb_build_object(
      'carlos', public._pasar_clave(coalesce(data -> 'aportes' -> 'carlos', '{}'::jsonb), p_id, p_destino),
      'sofia', public._pasar_clave(coalesce(data -> 'aportes' -> 'sofia', '{}'::jsonb), p_id, p_destino))),
    updated_at = now()
  where (data -> 'aportes' -> 'carlos') ? p_id or (data -> 'aportes' -> 'sofia') ? p_id
$$;

create or replace function public.borrar_categoria(p_id text, p_destino text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_cat categorias;
  v_dest categorias;
begin
  if not public.es_pareja() then raise exception 'Sin acceso' using errcode = '42501'; end if;
  select * into v_cat from categorias where id = p_id;
  if not found then return; end if;
  if public._es_renta(p_id) then raise exception 'La categoría de la renta no se puede borrar'; end if;
  if p_destino is not null then
    select * into v_dest from categorias where id = p_destino;
    if not found or p_destino = p_id or v_dest.archivada or public._es_renta(p_destino)
       or public._cubo(v_dest) <> public._cubo(v_cat) then
      raise exception 'Destino inválido';
    end if;
  end if;

  -- Cada gasto conserva para quién era, así el saldo entre los dos no cambia.
  update movimientos m set
    para = coalesce(m.para, case
      when v_cat.grupo = 'personal' then coalesce(v_cat.persona, m.persona)
      when v_cat.grupo = 'dos' then 'dos'
      else 'casa' end),
    categoria_id = p_destino,
    updated_at = now()
  where m.categoria_id = p_id and m.tipo = 'gasto';
  update movimientos set categoria_id = null, updated_at = now() where categoria_id = p_id;

  -- Su presupuesto pasa al destino en todas las versiones del plan.
  update planes p set
    data = p.data
      || jsonb_build_object('presupuesto', public._pasar_clave(coalesce(p.data -> 'presupuesto', '{}'::jsonb), p_id, p_destino))
      || jsonb_build_object('pagosCompartidos', coalesce(p.data -> 'pagosCompartidos', '{}'::jsonb) - p_id),
    updated_at = now()
  where (p.data -> 'presupuesto') ? p_id or (p.data -> 'pagosCompartidos') ? p_id;

  delete from categorias where id = p_id;
end $$;

create or replace function public.borrar_meta(p_id text, p_destino text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_meta metas;
begin
  if not public.es_pareja() then raise exception 'Sin acceso' using errcode = '42501'; end if;
  select * into v_meta from metas where id = p_id;
  if not found then return; end if;
  if p_destino is not null then
    if not exists (
      select 1 from metas
      where id = p_destino and id <> p_id and not archivada
        and (persona is null or persona is not distinct from v_meta.persona)
    ) then
      raise exception 'Destino inválido';
    end if;
    -- Un aporte solo descuenta lo que cubrió del plan mientras su línea esté marcada.
    update movimientos m set plan_cubierto_cents = 0, updated_at = now()
    where m.tipo = 'aporte' and m.meta_id in (p_id, p_destino) and m.plan_cubierto_cents > 0
      and not exists (
        select 1 from aportes_mes a
        where a.clave = m.meta_id and a.mes = to_char(m.fecha, 'YYYY-MM') and a.persona = m.persona and a.hecho
      );
    update movimientos set meta_id = p_destino, updated_at = now() where meta_id = p_id;
    perform public._fusionar_aportes(p_id, p_destino);
    update metas set saldo_inicial_cents = saldo_inicial_cents + v_meta.saldo_inicial_cents, updated_at = now()
      where id = p_destino;
  else
    delete from movimientos where meta_id = p_id;
    delete from aportes_mes where clave = p_id;
  end if;
  perform public._pasar_aportes_plan(p_id, p_destino);
  delete from metas where id = p_id;
end $$;

create or replace function public.borrar_deuda(p_id text, p_destino text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_deuda deudas;
begin
  if not public.es_pareja() then raise exception 'Sin acceso' using errcode = '42501'; end if;
  select * into v_deuda from deudas where id = p_id;
  if not found then return; end if;
  if p_destino is not null then
    if not exists (
      select 1 from deudas where id = p_destino and id <> p_id and not archivada and persona = v_deuda.persona
    ) then
      raise exception 'Destino inválido';
    end if;
    update movimientos set deuda_id = p_destino, updated_at = now() where deuda_id = p_id;
    perform public._fusionar_aportes(p_id, p_destino);
  else
    delete from movimientos where deuda_id = p_id;
    delete from aportes_mes where clave = p_id;
  end if;
  perform public._pasar_aportes_plan(p_id, p_destino);
  delete from deudas where id = p_id;
end $$;

-- Solo la pareja con sesión puede llamar a las funciones de borrar; las de ayuda no se llaman desde la app.
revoke all on function public.borrar_categoria(text, text) from public, anon;
revoke all on function public.borrar_meta(text, text) from public, anon;
revoke all on function public.borrar_deuda(text, text) from public, anon;
grant execute on function public.borrar_categoria(text, text) to authenticated;
grant execute on function public.borrar_meta(text, text) to authenticated;
grant execute on function public.borrar_deuda(text, text) to authenticated;
revoke all on function public._fusionar_aportes(text, text) from public, anon, authenticated;
revoke all on function public._pasar_aportes_plan(text, text) from public, anon, authenticated;
