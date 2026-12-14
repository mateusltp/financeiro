-- Tela Contas aberta para os dois, por enquanto (2026-12-14): a Nathalia também edita o mês e importa prints.
-- Para voltar a ser só do Mateus, basta trocar eh_membro() por eh_mateus() em interno.pode_editar_contas
-- (e as checagens de papel na tela: contas/page.tsx, api/print/route.ts e o menu).

create or replace function interno.pode_editar_contas() returns boolean
language sql stable security definer set search_path = public as $$ select eh_membro() $$;
revoke execute on function interno.pode_editar_contas from public, anon, authenticated;

create or replace function salvar_casa_mes(p_mes competencia, p_dados jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  e jsonb;
  i int := 0;
  v_pos int := 4;
  v_rotulo_gastos text := 'Gastos ' || left(p_mes, 4);
begin
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
  if p_mes !~ '^20\d{2}-(0[1-9]|1[0-2])$' then raise exception 'Mês inválido.'; end if;

  insert into casa_mes (mes, renda_mateus, renda_nathalia)
  values (p_mes, (p_dados ->> 'renda_mateus')::bigint, (p_dados ->> 'renda_nathalia')::bigint)
  on conflict (mes) do update set renda_mateus = excluded.renda_mateus, renda_nathalia = excluded.renda_nathalia;

  delete from casa_despesa where mes = p_mes;
  for e in select * from jsonb_array_elements(coalesce(p_dados -> 'despesas', '[]')) loop
    if btrim(coalesce(e ->> 'descricao', '')) = '' then raise exception 'Despesa sem descrição.'; end if;
    i := i + 1;
    insert into casa_despesa (mes, ordem, descricao, valor)
    values (p_mes, i, left(btrim(e ->> 'descricao'), 80), coalesce((e ->> 'valor')::bigint, 0));
  end loop;

  delete from casa_mercado where mes = p_mes;
  i := 0;
  for e in select * from jsonb_array_elements(coalesce(p_dados -> 'mercado', '[]')) loop
    i := i + 1;
    insert into casa_mercado (mes, ordem, data, valor, local)
    values (p_mes, i, nullif(e ->> 'data', '')::date, coalesce((e ->> 'valor')::bigint, 0),
      nullif(left(btrim(coalesce(e ->> 'local', '')), 80), ''));
  end loop;

  -- Consolidado: Casa, Cartão e Gastos AAAA são recalculados; os extras vêm da tela.
  delete from casa_consolidado where mes = p_mes;
  insert into casa_consolidado (mes, posicao, chave, rotulo, valor) values
    (p_mes, 2, 'casa', 'Casa', 0), (p_mes, 3, 'cartao', 'Cartão', 0);
  if exists (select 1 from gastos_casal_mes where mes = p_mes) then
    insert into casa_consolidado (mes, posicao, chave, rotulo, valor) values (p_mes, v_pos, 'extra', v_rotulo_gastos, 0);
    v_pos := v_pos + 1;
  end if;
  for e in select * from jsonb_array_elements(coalesce(p_dados -> 'extras', '[]')) loop
    if btrim(coalesce(e ->> 'rotulo', '')) = '' then raise exception 'Extra sem nome.'; end if;
    if btrim(e ->> 'rotulo') ~* '^gastos\s*20\d{2}$' or lower(btrim(e ->> 'rotulo')) in ('pix', 'casa', 'cartão', 'cartao') then
      raise exception 'O extra "%" é calculado pelo app; use outro nome.', btrim(e ->> 'rotulo');
    end if;
    insert into casa_consolidado (mes, posicao, chave, rotulo, valor)
    values (p_mes, v_pos, 'extra', left(btrim(e ->> 'rotulo'), 60), coalesce((e ->> 'valor')::bigint, 0));
    v_pos := v_pos + 1;
  end loop;
  insert into casa_consolidado (mes, posicao, chave, rotulo, valor) values (p_mes, v_pos, 'pix', 'Pix', 0);

  perform interno.recalcular_casa(p_mes);
end $$;

create or replace function salvar_gastos_casal(p_mes competencia, p_itens jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_formato text;
  e jsonb;
  v_ordem jsonb := '{}';
  v_n int;
  v_antes jsonb;
  antigo gastos_casal_item;
begin
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
  if p_mes !~ '^20\d{2}-(0[1-9]|1[0-2])$' then raise exception 'Mês inválido.'; end if;
  v_formato := interno.garantir_gastos_mes(p_mes);

  -- Itens de antes, por id, para manter data, origem e lançamento de quem continua.
  select coalesce(jsonb_object_agg(g.id, to_jsonb(g)), '{}') into v_antes from gastos_casal_item g where mes = p_mes;
  delete from gastos_casal_item where mes = p_mes;

  for e in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    if btrim(coalesce(e ->> 'descricao', '')) = '' then raise exception 'Gasto sem descrição.'; end if;
    if (v_formato = 'secoes' and e ->> 'secao' not in ('compras', 'cartao_mateus', 'cartao_nathalia'))
      or (v_formato = 'antigo' and e ->> 'secao' not in ('compras', 'extra')) then
      raise exception 'Seção inválida: %.', e ->> 'secao';
    end if;
    v_n := coalesce((v_ordem ->> (e ->> 'secao'))::int, 0) + 1;
    v_ordem := v_ordem || jsonb_build_object(e ->> 'secao', v_n);
    antigo := jsonb_populate_record(null::gastos_casal_item, v_antes -> coalesce(e ->> 'id', ''));
    insert into gastos_casal_item (mes, secao, ordem, descricao, valor, id, lancamento, data, origem, criado_por)
    values (p_mes, e ->> 'secao', v_n, left(btrim(e ->> 'descricao'), 80), coalesce((e ->> 'valor')::bigint, 0),
      coalesce(antigo.id, gen_random_uuid()), antigo.lancamento, coalesce(antigo.data, hoje_sp()),
      coalesce(antigo.origem, 'app'), coalesce(antigo.criado_por, lower(auth.jwt() ->> 'email')));
  end loop;

  perform interno.recalcular_casa(p_mes);
end $$;

create or replace function importar_print(p_mes competencia, p_cartao text, p_itens jsonb)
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
  if not interno.pode_editar_contas() then raise exception 'Sem permissão para editar as contas.'; end if;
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
