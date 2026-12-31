-- Notificações do cartão Flash (2026-12-31). Só o Mateus vê e grava. Gravar uma compra desconta o valor total do saldo
-- Flash da guia Mateus, na semana da compra; devolver a compra para a lista devolve o saldo. Pode rodar de novo sem erro.

alter table notificacao_compra drop constraint if exists notificacao_compra_cartao_check;
alter table notificacao_compra add constraint notificacao_compra_cartao_check check (cartao in ('mateus', 'nathalia', 'flash'));
-- O que foi descontado do Flash (nulo = nada a devolver).
alter table notificacao_compra add column if not exists flash_mes competencia;
alter table notificacao_compra add column if not exists flash_data date;

drop policy if exists "membros leem" on notificacao_compra;
create policy "membros leem" on notificacao_compra for select to authenticated
  using (eh_membro() and (cartao <> 'flash' or eh_mateus()));

-- Soma p_delta (centavos, negativo = gasto) ao saldo Flash do mês. No histórico a mudança entra em p_data: um registro
-- novo nessa data e os posteriores acompanham, para o desconto ficar na semana da compra.
create or replace function interno.mover_flash(p_mes competencia, p_delta bigint, p_data date) returns void
language plpgsql security definer set search_path = public as $$
declare v_flash bigint; v_data date; b mateus_historico%rowtype;
begin
  select flash into v_flash from mateus_mes where mes = p_mes for update;
  if not found then raise exception 'Salve o mês % na guia Mateus antes de gravar compras do Flash.', p_mes; end if;
  update mateus_mes set flash = flash + p_delta, atualizado_em = now() where mes = p_mes;
  select greatest(p_data, min(data)) into v_data from mateus_historico where mes = p_mes;
  if v_data is null then return; end if;
  select * into b from mateus_historico where mes = p_mes and data <= v_data order by data desc, criado_em desc limit 1;
  update mateus_historico set disponivel = disponivel + p_delta, flash = coalesce(flash, v_flash) + p_delta
   where mes = p_mes and data > v_data;
  insert into mateus_historico (mes, data, disponivel, flash, receitas, criado_em)
  values (p_mes, v_data, b.disponivel + p_delta, coalesce(b.flash, v_flash) + p_delta, b.receitas, clock_timestamp());
end $$;
revoke execute on function interno.mover_flash from public, anon, authenticated;

-- Desconta a compra do Flash uma única vez (chamar de novo não faz nada).
create or replace function descontar_flash(p_id uuid, p_mes competencia, p_data date) returns void
language plpgsql security definer set search_path = public as $$
declare v_valor bigint;
begin
  if not eh_mateus() then raise exception 'Só o Mateus grava compras do Flash.'; end if;
  update notificacao_compra set flash_mes = p_mes, flash_data = p_data
   where id = p_id and cartao = 'flash' and situacao = 'pendente' and flash_mes is null
  returning valor into v_valor;
  if not found then return; end if;
  perform interno.mover_flash(p_mes, -v_valor, p_data);
end $$;
revoke execute on function descontar_flash from public, anon;
grant execute on function descontar_flash to authenticated;

-- A Nathalia não descarta nem vincula compras do Flash.
create or replace function resolver_notificacoes(p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
  update notificacao_compra set situacao = 'resolvida', resolvida_em = now(), resolvida_por = lower(auth.jwt() ->> 'email')
  where id = any(p_ids) and situacao = 'pendente' and (cartao <> 'flash' or eh_mateus());
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function vincular_notificacao(p_id uuid, p_gasto uuid, p_lancamento uuid, p_parcelas int) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
  update notificacao_compra
     set situacao = 'resolvida', resolvida_em = now(), resolvida_por = lower(auth.jwt() ->> 'email'),
         gasto_id = p_gasto, lancamento = p_lancamento, parcelas = coalesce(p_parcelas, parcelas)
   where id = p_id and situacao = 'pendente' and (cartao <> 'flash' or eh_mateus());
  get diagnostics n = row_count;
  return n;
end $$;

-- Devolver a compra para a lista (Excluir na guia Nathalia, também por ela) devolve o saldo do Flash.
create or replace function reabrir_notificacoes(p_gasto uuid, p_lancamento uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
  for r in select id, valor, flash_mes, flash_data from notificacao_compra
     where situacao = 'resolvida'
       and ((p_gasto is not null and gasto_id = p_gasto) or (p_lancamento is not null and lancamento = p_lancamento))
     for update
  loop
    if r.flash_mes is not null then perform interno.mover_flash(r.flash_mes, r.valor, r.flash_data); end if;
    update notificacao_compra
       set situacao = 'pendente', resolvida_em = null, resolvida_por = null, gasto_id = null, lancamento = null,
           flash_mes = null, flash_data = null
     where id = r.id;
    delete from mateus_compra where notificacao_id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on function resolver_notificacoes, vincular_notificacao, reabrir_notificacoes from public, anon;
grant execute on function resolver_notificacoes, vincular_notificacao, reabrir_notificacoes to authenticated;

notify pgrst, 'reload schema';
