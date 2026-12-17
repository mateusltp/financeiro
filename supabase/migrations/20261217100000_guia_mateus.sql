-- Guia Mateus (2026-12-17), baseada na planilha "Continhas": um mês = despesas, receitas e flash. Só o Mateus lê e grava.
-- O total (receitas - despesas + flash) vira a cota por semana, calculada na tela (nada de histórico ou de gastos
-- lançados). "Contas de casa (Nath)" não é gravada: vem sozinha da guia Nathalia.
-- Pode rodar de novo sem erro.

create table if not exists mateus_mes (
  mes          competencia primary key,
  flash        bigint not null default 0,          -- centavos; saldo do Flash que soma ao total
  atualizado_em timestamptz not null default now()
);

create table if not exists mateus_item (
  id        uuid primary key default gen_random_uuid(),
  mes       competencia not null references mateus_mes (mes) on delete cascade,
  secao     text not null check (secao in ('despesa', 'outra', 'receita')),  -- Despesas, Outras receitas, Receitas
  ordem     int not null,
  descricao text not null,
  valor     bigint not null                         -- centavos; pode ser negativo
);
create index if not exists mateus_item_mes on mateus_item (mes, secao, ordem);

alter table mateus_mes enable row level security;
alter table mateus_item enable row level security;
drop policy if exists "mateus tudo" on mateus_mes;
drop policy if exists "mateus tudo" on mateus_item;
create policy "mateus tudo" on mateus_mes for all to authenticated using (eh_mateus()) with check (eh_mateus());
create policy "mateus tudo" on mateus_item for all to authenticated using (eh_mateus()) with check (eh_mateus());
revoke all on mateus_mes, mateus_item from anon;

-- Grava o mês inteiro numa transação. p_itens: [{secao, descricao, valor}] na ordem da tela.
create or replace function salvar_mateus_mes(p_mes competencia, p_flash bigint, p_itens jsonb) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not eh_mateus() then raise exception 'Só o Mateus edita esta guia.'; end if;
  insert into mateus_mes (mes, flash, atualizado_em) values (p_mes, coalesce(p_flash, 0), now())
  on conflict (mes) do update set flash = excluded.flash, atualizado_em = now();
  delete from mateus_item where mes = p_mes;
  insert into mateus_item (mes, secao, ordem, descricao, valor)
  select p_mes, e.item ->> 'secao', (e.n - 1)::int, btrim(e.item ->> 'descricao'), (e.item ->> 'valor')::bigint
    from jsonb_array_elements(p_itens) with ordinality as e(item, n)
   where btrim(coalesce(e.item ->> 'descricao', '')) <> '';
end $$;

revoke execute on function salvar_mateus_mes from public, anon;
grant execute on function salvar_mateus_mes to authenticated;

-- Base inicial: valores da planilha "Continhas" (aba Janeiro 2027, que guarda as semanas de dezembro/2026).
-- A planilha deixa de ser usada; daqui em diante tudo se edita no app. Não sobrescreve se o mês já existir.
-- "Contas de casa (Nath)" fica de fora: vem sozinha da guia Nathalia. O parcelado da planilha não entrava no total.
insert into mateus_mes (mes, flash) values ('2026-12', 41100) on conflict (mes) do nothing;
insert into mateus_item (mes, secao, ordem, descricao, valor)
select '2026-12', v.secao, v.ordem, v.descricao, v.valor
  from (values
    ('despesa', 0, 'Nubank', 18000), ('despesa', 1, 'C6', 449154), ('despesa', 2, 'XP', 29200),
    ('despesa', 3, 'Pé de meia', 0), ('despesa', 4, 'Pais', 200000), ('despesa', 5, 'Seguro itau', 1400),
    ('despesa', 6, 'Aluguel', 400000), ('despesa', 7, 'Peladas', 23000),
    ('outra', 0, 'Complemento', 117100),
    ('receita', 0, 'GFT', 1040000), ('receita', 1, 'SYS', 200000)
  ) as v(secao, ordem, descricao, valor)
 where not exists (select 1 from mateus_item where mes = '2026-12');

notify pgrst, 'reload schema';
