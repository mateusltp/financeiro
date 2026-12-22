-- Tela Contas: a data da compra de cada gasto do casal passa a poder ser editada. p_itens: [{id?, secao, descricao, valor, data?}].
-- Sem data no item, vale a que o item já tinha (ou o dia de hoje, se for novo). Pode rodar de novo sem erro.

create or replace function salvar_gastos_casal(p_mes competencia, p_itens jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_formato text;
  e jsonb;
  v_ordem jsonb := '{}';
  v_n int;
  v_antes jsonb;
  antigo gastos_casal_item;
  v_data date;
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
    v_data := coalesce(nullif(e ->> 'data', '')::date, antigo.data, hoje_sp());
    insert into gastos_casal_item (mes, secao, ordem, descricao, valor, id, lancamento, data, origem, criado_por)
    values (p_mes, e ->> 'secao', v_n, left(btrim(e ->> 'descricao'), 80), coalesce((e ->> 'valor')::bigint, 0),
      coalesce(antigo.id, gen_random_uuid()), antigo.lancamento, v_data,
      coalesce(antigo.origem, 'app'), coalesce(antigo.criado_por, lower(auth.jwt() ->> 'email')));
  end loop;

  perform interno.recalcular_casa(p_mes);
end $$;

notify pgrst, 'reload schema';
