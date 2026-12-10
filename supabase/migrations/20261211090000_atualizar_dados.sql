-- Tela "Atualizar dados": upload das planilhas (.xlsx lido no navegador) com prévia.
-- Grava só os meses novos ou alterados que o navegador mandar, tudo numa transação.

-- Último valor da fatura atual que veio da planilha. Decide quem é mais recente:
-- se a planilha traz o mesmo valor do último upload, quem mudou depois foi o app, e o app fica.
alter table resumo_mes add column fatura_planilha bigint;

-- Preenche com o que veio da importação inicial: o valor atual menos o que o app mudou depois.
update resumo_mes r set fatura_planilha = r.fatura_atual - coalesce((
  select sum(h.diferenca) from fatura_atual_historico h
  where h.mes = r.mes and h.origem in ('manual', 'gasto', 'chat')
), 0);

create function aplicar_planilha(p_tipo text, p_arquivo text, p_hash text,
  p_casa jsonb default '[]', p_gastos jsonb default '[]', p_resumo jsonb default '[]')
returns table (casa int, gastos int, resumo int, faturas_trocadas int)
language plpgsql security invoker set search_path = public as $$
declare
  m jsonb;
  r resumo_mes;
  v_fatura bigint;
  n_casa int := 0;
  n_gastos int := 0;
  n_resumo int := 0;
  n_faturas int := 0;
begin
  if not eh_mateus() then raise exception 'Só o Mateus atualiza os dados da planilha.'; end if;
  if p_tipo not in ('planilha_casa', 'planilha_base') then raise exception 'Tipo de planilha inválido.'; end if;

  -- Aba Casa: cada mês alterado é trocado inteiro (despesas, mercado e consolidado saem junto).
  for m in select * from jsonb_array_elements(coalesce(p_casa, '[]')) loop
    delete from casa_mes where mes = m ->> 'mes';
    insert into casa_mes (mes, renda_mateus, renda_nathalia, custo_total, parte_mateus, parte_nathalia, linha_planilha)
    values (m ->> 'mes', (m ->> 'renda_mateus')::bigint, (m ->> 'renda_nathalia')::bigint, (m ->> 'custo_total')::bigint,
      (m ->> 'parte_mateus')::bigint, (m ->> 'parte_nathalia')::bigint, (m ->> 'linha_planilha')::int);
    insert into casa_despesa (mes, ordem, descricao, valor)
    select m ->> 'mes', d.ordem, d.descricao, d.valor
    from jsonb_to_recordset(coalesce(m -> 'despesas', '[]')) d(ordem int, descricao text, valor bigint);
    insert into casa_mercado (mes, ordem, data, valor, local)
    select m ->> 'mes', d.ordem, d.data, d.valor, d.local
    from jsonb_to_recordset(coalesce(m -> 'mercado', '[]')) d(ordem int, data date, valor bigint, local text);
    insert into casa_consolidado (mes, posicao, chave, rotulo, valor)
    select m ->> 'mes', d.posicao, d.chave, d.rotulo, d.valor
    from jsonb_to_recordset(coalesce(m -> 'consolidado', '[]')) d(posicao int, chave text, rotulo text, valor bigint);
    n_casa := n_casa + 1;
  end loop;

  -- Abas Gastos AAAA.
  for m in select * from jsonb_array_elements(coalesce(p_gastos, '[]')) loop
    delete from gastos_casal_mes where mes = m ->> 'mes';
    insert into gastos_casal_mes (mes, aba, formato, total_planilha)
    values (m ->> 'mes', m ->> 'aba', m ->> 'formato', (m ->> 'total_planilha')::bigint);
    insert into gastos_casal_item (mes, secao, ordem, descricao, valor)
    select m ->> 'mes', d.secao, d.ordem, d.descricao, d.valor
    from jsonb_to_recordset(coalesce(m -> 'itens', '[]')) d(secao text, ordem int, descricao text, valor bigint);
    n_gastos := n_gastos + 1;
  end loop;

  -- Aba Resumo. Salário, guardado e casa: a planilha manda.
  -- Fatura atual: só troca se a planilha mudou desde o último upload; a troca vai para o histórico.
  for m in select * from jsonb_array_elements(coalesce(p_resumo, '[]')) loop
    v_fatura := (m ->> 'fatura_atual')::bigint;
    select * into r from resumo_mes where resumo_mes.mes = m ->> 'mes' for update;
    if not found then
      insert into resumo_mes (mes, salario, guardado, fatura_atual, despesas_casa, fatura_planilha)
      values (m ->> 'mes', (m ->> 'salario')::bigint, (m ->> 'guardado')::bigint, v_fatura,
        (m ->> 'despesas_casa')::bigint, v_fatura);
    else
      update resumo_mes set salario = (m ->> 'salario')::bigint, guardado = (m ->> 'guardado')::bigint,
        despesas_casa = (m ->> 'despesas_casa')::bigint, atualizado_em = now()
      where resumo_mes.mes = r.mes;
      if v_fatura is distinct from r.fatura_planilha then
        update resumo_mes set fatura_atual = v_fatura, fatura_planilha = v_fatura where resumo_mes.mes = r.mes;
        if v_fatura is not null and v_fatura is distinct from r.fatura_atual then
          insert into fatura_atual_historico (mes, data, valor_anterior, valor_novo, gasto, origem)
          values (r.mes, hoje_sp(), r.fatura_atual, v_fatura, 0, 'planilha');
          n_faturas := n_faturas + 1;
        end if;
      end if;
    end if;
    n_resumo := n_resumo + 1;
  end loop;

  insert into importacao (tipo, arquivo, hash, resumo)
  values (p_tipo, left(coalesce(p_arquivo, ''), 200), coalesce(p_hash, ''),
    jsonb_build_object('casa', n_casa, 'gastos', n_gastos, 'resumo', n_resumo, 'faturas_trocadas', n_faturas));

  return query select n_casa, n_gastos, n_resumo, n_faturas;
end $$;
revoke execute on function aplicar_planilha from public, anon;
grant execute on function aplicar_planilha to authenticated;

notify pgrst, 'reload schema';
