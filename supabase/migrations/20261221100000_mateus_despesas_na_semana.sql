-- Guia Mateus: despesas e complementos mudam só a semana em que foram atualizados (não são mais repartidos pelas semanas
-- que faltam); só as receitas (salário e semelhantes) continuam repartidas. Para separar uma coisa da outra, o histórico
-- guarda também a soma das receitas (seção "receita") de cada registro. Pode rodar de novo sem erro.

alter table mateus_historico add column if not exists receitas bigint;
-- Registros que já existem: as receitas salvas hoje no mês (assim nada do que já foi gravado vira mudança de receita:
-- tudo o que mudou até agora passa a sair da semana em que foi gravado).
update mateus_historico h set receitas = coalesce((
  select sum(i.valor) from mateus_item i where i.mes = h.mes and i.secao = 'receita'), 0)
 where h.receitas is null;

-- Assinaturas novas (com p_receitas): as antigas saem para não ficarem duas versões no ar.
drop function if exists salvar_mateus_mes(competencia, bigint, jsonb, bigint, date);
drop function if exists registrar_disponivel_mateus(competencia, bigint, bigint, date);

create or replace function salvar_mateus_mes(p_mes competencia, p_flash bigint, p_itens jsonb, p_disponivel bigint, p_receitas bigint, p_hoje date)
returns void language plpgsql security invoker set search_path = public as $$
declare v_ultimo bigint; v_flash bigint; v_rec bigint; v_tem boolean;
begin
  if not eh_mateus() then raise exception 'Só o Mateus edita esta guia.'; end if;
  insert into mateus_mes (mes, flash, atualizado_em) values (p_mes, coalesce(p_flash, 0), now())
  on conflict (mes) do update set flash = excluded.flash, atualizado_em = now();
  delete from mateus_item where mes = p_mes;
  insert into mateus_item (mes, secao, ordem, descricao, valor)
  select p_mes, e.item ->> 'secao', (e.n - 1)::int, btrim(e.item ->> 'descricao'), (e.item ->> 'valor')::bigint
    from jsonb_array_elements(p_itens) with ordinality as e(item, n)
   where btrim(coalesce(e.item ->> 'descricao', '')) <> '';
  select true, disponivel, flash, receitas into v_tem, v_ultimo, v_flash, v_rec
    from mateus_historico where mes = p_mes order by data desc, criado_em desc limit 1;
  if v_tem is null then
    insert into mateus_historico (mes, data, disponivel, flash, receitas)
    values (p_mes, (p_mes::text || '-01')::date, p_disponivel, coalesce(p_flash, 0), coalesce(p_receitas, 0));
  elsif v_ultimo <> p_disponivel
     or coalesce(v_flash, coalesce(p_flash, 0)) <> coalesce(p_flash, 0)
     or coalesce(v_rec, coalesce(p_receitas, 0)) <> coalesce(p_receitas, 0) then
    insert into mateus_historico (mes, data, disponivel, flash, receitas)
    values (p_mes, p_hoje, p_disponivel, coalesce(p_flash, 0), coalesce(p_receitas, 0));
  end if;
end $$;

create or replace function registrar_disponivel_mateus(p_mes competencia, p_disponivel bigint, p_flash bigint, p_receitas bigint, p_hoje date) returns void
language plpgsql security invoker set search_path = public as $$
declare v_ultimo bigint; v_flash bigint; v_rec bigint; v_tem boolean;
begin
  if not eh_mateus() then return; end if;
  select true, disponivel, flash, receitas into v_tem, v_ultimo, v_flash, v_rec
    from mateus_historico where mes = p_mes order by data desc, criado_em desc limit 1;
  if v_tem is null then return; end if;
  if v_ultimo = p_disponivel
     and coalesce(v_flash, coalesce(p_flash, 0)) = coalesce(p_flash, 0)
     and coalesce(v_rec, coalesce(p_receitas, 0)) = coalesce(p_receitas, 0) then return; end if;
  insert into mateus_historico (mes, data, disponivel, flash, receitas) values (p_mes, p_hoje, p_disponivel, coalesce(p_flash, 0), coalesce(p_receitas, 0));
end $$;

revoke execute on function salvar_mateus_mes from public, anon;
grant execute on function salvar_mateus_mes to authenticated;
revoke execute on function registrar_disponivel_mateus from public, anon;
grant execute on function registrar_disponivel_mateus to authenticated;

notify pgrst, 'reload schema';
