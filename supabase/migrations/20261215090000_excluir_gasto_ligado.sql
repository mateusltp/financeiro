-- Gasto no cartão da Nathalia lançado pelo chat fica ligado ao lançamento nos gastos do casal.
-- Excluir o gasto (guia Nathalia ou Desfazer do chat) tira também as parcelas dos gastos do casal.
-- Excluir um lançamento do casal que veio do print apaga também o registro em print_compra:
-- a compra volta como nova no próximo print.
-- Pode rodar de novo sem erro.

alter table gasto_cartao add column if not exists lancamento_casal uuid;

create or replace function excluir_gasto_cartao(p_id uuid)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  g gasto_cartao;
  v_fatura bigint;
  v_meses text[];
  v_mes text;
begin
  if not eh_membro() then raise exception 'Sem permissão.'; end if;
  select * into g from gasto_cartao where gasto_cartao.id = p_id for update;
  if not found then raise exception 'Gasto não encontrado. Atualize a página.'; end if;
  v_fatura := interno.mudar_fatura_atual(g.mes, -g.parcela, -g.parcela, 'gasto', null);
  delete from gasto_cartao where gasto_cartao.id = p_id;
  if g.lancamento_casal is not null then
    with apagados as (delete from gastos_casal_item where lancamento = g.lancamento_casal returning mes)
    select array_agg(distinct mes) into v_meses from apagados;
    foreach v_mes in array coalesce(v_meses, '{}') loop perform interno.recalcular_casa(v_mes); end loop;
  end if;
  return v_fatura;
end $$;

revoke execute on function excluir_gasto_cartao from public, anon;
grant execute on function excluir_gasto_cartao to authenticated;

create or replace function excluir_gasto_casal(p_lancamento uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_meses text[];
  v_mes text;
begin
  if not eh_membro() then raise exception 'Sem permissão.'; end if;
  with apagados as (delete from gastos_casal_item where lancamento = p_lancamento returning mes)
  select array_agg(distinct mes) into v_meses from apagados;
  if v_meses is null then raise exception 'Lançamento não encontrado (já foi apagado?).'; end if;
  delete from print_compra where lancamento = p_lancamento;
  foreach v_mes in array v_meses loop perform interno.recalcular_casa(v_mes); end loop;
  return array_length(v_meses, 1);
end $$;

revoke execute on function excluir_gasto_casal from public, anon;
grant execute on function excluir_gasto_casal to authenticated;

notify pgrst, 'reload schema';
