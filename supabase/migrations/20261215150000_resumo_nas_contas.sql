-- Resumo do mês da Nathalia (salário, guardado, fatura inicial) editado na tela Contas,
-- em vez de direto no Table Editor do Supabase.
-- Pode rodar de novo sem erro.

-- Grava o resumo do mês da Nathalia (p_mes = mês dela; as contas são do mês seguinte).
-- A fatura só é aceita enquanto o mês dela não começou, ou se ainda está vazia: depois disso,
-- só pelo "Atualizar fatura atual", que grava o histórico.
-- p_despesas: casa + compras conjuntas calculado na tela (só reserva; a guia Nathalia calcula pelas contas).
create or replace function salvar_resumo_mes(p_mes competencia, p_salario bigint, p_guardado bigint,
  p_fatura bigint, p_despesas bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  r resumo_mes;
  v_pode_fatura boolean;
begin
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
  if p_mes !~ '^20\d{2}-(0[1-9]|1[0-2])$' then raise exception 'Mês inválido.'; end if;
  if p_salario < 0 or p_guardado < 0 or p_fatura < 0 then raise exception 'Valores do resumo não podem ser negativos.'; end if;

  select * into r from resumo_mes where mes = p_mes for update;
  v_pode_fatura := not found or r.fatura_atual is null or p_mes > to_char(hoje_sp(), 'YYYY-MM');
  if found and not v_pode_fatura and p_fatura is distinct from r.fatura_atual then
    raise exception 'A fatura de um mês que já começou muda pelo botão Atualizar, na guia Nathalia.';
  end if;

  if not found then
    insert into resumo_mes (mes, salario, guardado, fatura_atual, despesas_casa)
    values (p_mes, p_salario, p_guardado, p_fatura, coalesce(p_despesas, 0));
  else
    update resumo_mes set salario = p_salario, guardado = p_guardado,
      fatura_atual = case when v_pode_fatura then p_fatura else r.fatura_atual end,
      despesas_casa = coalesce(p_despesas, r.despesas_casa, 0),
      atualizado_em = now()
    where mes = p_mes;
  end if;
end $$;

revoke execute on function salvar_resumo_mes from public, anon;
grant execute on function salvar_resumo_mes to authenticated;

-- Mensagens que ainda falavam da planilha.
create or replace function interno.mudar_fatura_atual(p_mes competencia, p_delta bigint, p_gasto bigint, p_origem text, p_gasto_id uuid)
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
    raise exception 'Preencha o resumo de % na tela Contas (salário, guardado e fatura).', p_mes;
  end if;
  if p_delta = 0 then
    return r.fatura_atual;
  end if;
  update resumo_mes set fatura_atual = r.fatura_atual + p_delta where mes = p_mes;
  insert into fatura_atual_historico (mes, data, valor_anterior, valor_novo, gasto, origem, gasto_id)
  values (p_mes, hoje, r.fatura_atual, r.fatura_atual + p_delta, p_gasto, p_origem, p_gasto_id);
  return r.fatura_atual + p_delta;
end $$;

create or replace function atualizar_fatura_atual(p_mes competencia, p_valor bigint)
returns table (antes bigint, depois bigint)
language plpgsql security invoker set search_path = public as $$
declare
  v_antes bigint;
begin
  if p_valor is null or p_valor < 0 or p_valor > 100000000000 then raise exception 'Informe um valor válido.'; end if;
  select fatura_atual into v_antes from resumo_mes where mes = p_mes;
  if v_antes is null then
    raise exception 'Preencha o resumo de % na tela Contas (salário, guardado e fatura).', p_mes;
  end if;
  return query select v_antes, interno.mudar_fatura_atual(p_mes, p_valor - v_antes, 0, 'manual', null);
end $$;

notify pgrst, 'reload schema';
