-- A planilha de contas de casa foi aposentada (2026-12-14): Casa e Gastos do casal nascem no app.
-- O Mateus edita o mês na tela Contas; a Nathalia lança gastos do casal pelo chat.
-- O que a planilha calculava com fórmulas agora é recalculado aqui a cada gravação:
--   Mercado (linha da casa) = soma das compras de mercado, quando houver compras;
--   Custo total = soma das despesas; parte de cada um = custo total × renda dele / renda dos dois;
--   Consolidado: Casa = parte da Nathalia, Cartão = fatura atual do mês anterior, Gastos AAAA = total
--   dos gastos do casal, extras digitados, Pix = soma de tudo.

-- Gastos do casal: identidade própria (para editar sem perder quem lançou), data e lançamento (parcelas juntas).
alter table gastos_casal_item
  add column id uuid not null default gen_random_uuid() unique,
  add column lancamento uuid,
  add column data date,
  add column origem text not null default 'planilha' check (origem in ('planilha', 'app', 'chat')),
  add column criado_por text default lower(auth.jwt() ->> 'email');
create index on gastos_casal_item (lancamento) where lancamento is not null;

-- O total da planilha servia para conferir a leitura; agora os itens mudam pelo app.
update gastos_casal_mes set total_planilha = null;

-- O chat da Nathalia também registra a mudança das despesas (para a semana dela).
create policy "membros registram" on despesas_historico for insert to authenticated with check (eh_membro());

-- A planilha não alimenta mais o banco: o upload e a sincronização apagariam o que nasce no app.
revoke execute on function aplicar_planilha from authenticated, service_role;

-- Metade arredondada (mesma regra do app: Math.round(|c| / 2) com o sinal).
create function interno.metade(c numeric) returns bigint
language sql immutable as $$ select (sign(c) * round(abs(c) / 2))::bigint $$;

-- Total que a Nathalia paga nos gastos do casal do mês (secoesGastosCasal).
create function interno.total_gastos_casal(p_mes competencia) returns bigint
language sql stable security definer set search_path = public as $$
  select case when m.formato = 'antigo'
    then interno.metade(coalesce(sum(i.valor) filter (where i.secao = 'compras'), 0))
       + coalesce(sum(i.valor) filter (where i.secao = 'extra'), 0)
    else interno.metade(coalesce(sum(i.valor) filter (where i.secao = 'compras'), 0))
       + coalesce(sum(i.valor) filter (where i.secao = 'cartao_mateus'), 0)
       - interno.metade(coalesce(sum(i.valor) filter (where i.secao = 'cartao_nathalia'), 0))
    end
  from gastos_casal_mes m left join gastos_casal_item i on i.mes = m.mes
  where m.mes = p_mes
  group by m.formato
$$;

-- Recalcula os campos calculados do mês (ver o cabeçalho). Sem o mês na casa, não faz nada.
create function interno.recalcular_casa(p_mes competencia) returns void
language plpgsql security definer set search_path = public as $$
declare
  c casa_mes;
  v_mercado bigint;
  v_custo bigint;
  v_parte_n bigint;
  v_gastos bigint;
  v_fatura bigint;
  v_rotulo_gastos text := 'Gastos ' || left(p_mes, 4);
  v_pos int;
begin
  select * into c from casa_mes where mes = p_mes for update;
  if not found then return; end if;

  select sum(valor) into v_mercado from casa_mercado where mes = p_mes;
  if v_mercado is not null then
    if exists (select 1 from casa_despesa where mes = p_mes and lower(btrim(descricao)) = 'mercado') then
      update casa_despesa set valor = v_mercado where mes = p_mes and lower(btrim(descricao)) = 'mercado';
    else
      insert into casa_despesa (mes, ordem, descricao, valor)
      select p_mes, coalesce(max(ordem), 0) + 1, 'Mercado', v_mercado from casa_despesa where mes = p_mes;
    end if;
  end if;

  select coalesce(sum(valor), 0) into v_custo from casa_despesa where mes = p_mes;
  if coalesce(c.renda_mateus, 0) + coalesce(c.renda_nathalia, 0) > 0 then
    v_parte_n := round(v_custo::numeric * coalesce(c.renda_nathalia, 0) / (coalesce(c.renda_mateus, 0) + coalesce(c.renda_nathalia, 0)));
  end if;
  update casa_mes set custo_total = v_custo, parte_nathalia = v_parte_n,
    parte_mateus = case when v_parte_n is null then null else v_custo - v_parte_n end, atualizado_em = now()
  where mes = p_mes;

  -- Consolidado: Casa (posição 2), Cartão (3), Gastos AAAA e extras (4 em diante), Pix (última).
  if not exists (select 1 from casa_consolidado where mes = p_mes and chave = 'casa') then
    insert into casa_consolidado (mes, posicao, chave, rotulo, valor) values (p_mes, 2, 'casa', 'Casa', 0);
  end if;
  if not exists (select 1 from casa_consolidado where mes = p_mes and chave = 'cartao') then
    insert into casa_consolidado (mes, posicao, chave, rotulo, valor) values (p_mes, 3, 'cartao', 'Cartão', 0);
  end if;
  update casa_consolidado set valor = coalesce(v_parte_n, 0) where mes = p_mes and chave = 'casa';
  select fatura_atual into v_fatura from resumo_mes
  where mes = to_char(to_date(p_mes || '-01', 'YYYY-MM-DD') - interval '1 month', 'YYYY-MM');
  if v_fatura is not null then
    update casa_consolidado set valor = v_fatura where mes = p_mes and chave = 'cartao';
  end if;

  v_gastos := interno.total_gastos_casal(p_mes);
  if v_gastos is not null then
    if exists (select 1 from casa_consolidado where mes = p_mes and chave = 'extra' and rotulo ~* '^\s*gastos\s*20\d{2}\s*$') then
      update casa_consolidado set valor = v_gastos
      where mes = p_mes and chave = 'extra' and rotulo ~* '^\s*gastos\s*20\d{2}\s*$';
    else
      -- Entra logo depois do Cartão; o que estava dali para baixo desce uma posição.
      update casa_consolidado set posicao = -posicao - 1 where mes = p_mes and posicao >= 4;
      update casa_consolidado set posicao = -posicao where mes = p_mes and posicao < 0;
      insert into casa_consolidado (mes, posicao, chave, rotulo, valor) values (p_mes, 4, 'extra', v_rotulo_gastos, v_gastos);
    end if;
  end if;

  if not exists (select 1 from casa_consolidado where mes = p_mes and chave = 'pix') then
    select coalesce(max(posicao), 3) + 1 into v_pos from casa_consolidado where mes = p_mes;
    insert into casa_consolidado (mes, posicao, chave, rotulo, valor) values (p_mes, v_pos, 'pix', 'Pix', 0);
  end if;
  update casa_consolidado set valor = (
    select coalesce(sum(valor), 0) from casa_consolidado where mes = p_mes and chave <> 'pix'
  ) where mes = p_mes and chave = 'pix';
end $$;

-- Tela Contas (só o Mateus): grava o mês da casa inteiro e recalcula.
-- p_dados: { renda_mateus, renda_nathalia, despesas: [{descricao, valor}], mercado: [{data, valor, local}],
--            extras: [{rotulo, valor}] }  (valores em centavos; Mercado é recalculado se houver compras)
create function salvar_casa_mes(p_mes competencia, p_dados jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  e jsonb;
  i int := 0;
  v_pos int := 4;
  v_rotulo_gastos text := 'Gastos ' || left(p_mes, 4);
begin
  if not eh_mateus() then raise exception 'Só o Mateus edita as contas.'; end if;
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

-- Garante o mês dos gastos do casal (formato das seções, o atual).
create function interno.garantir_gastos_mes(p_mes competencia) returns text
language plpgsql security definer set search_path = public as $$
declare v_formato text;
begin
  insert into gastos_casal_mes (mes, aba, formato) values (p_mes, 'App', 'secoes') on conflict (mes) do nothing;
  select formato into v_formato from gastos_casal_mes where mes = p_mes;
  return v_formato;
end $$;

-- Tela Contas (só o Mateus): grava os gastos do casal do mês. Itens com id mantêm data, origem e lançamento.
-- p_itens: [{id?, secao, descricao, valor}], na ordem da tela.
create function salvar_gastos_casal(p_mes competencia, p_itens jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_formato text;
  e jsonb;
  v_ordem jsonb := '{}';
  v_n int;
  v_antes jsonb;
  antigo gastos_casal_item;
begin
  if not eh_mateus() then raise exception 'Só o Mateus edita as contas.'; end if;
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

-- Chat (os dois): lança um gasto do casal a partir do mês p_mes, uma linha por parcela.
-- Devolve o id do lançamento (para o Desfazer).
create function lancar_gasto_casal(p_mes competencia, p_secao text, p_descricao text, p_total bigint, p_parcelas int)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_lanc uuid := gen_random_uuid();
  v_desc text := left(btrim(coalesce(p_descricao, '')), 70);
  v_base bigint;
  v_mes competencia;
  i int;
begin
  if not eh_membro() then raise exception 'Sem permissão.'; end if;
  if p_mes !~ '^20\d{2}-(0[1-9]|1[0-2])$' then raise exception 'Mês inválido.'; end if;
  if v_desc = '' then raise exception 'Informe a descrição.'; end if;
  if p_secao not in ('compras', 'cartao_mateus', 'cartao_nathalia') then raise exception 'Seção inválida.'; end if;
  if p_total is null or p_total < 1 or p_total > 100000000 then raise exception 'Informe um valor válido.'; end if;
  if p_parcelas is null or p_parcelas < 1 or p_parcelas > 48 or p_total < p_parcelas then
    raise exception 'Número de parcelas inválido.';
  end if;
  v_base := p_total / p_parcelas;
  for i in 0 .. p_parcelas - 1 loop
    v_mes := to_char(to_date(p_mes || '-01', 'YYYY-MM-DD') + make_interval(months => i), 'YYYY-MM');
    if interno.garantir_gastos_mes(v_mes) <> 'secoes' then
      raise exception 'O mês % está no formato antigo da planilha.', v_mes;
    end if;
    insert into gastos_casal_item (mes, secao, ordem, descricao, valor, lancamento, data, origem)
    select v_mes, p_secao, coalesce(max(ordem), 0) + 1,
      v_desc || case when p_parcelas > 1 then format(' (%s/%s)', i + 1, p_parcelas) else '' end,
      case when i = 0 then p_total - v_base * (p_parcelas - 1) else v_base end,
      v_lanc, hoje_sp(), 'chat'
    from gastos_casal_item where mes = v_mes and secao = p_secao;
    perform interno.recalcular_casa(v_mes);
  end loop;
  return v_lanc;
end $$;

-- Desfazer do chat: apaga todas as parcelas do lançamento.
create function excluir_gasto_casal(p_lancamento uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_meses text[];
  v_mes text;
begin
  if not eh_membro() then raise exception 'Sem permissão.'; end if;
  with apagados as (delete from gastos_casal_item where lancamento = p_lancamento returning mes)
  select array_agg(distinct mes) into v_meses from apagados;
  if v_meses is null then raise exception 'Lançamento não encontrado (já foi apagado?).'; end if;
  foreach v_mes in array v_meses loop perform interno.recalcular_casa(v_mes); end loop;
  return array_length(v_meses, 1);
end $$;

-- Tela Contas: casa e gastos do casal do mês numa transação só (gastos primeiro, para a linha Gastos AAAA existir).
create function salvar_contas_mes(p_mes competencia, p_casa jsonb, p_gastos jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform salvar_gastos_casal(p_mes, p_gastos);
  perform salvar_casa_mes(p_mes, p_casa);
end $$;

revoke execute on function interno.metade, interno.total_gastos_casal, interno.recalcular_casa,
  interno.garantir_gastos_mes from public, anon, authenticated;
revoke execute on function salvar_casa_mes, salvar_gastos_casal, salvar_contas_mes, lancar_gasto_casal, excluir_gasto_casal from public, anon;
grant execute on function salvar_casa_mes, salvar_gastos_casal, salvar_contas_mes, lancar_gasto_casal, excluir_gasto_casal to authenticated;
