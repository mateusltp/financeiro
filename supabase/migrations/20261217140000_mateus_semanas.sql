-- Guia Mateus v2 (2026-12-17): semanas como as da Nathalia.
-- 1) mateus_historico: o "disponível" do mês (receitas - despesas + flash) ao longo do tempo. O 1º registro é o valor
--    do início do mês; mudanças depois saem só da semana em que aconteceram e das que faltam.
-- 2) mateus_compra: compras do cartão do Mateus (C6, finais 1684 e 8695) vindas das notificações; a 1ª parcela
--    desconta da semana da compra (ou é dividida pelas semanas do mês seguinte, se a fatura fechou).
-- Pode rodar de novo sem erro.

create table if not exists mateus_historico (
  id         uuid primary key default gen_random_uuid(),
  mes        competencia not null,
  data       date not null,
  disponivel bigint not null,                   -- centavos
  criado_em  timestamptz not null default now()
);
create index if not exists mateus_historico_mes on mateus_historico (mes, data, criado_em);

create table if not exists mateus_compra (
  id             uuid primary key default gen_random_uuid(),
  mes            competencia not null,          -- mês cujas semanas pagam a compra (o da fatura aberta)
  data           date not null,                 -- data da compra
  descricao      text not null,
  valor          bigint not null check (valor > 0),   -- centavos: a 1ª parcela, inteira
  desconto       text not null check (desconto in ('semana', 'dividir')),
  notificacao_id uuid unique references notificacao_compra (id) on delete cascade,
  criado_em      timestamptz not null default now()
);
create index if not exists mateus_compra_mes on mateus_compra (mes, data);

alter table mateus_historico enable row level security;
alter table mateus_compra enable row level security;
drop policy if exists "mateus tudo" on mateus_historico;
drop policy if exists "mateus tudo" on mateus_compra;
create policy "mateus tudo" on mateus_historico for all to authenticated using (eh_mateus()) with check (eh_mateus());
create policy "mateus tudo" on mateus_compra for all to authenticated using (eh_mateus()) with check (eh_mateus());
revoke all on mateus_historico, mateus_compra from anon;

-- Salvar o mês agora também registra o disponível (o 1º registro vale como início do mês).
drop function if exists salvar_mateus_mes(competencia, bigint, jsonb);
create or replace function salvar_mateus_mes(p_mes competencia, p_flash bigint, p_itens jsonb, p_disponivel bigint, p_hoje date)
returns void language plpgsql security invoker set search_path = public as $$
declare v_ultimo bigint; v_tem boolean;
begin
  if not eh_mateus() then raise exception 'Só o Mateus edita esta guia.'; end if;
  insert into mateus_mes (mes, flash, atualizado_em) values (p_mes, coalesce(p_flash, 0), now())
  on conflict (mes) do update set flash = excluded.flash, atualizado_em = now();
  delete from mateus_item where mes = p_mes;
  insert into mateus_item (mes, secao, ordem, descricao, valor)
  select p_mes, e.item ->> 'secao', (e.n - 1)::int, btrim(e.item ->> 'descricao'), (e.item ->> 'valor')::bigint
    from jsonb_array_elements(p_itens) with ordinality as e(item, n)
   where btrim(coalesce(e.item ->> 'descricao', '')) <> '';
  select true, disponivel into v_tem, v_ultimo from mateus_historico where mes = p_mes order by data desc, criado_em desc limit 1;
  if v_tem is null then
    insert into mateus_historico (mes, data, disponivel) values (p_mes, (p_mes::text || '-01')::date, p_disponivel);
  elsif v_ultimo <> p_disponivel then
    insert into mateus_historico (mes, data, disponivel) values (p_mes, p_hoje, p_disponivel);
  end if;
end $$;

-- Depois que o que a Nathalia paga muda (contas, chat, notificações): registra o novo disponível, se o mês já tem histórico.
create or replace function registrar_disponivel_mateus(p_mes competencia, p_disponivel bigint, p_hoje date) returns void
language plpgsql security invoker set search_path = public as $$
declare v_ultimo bigint; v_tem boolean;
begin
  if not eh_mateus() then return; end if;
  select true, disponivel into v_tem, v_ultimo from mateus_historico where mes = p_mes order by data desc, criado_em desc limit 1;
  if v_tem is null or v_ultimo = p_disponivel then return; end if;
  insert into mateus_historico (mes, data, disponivel) values (p_mes, p_hoje, p_disponivel);
end $$;

-- Compra do cartão do Mateus vinda de uma notificação (a Nathalia também pode gravar a notificação).
create or replace function registrar_compra_mateus(p_notificacao uuid, p_mes competencia, p_data date, p_descricao text,
  p_valor bigint, p_desconto text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
  if p_desconto not in ('semana', 'dividir') then raise exception 'Escolha como descontar.'; end if;
  insert into mateus_compra (mes, data, descricao, valor, desconto, notificacao_id)
  values (p_mes, p_data, left(btrim(p_descricao), 80), p_valor, p_desconto, p_notificacao)
  on conflict (notificacao_id) do update set mes = excluded.mes, valor = excluded.valor, desconto = excluded.desconto
  returning id into v_id;
  return v_id;
end $$;

-- Excluir na guia Mateus: apaga a compra e devolve a notificação para a lista (e tira dos gastos do casal, se foi dividida
-- ou só da Nathalia).
create or replace function excluir_compra_mateus(p_id uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_not uuid; v_lanc uuid;
begin
  if not eh_mateus() then raise exception 'Só o Mateus exclui compras desta guia.'; end if;
  select notificacao_id into v_not from mateus_compra where id = p_id;
  if not found then raise exception 'Compra não encontrada (já foi excluída?).'; end if;
  if v_not is not null then
    select lancamento into v_lanc from notificacao_compra where id = v_not;
    if v_lanc is not null then perform excluir_gasto_casal(v_lanc); end if;
    update notificacao_compra
       set situacao = 'pendente', resolvida_em = null, resolvida_por = null, gasto_id = null, lancamento = null
     where id = v_not;
  end if;
  delete from mateus_compra where id = p_id;
  return 1;
end $$;

-- Excluir na guia Nathalia também devolve a compra do Mateus para a lista (a compra dele sai da semana).
create or replace function reabrir_notificacoes(p_gasto uuid, p_lancamento uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
  with r as (
    update notificacao_compra
       set situacao = 'pendente', resolvida_em = null, resolvida_por = null, gasto_id = null, lancamento = null
     where situacao = 'resolvida'
       and ((p_gasto is not null and gasto_id = p_gasto) or (p_lancamento is not null and lancamento = p_lancamento))
    returning id
  ), d as (delete from mateus_compra where notificacao_id in (select id from r))
  select count(*) into n from r;
  return n;
end $$;

revoke execute on function salvar_mateus_mes, registrar_disponivel_mateus, registrar_compra_mateus, excluir_compra_mateus,
  reabrir_notificacoes from public, anon;
grant execute on function salvar_mateus_mes, registrar_disponivel_mateus, registrar_compra_mateus, excluir_compra_mateus,
  reabrir_notificacoes to authenticated;

notify pgrst, 'reload schema';
