-- Guia Mateus: "Complemento Nathalia" vem sozinho do total dos gastos do casal. Quando esse total muda (contas, chat,
-- notificações), o app registra o novo "disponível" do mês no histórico (uma mudança do dia: sai da semana em que
-- aconteceu e das que faltam). Só grava se o mês já tem histórico. Pode rodar de novo sem erro.

create or replace function registrar_disponivel_mateus(p_mes competencia, p_disponivel bigint, p_flash bigint, p_hoje date) returns void
language plpgsql security invoker set search_path = public as $$
declare v_ultimo bigint; v_flash bigint; v_tem boolean;
begin
  if not eh_mateus() then return; end if;
  select true, disponivel, flash into v_tem, v_ultimo, v_flash
    from mateus_historico where mes = p_mes order by data desc, criado_em desc limit 1;
  if v_tem is null then return; end if;
  if v_ultimo = p_disponivel and coalesce(v_flash, coalesce(p_flash, 0)) = coalesce(p_flash, 0) then return; end if;
  insert into mateus_historico (mes, data, disponivel, flash) values (p_mes, p_hoje, p_disponivel, coalesce(p_flash, 0));
end $$;

revoke execute on function registrar_disponivel_mateus from public, anon;
grant execute on function registrar_disponivel_mateus to authenticated;

notify pgrst, 'reload schema';
