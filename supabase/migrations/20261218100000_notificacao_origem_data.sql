-- Compras vindas das notificações: origem própria ("notificacao", para a tag verde) e data da compra.
-- 1) gastos_casal_item e gasto_cartao aceitam origem 'notificacao'.
-- 2) lancar_gasto_casal ganha p_origem (padrão 'chat') e p_data (data da compra; nulo = hoje; nunca no futuro).
--    A data dos itens do casal só aparece na tela (as semanas usam despesas_historico).
-- 3) lancar_gasto_cartao ganha p_data. gasto_cartao.data continua sendo o dia em que foi salvo (é ela que decide a semana
--    do desconto, então semana passada não muda); a nova coluna data_compra é só a data mostrada na lista.
-- Pode rodar de novo sem erro. Rode antes do push.

do $$
declare c record;
begin
  -- apaga os checks de origem antigos, qualquer que seja o nome
  for c in select conrelid::regclass as t, conname from pg_constraint
    where contype = 'c' and conrelid in ('gastos_casal_item'::regclass, 'gasto_cartao'::regclass)
      and pg_get_constraintdef(oid) ilike '%origem%'
  loop
    execute format('alter table %s drop constraint %I', c.t, c.conname);
  end loop;
end $$;
alter table gastos_casal_item add constraint gastos_casal_item_origem_check
  check (origem in ('planilha', 'app', 'chat', 'print', 'notificacao'));
alter table gasto_cartao add constraint gasto_cartao_origem_check
  check (origem in ('formulario', 'chat', 'legado', 'notificacao'));
alter table gasto_cartao add column if not exists data_compra date;

drop function if exists lancar_gasto_casal(competencia, text, text, bigint, int);
create function lancar_gasto_casal(p_mes competencia, p_secao text, p_descricao text, p_total bigint, p_parcelas int,
  p_origem text default 'chat', p_data date default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_lanc uuid := gen_random_uuid();
  v_desc text := left(btrim(coalesce(p_descricao, '')), 70);
  v_data date := least(coalesce(p_data, hoje_sp()), hoje_sp());
  v_base bigint;
  v_mes competencia;
  i int;
begin
  if not eh_membro() then raise exception 'Sem permissão.'; end if;
  if p_mes !~ '^20\d{2}-(0[1-9]|1[0-2])$' then raise exception 'Mês inválido.'; end if;
  if v_desc = '' then raise exception 'Informe a descrição.'; end if;
  if p_secao not in ('compras', 'cartao_mateus', 'cartao_nathalia') then raise exception 'Seção inválida.'; end if;
  if p_origem not in ('chat', 'notificacao') then raise exception 'Origem inválida.'; end if;
  if p_total is null or p_total < 1 or p_total > 100000000 then raise exception 'Informe um valor válido.'; end if;
  if p_parcelas is null or p_parcelas < 1 or p_parcelas > 48 or p_total < p_parcelas then
    raise exception 'Número de parcelas inválido.';
  end if;
  v_base := p_total / p_parcelas;
  for i in 0 .. p_parcelas - 1 loop
    v_mes := to_char(to_date(p_mes || '-01', 'YYYY-MM-DD') + make_interval(months => i), 'YYYY-MM');
    if interno.garantir_gastos_mes(v_mes) <> 'secoes' then
      raise exception 'O mês % está no formato antigo da planilha.', v_mes;
    end if;
    insert into gastos_casal_item (mes, secao, ordem, descricao, valor, lancamento, data, origem)
    select v_mes, p_secao, coalesce(max(ordem), 0) + 1,
      v_desc || case when p_parcelas > 1 then format(' (%s/%s)', i + 1, p_parcelas) else '' end,
      case when i = 0 then p_total - v_base * (p_parcelas - 1) else v_base end,
      v_lanc, v_data, p_origem
    from gastos_casal_item where mes = v_mes and secao = p_secao;
    perform interno.recalcular_casa(v_mes);
  end loop;
  return v_lanc;
end $$;
revoke execute on function lancar_gasto_casal from public, anon;
grant execute on function lancar_gasto_casal to authenticated;

drop function if exists lancar_gasto_cartao(competencia, text, bigint, int, text, text);
create function lancar_gasto_cartao(p_mes competencia, p_descricao text, p_total bigint,
  p_parcelas int, p_desconto text, p_origem text default 'formulario', p_data date default null)
returns table (id uuid, parcela bigint, fatura_atual bigint)
language plpgsql security invoker set search_path = public as $$
declare
  v_parcela bigint;
  v_id uuid;
  v_desc text := left(btrim(coalesce(p_descricao, '')), 80);
begin
  if v_desc = '' then raise exception 'Informe a descrição.'; end if;
  if p_total is null or p_total < 1 or p_total > 100000000 then raise exception 'Informe um valor válido.'; end if;
  if p_parcelas is null or p_parcelas < 1 or p_parcelas > 48 or p_total < p_parcelas then
    raise exception 'Número de parcelas inválido.';
  end if;
  if p_desconto not in ('semana', 'dividir') then raise exception 'Escolha como descontar.'; end if;
  if p_origem not in ('formulario', 'chat', 'notificacao') then raise exception 'Origem inválida.'; end if;
  v_parcela := p_total - (p_total / p_parcelas) * (p_parcelas - 1);
  insert into gasto_cartao (mes, data, data_compra, descricao, total, parcelas, parcela, desconto, origem)
  values (p_mes, hoje_sp(), least(coalesce(p_data, hoje_sp()), hoje_sp()), v_desc, p_total, p_parcelas, v_parcela, p_desconto, p_origem)
  returning gasto_cartao.id into v_id;
  return query select v_id, v_parcela,
    interno.mudar_fatura_atual(p_mes, v_parcela, v_parcela, case when p_origem in ('chat', 'notificacao') then 'chat' else 'gasto' end, v_id);
end $$;
revoke execute on function lancar_gasto_cartao from public, anon;
grant execute on function lancar_gasto_cartao to authenticated;
