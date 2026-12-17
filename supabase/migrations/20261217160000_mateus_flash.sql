-- Guia Mateus: mudança no saldo do Flash sai só da semana em que aconteceu (não é mais repartida pelas semanas que faltam).
-- Para isso o histórico guarda também o flash de cada registro. Pode rodar de novo sem erro.

alter table mateus_historico add column if not exists flash bigint;
-- Registros que já existem: o flash salvo do mês (só há registros do primeiro dia).
update mateus_historico h set flash = m.flash from mateus_mes m where m.mes = h.mes and h.flash is null;

create or replace function salvar_mateus_mes(p_mes competencia, p_flash bigint, p_itens jsonb, p_disponivel bigint, p_hoje date)
returns void language plpgsql security invoker set search_path = public as $$
declare v_ultimo bigint; v_flash bigint; v_tem boolean;
begin
  if not eh_mateus() then raise exception 'Só o Mateus edita esta guia.'; end if;
  insert into mateus_mes (mes, flash, atualizado_em) values (p_mes, coalesce(p_flash, 0), now())
  on conflict (mes) do update set flash = excluded.flash, atualizado_em = now();
  delete from mateus_item where mes = p_mes;
  insert into mateus_item (mes, secao, ordem, descricao, valor)
  select p_mes, e.item ->> 'secao', (e.n - 1)::int, btrim(e.item ->> 'descricao'), (e.item ->> 'valor')::bigint
    from jsonb_array_elements(p_itens) with ordinality as e(item, n)
   where btrim(coalesce(e.item ->> 'descricao', '')) <> '';
  select true, disponivel, flash into v_tem, v_ultimo, v_flash
    from mateus_historico where mes = p_mes order by data desc, criado_em desc limit 1;
  if v_tem is null then
    insert into mateus_historico (mes, data, disponivel, flash) values (p_mes, (p_mes::text || '-01')::date, p_disponivel, coalesce(p_flash, 0));
  elsif v_ultimo <> p_disponivel or coalesce(v_flash, coalesce(p_flash, 0)) <> coalesce(p_flash, 0) then
    insert into mateus_historico (mes, data, disponivel, flash) values (p_mes, p_hoje, p_disponivel, coalesce(p_flash, 0));
  end if;
end $$;

-- Sem uso desde que a guia deixou de puxar o que a Nathalia paga.
drop function if exists registrar_disponivel_mateus(competencia, bigint, date);

revoke execute on function salvar_mateus_mes from public, anon;
grant execute on function salvar_mateus_mes to authenticated;

notify pgrst, 'reload schema';
