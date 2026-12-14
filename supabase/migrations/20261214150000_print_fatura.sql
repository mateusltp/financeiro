-- Importar print da fatura (tela Contas, só o Mateus): o Gemini lê o print do app do banco, o Mateus escolhe
-- o destino de cada compra e o app lança nos gastos do casal. Cada compra vista fica guardada (inclusive as
-- ignoradas), para o próximo print mostrar só o que é novo. A mesma compra parcelada aparece em vários meses
-- ("Parcela 1 de 2", depois "2 de 2"): é reconhecida pela data da compra, valor da parcela e nº de parcelas.

alter table gastos_casal_item drop constraint gastos_casal_item_origem_check;
alter table gastos_casal_item add constraint gastos_casal_item_origem_check check (origem in ('planilha', 'app', 'chat', 'print'));

create table print_compra (
  id          uuid primary key default gen_random_uuid(),
  cartao      text not null check (cartao in ('mateus', 'nathalia')),
  data        date not null,                 -- data da compra
  descricao   text not null,
  valor       bigint not null check (valor > 0),   -- valor da parcela, como aparece no print
  parcelas    int not null default 1 check (parcelas between 1 and 48),
  destino     text not null check (destino in ('ignorar', 'compras', 'cartao_mateus', 'cartao_nathalia')),
  mes         competencia not null,          -- contas (bloco) em que entrou a primeira vez
  lancamento  uuid,                           -- gastos_casal_item.lancamento
  criado_em   timestamptz not null default now(),
  criado_por  text default lower(auth.jwt() ->> 'email')
);
create index on print_compra (cartao, data, valor);

alter table print_compra enable row level security;
create policy "membros leem" on print_compra for select to authenticated using (eh_membro());
revoke all on print_compra from anon;

-- Mesma compra com a descrição lida um pouco diferente ("GALEZZO" e "GALEZZO OSASCO"): só letras e números,
-- comparando o começo até o tamanho da mais curta (no máximo 8).
create function interno.mesma_descricao(a text, b text) returns boolean
language sql immutable as $fn$
  select left(x, n) = left(y, n)
  from (select regexp_replace(lower(a), '[^a-z0-9]', '', 'g') x, regexp_replace(lower(b), '[^a-z0-9]', '', 'g') y) t,
       lateral (select least(8, length(x), length(y)) n) l
$fn$;

-- Grava as decisões do Mateus sobre as compras de um print.
-- p_itens: [{data, descricao, valor, parcela, parcelas, destino}] (valor = parcela em centavos; parcela = número
-- da parcela neste print). Lança da parcela atual até a última, uma por mês a partir de p_mes.
-- Compra já guardada (mesmo cartão, data, valor e parcelas, e descrição parecida) é pulada.
create function importar_print(p_mes competencia, p_cartao text, p_itens jsonb)
returns table (lancados int, ignorados int, repetidos int)
language plpgsql security definer set search_path = public as $$
declare
  e jsonb;
  v_lanc uuid;
  v_desc text;
  v_valor bigint;
  v_parcela int;
  v_parcelas int;
  v_destino text;
  v_mes competencia;
  v_lancados int := 0;
  v_ignorados int := 0;
  v_repetidos int := 0;
  i int;
begin
  if not eh_mateus() then raise exception 'Só o Mateus importa prints da fatura.'; end if;
  if p_mes !~ '^20\d{2}-(0[1-9]|1[0-2])$' then raise exception 'Mês inválido.'; end if;
  if p_cartao not in ('mateus', 'nathalia') then raise exception 'Cartão inválido.'; end if;

  for e in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    v_desc := left(btrim(coalesce(e ->> 'descricao', '')), 70);
    v_valor := (e ->> 'valor')::bigint;
    v_parcelas := coalesce((e ->> 'parcelas')::int, 1);
    v_parcela := coalesce((e ->> 'parcela')::int, 1);
    v_destino := e ->> 'destino';
    if v_desc = '' or v_valor is null or v_valor < 1 or v_valor > 100000000 then raise exception 'Compra inválida: %.', e; end if;
    if v_parcelas < 1 or v_parcelas > 48 or v_parcela < 1 or v_parcela > v_parcelas then raise exception 'Parcela inválida: %.', e; end if;
    if v_destino not in ('ignorar', 'compras', 'cartao_mateus', 'cartao_nathalia')
      or (p_cartao = 'mateus' and v_destino = 'cartao_nathalia')
      or (p_cartao = 'nathalia' and v_destino in ('compras', 'cartao_mateus')) then
      raise exception 'Destino inválido para o cartão: %.', v_destino;
    end if;

    if exists (select 1 from print_compra p where p.cartao = p_cartao and p.data = (e ->> 'data')::date
        and p.valor = v_valor and p.parcelas = v_parcelas
        and interno.mesma_descricao(p.descricao, v_desc)) then
      v_repetidos := v_repetidos + 1;
      continue;
    end if;

    v_lanc := null;
    if v_destino <> 'ignorar' then
      v_lanc := gen_random_uuid();
      for i in v_parcela .. v_parcelas loop
        v_mes := to_char(to_date(p_mes || '-01', 'YYYY-MM-DD') + make_interval(months => i - v_parcela), 'YYYY-MM');
        if interno.garantir_gastos_mes(v_mes) <> 'secoes' then
          raise exception 'O mês % está no formato antigo da planilha.', v_mes;
        end if;
        insert into gastos_casal_item (mes, secao, ordem, descricao, valor, lancamento, data, origem)
        select v_mes, v_destino, coalesce(max(ordem), 0) + 1,
          v_desc || case when v_parcelas > 1 then format(' (%s/%s)', i, v_parcelas) else '' end,
          v_valor, v_lanc, (e ->> 'data')::date, 'print'
        from gastos_casal_item where mes = v_mes and secao = v_destino;
        perform interno.recalcular_casa(v_mes);
      end loop;
      v_lancados := v_lancados + 1;
    else
      v_ignorados := v_ignorados + 1;
    end if;

    insert into print_compra (cartao, data, descricao, valor, parcelas, destino, mes, lancamento)
    values (p_cartao, (e ->> 'data')::date, v_desc, v_valor, v_parcelas, v_destino, p_mes, v_lanc);
  end loop;
  return query select v_lancados, v_ignorados, v_repetidos;
end $$;

revoke execute on function interno.mesma_descricao from public, anon, authenticated;
revoke execute on function importar_print from public, anon;
grant execute on function importar_print to authenticated;
