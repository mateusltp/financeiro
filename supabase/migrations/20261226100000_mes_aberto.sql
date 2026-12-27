-- O mês fica aberto até apertarem "Fechou" (2026-12-26): a fatura aberta deixa de seguir o calendário.
-- Pode rodar de novo sem erro.

-- Primeiro mês, a partir de dezembro/2026, que ainda não fechou.
create or replace function mes_aberto() returns competencia
language sql stable security invoker set search_path = public as $$
  with recursive m(mes) as (
    select '2026-12'::text
    union all
    select to_char(to_date(m.mes || '-01', 'YYYY-MM-DD') + interval '1 month', 'YYYY-MM')
    from m where exists (select 1 from fatura_fechada f where f.mes = m.mes)
  )
  select (max(mes))::competencia from m;
$$;
revoke execute on function mes_aberto from public, anon;
grant execute on function mes_aberto to authenticated;

create or replace function fechar_fatura(p_mes competencia) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not eh_membro() then raise exception 'Sem permissão.'; end if;
  if p_mes <> mes_aberto() then raise exception 'Só dá para fechar a fatura do mês em aberto.'; end if;
  -- Contra o toque repetido: depois de fechar, a tela já mostra o mês seguinte com o botão no mesmo lugar.
  if exists (select 1 from fatura_fechada where fechada_em > hoje_sp() - 15) then
    raise exception 'Uma fatura fechou há menos de 15 dias. Se foi sem querer, use Reabrir.';
  end if;
  insert into fatura_fechada (mes) values (p_mes);
end $$;

create or replace function reabrir_fatura(p_mes competencia) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not eh_membro() then raise exception 'Sem permissão.'; end if;
  if p_mes <> to_char(to_date(mes_aberto() || '-01', 'YYYY-MM-DD') - interval '1 month', 'YYYY-MM') then
    raise exception 'Só dá para reabrir a última fatura fechada.';
  end if;
  delete from fatura_fechada where mes = p_mes;
end $$;

-- Altera o mês em aberto; o anterior só até o fim da última semana dele no calendário.
create or replace function interno.mudar_fatura_atual(p_mes competencia, p_delta bigint, p_gasto bigint, p_origem text, p_gasto_id uuid)
returns bigint
language plpgsql security invoker set search_path = public as $$
declare
  r resumo_mes;
  hoje date := hoje_sp();
  v_aberto text := mes_aberto();
begin
  if p_mes > v_aberto or (p_mes < v_aberto and hoje > fim_ultima_semana(p_mes)) then
    raise exception 'Só é possível alterar a fatura do mês em aberto. Confira o mês selecionado.';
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

notify pgrst, 'reload schema';
