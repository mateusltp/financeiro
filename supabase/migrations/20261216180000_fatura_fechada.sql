-- Fatura fechada (2026-12-16) e notificações que voltam para a lista.
--
-- 1) fatura_fechada: o mês atual marca "a fatura fechou". Daí em diante, o que for gravado no cartão da Nathalia
--    vai para a fatura do mês seguinte (a aberta). mudar_fatura_atual passa a aceitar o mês seguinte, só quando
--    o mês atual está fechado. Pode ser desfeito por reabrir_fatura (se apertou sem querer).
-- 2) notificacao_compra guarda o que foi gravado (gasto_id na fatura, lancamento nos gastos do casal) e a
--    quantidade de parcelas escolhida. Excluir esse gasto na guia Nathalia devolve a compra para a lista da
--    guia + (reabrir_notificacoes), para salvar de novo na fatura certa.
-- Pode rodar de novo sem erro.

create table if not exists fatura_fechada (
  mes        competencia primary key,
  fechada_em date not null default hoje_sp()
);
alter table fatura_fechada enable row level security;
drop policy if exists "membros leem" on fatura_fechada;
create policy "membros leem" on fatura_fechada for select to authenticated using (eh_membro());
revoke all on fatura_fechada from anon;

create or replace function fechar_fatura(p_mes competencia) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not eh_membro() then raise exception 'Sem permissão.'; end if;
  if p_mes <> to_char(hoje_sp(), 'YYYY-MM') then raise exception 'Só dá para fechar a fatura do mês atual.'; end if;
  insert into fatura_fechada (mes) values (p_mes) on conflict (mes) do nothing;
end $$;

create or replace function reabrir_fatura(p_mes competencia) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not eh_membro() then raise exception 'Sem permissão.'; end if;
  if p_mes <> to_char(hoje_sp(), 'YYYY-MM') then raise exception 'Só dá para reabrir a fatura do mês atual.'; end if;
  delete from fatura_fechada where mes = p_mes;
end $$;

revoke execute on function fechar_fatura, reabrir_fatura from public, anon;
grant execute on function fechar_fatura, reabrir_fatura to authenticated;

-- Só o mês atual pode ser alterado, ou o seguinte quando o atual já fechou.
create or replace function interno.mudar_fatura_atual(p_mes competencia, p_delta bigint, p_gasto bigint, p_origem text, p_gasto_id uuid)
returns bigint
language plpgsql security invoker set search_path = public as $$
declare
  r resumo_mes;
  hoje date := hoje_sp();
  v_atual text := to_char(hoje, 'YYYY-MM');
  v_proximo text := to_char(hoje + interval '1 month', 'YYYY-MM');
begin
  if p_mes > v_atual then
    if p_mes <> v_proximo or not exists (select 1 from fatura_fechada where mes = v_atual) then
      raise exception 'Só é possível alterar a fatura do mês atual. Confira o mês selecionado.';
    end if;
  elsif hoje > fim_ultima_semana(p_mes) then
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

-- Notificações: o que foi gravado e com quantas parcelas (o valor agora é o TOTAL da compra).
alter table notificacao_compra add column if not exists gasto_id uuid;
alter table notificacao_compra add column if not exists lancamento uuid;
comment on column notificacao_compra.valor is 'centavos: total da compra (as parcelas são escolhidas na guia +)';

-- Tira da lista guardando o que foi lançado (gasto na fatura e/ou lançamento nos gastos do casal).
create or replace function vincular_notificacao(p_id uuid, p_gasto uuid, p_lancamento uuid, p_parcelas int) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
  update notificacao_compra
     set situacao = 'resolvida', resolvida_em = now(), resolvida_por = lower(auth.jwt() ->> 'email'),
         gasto_id = p_gasto, lancamento = p_lancamento, parcelas = coalesce(p_parcelas, parcelas)
   where id = p_id and situacao = 'pendente';
  get diagnostics n = row_count;
  return n;
end $$;

-- Excluir o gasto na guia Nathalia: a notificação volta para a lista (pendente).
create or replace function reabrir_notificacoes(p_gasto uuid, p_lancamento uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
  update notificacao_compra
     set situacao = 'pendente', resolvida_em = null, resolvida_por = null, gasto_id = null, lancamento = null
   where situacao = 'resolvida'
     and ((p_gasto is not null and gasto_id = p_gasto) or (p_lancamento is not null and lancamento = p_lancamento));
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function vincular_notificacao, reabrir_notificacoes from public, anon;
grant execute on function vincular_notificacao, reabrir_notificacoes to authenticated;

notify pgrst, 'reload schema';
