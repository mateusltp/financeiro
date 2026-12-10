-- Operações da tela da Nathalia, cada uma numa transação (fatura atual + histórico juntos).
-- Regras de legacy/Codigo.gs (changeInvoice_, addExpense, deleteExpense, setInvoiceCurrent).
-- Rodam como o usuário logado (security invoker): o RLS continua valendo.

-- Hoje no fuso de São Paulo.
create function hoje_sp() returns date
language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- Fim (domingo) da última semana que começa numa segunda-feira do mês.
create function fim_ultima_semana(p_mes competencia) returns date
language sql immutable as $$
  select ult - (extract(isodow from ult)::int - 1) + 6
  from (select (to_date(p_mes || '-01', 'YYYY-MM-DD') + interval '1 month' - interval '1 day')::date as ult) d
$$;

-- Esquema fora da API: funções de uso interno.
create schema interno;
grant usage on schema interno to authenticated;

-- Soma delta à fatura atual do mês e grava o histórico. Uso interno.
create function interno.mudar_fatura_atual(p_mes competencia, p_delta bigint, p_gasto bigint, p_origem text, p_gasto_id uuid)
returns bigint
language plpgsql security invoker set search_path = public as $$
declare
  r resumo_mes;
  hoje date := hoje_sp();
begin
  if p_mes > to_char(hoje, 'YYYY-MM') or hoje > fim_ultima_semana(p_mes) then
    raise exception 'Só é possível alterar a fatura do mês atual. Confira o mês selecionado.';
  end if;
  select * into r from resumo_mes where mes = p_mes for update;
  if not found or r.salario is null or r.guardado is null or r.fatura_atual is null or r.despesas_casa is null then
    raise exception 'Preencha os quatro valores de % no Resumo da planilha e atualize os dados.', p_mes;
  end if;
  if p_delta = 0 then
    return r.fatura_atual;
  end if;
  update resumo_mes set fatura_atual = r.fatura_atual + p_delta where mes = p_mes;
  insert into fatura_atual_historico (mes, data, valor_anterior, valor_novo, gasto, origem, gasto_id)
  values (p_mes, hoje, r.fatura_atual, r.fatura_atual + p_delta, p_gasto, p_origem, p_gasto_id);
  return r.fatura_atual + p_delta;
end $$;
revoke execute on function interno.mudar_fatura_atual from public, anon;
grant execute on function interno.mudar_fatura_atual to authenticated;

-- "Adicionar gasto no cartão" (e o chat). Na fatura atual entra só a primeira parcela,
-- que leva o resto da divisão.
create function lancar_gasto_cartao(p_mes competencia, p_descricao text, p_total bigint,
  p_parcelas int, p_desconto text, p_origem text default 'formulario')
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
  if p_origem not in ('formulario', 'chat') then raise exception 'Origem inválida.'; end if;
  v_parcela := p_total - (p_total / p_parcelas) * (p_parcelas - 1);
  insert into gasto_cartao (mes, data, descricao, total, parcelas, parcela, desconto, origem)
  values (p_mes, hoje_sp(), v_desc, p_total, p_parcelas, v_parcela, p_desconto, p_origem)
  returning gasto_cartao.id into v_id;
  return query select v_id, v_parcela,
    interno.mudar_fatura_atual(p_mes, v_parcela, v_parcela, case when p_origem = 'chat' then 'chat' else 'gasto' end, v_id);
end $$;

-- Excluir um gasto lançado no app: tira a parcela da fatura atual do mês dele.
create function excluir_gasto_cartao(p_id uuid)
returns bigint
language plpgsql security invoker set search_path = public as $$
declare
  g gasto_cartao;
  v_fatura bigint;
begin
  select * into g from gasto_cartao where gasto_cartao.id = p_id for update;
  if not found then raise exception 'Gasto não encontrado. Atualize a página.'; end if;
  v_fatura := interno.mudar_fatura_atual(g.mes, -g.parcela, -g.parcela, 'gasto', null);
  delete from gasto_cartao where gasto_cartao.id = p_id;
  return v_fatura;
end $$;

-- "Atualizar fatura atual" com o valor que aparece no app do banco.
create function atualizar_fatura_atual(p_mes competencia, p_valor bigint)
returns table (antes bigint, depois bigint)
language plpgsql security invoker set search_path = public as $$
declare
  v_antes bigint;
begin
  if p_valor is null or p_valor < 0 or p_valor > 100000000000 then raise exception 'Informe um valor válido.'; end if;
  select fatura_atual into v_antes from resumo_mes where mes = p_mes;
  if v_antes is null then
    raise exception 'Preencha os quatro valores de % no Resumo da planilha e atualize os dados.', p_mes;
  end if;
  return query select v_antes, interno.mudar_fatura_atual(p_mes, p_valor - v_antes, 0, 'manual', null);
end $$;

revoke execute on function lancar_gasto_cartao, excluir_gasto_cartao, atualizar_fatura_atual from public, anon;
grant execute on function lancar_gasto_cartao, excluir_gasto_cartao, atualizar_fatura_atual, hoje_sp, fim_ultima_semana to authenticated;
