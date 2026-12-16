-- Compras que chegam pelas notificações do banco no iPhone (Atalhos, gatilho "Notificação", iOS 27).
-- A rota /api/notificacao (protegida por NOTIFICACAO_TOKEN) lê o texto com o Gemini e grava aqui como
-- pendente, com a chave secreta. Nada entra nas contas sozinho: na guia + a pessoa escolhe
-- "dividido" ou "ignorar" e grava pelo mesmo importar_print do print da fatura (que também guarda a
-- compra em print_compra, então o print do fim do mês já mostra essas compras como vistas).

create table notificacao_compra (
  id           uuid primary key default gen_random_uuid(),
  recebida_em  timestamptz not null default now(),
  cartao       text not null check (cartao in ('mateus', 'nathalia')),
  texto        text not null,                       -- notificação como chegou (título + corpo)
  data         date not null,                       -- data da compra
  descricao    text not null,
  valor        bigint not null check (valor > 0),   -- centavos: valor da parcela
  parcelas     int not null default 1 check (parcelas between 1 and 48),
  situacao     text not null default 'pendente' check (situacao in ('pendente', 'resolvida')),
  resolvida_em timestamptz,
  resolvida_por text
);
create index notificacao_compra_pendente on notificacao_compra (recebida_em) where situacao = 'pendente';

alter table notificacao_compra enable row level security;
create policy "membros leem" on notificacao_compra for select to authenticated using (eh_membro());
revoke all on notificacao_compra from anon;

-- Tira da lista de pendentes (depois de gravar ou ao descartar pelo ✕).
create function resolver_notificacoes(p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
  update notificacao_compra set situacao = 'resolvida', resolvida_em = now(), resolvida_por = lower(auth.jwt() ->> 'email')
  where id = any(p_ids) and situacao = 'pendente';
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function resolver_notificacoes from public, anon;
grant execute on function resolver_notificacoes to authenticated;

notify pgrst, 'reload schema';
