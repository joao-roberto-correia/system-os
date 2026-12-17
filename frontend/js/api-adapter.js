/* Conversão entre DTOs da API e os modelos legados usados pelos renderizadores V2. */
(function (global) {
  const digits = (v) => String(v ?? '').replace(/\D/g, '');
  const text = (v) => (typeof v === 'string' ? v.trim() : '');

  function maskDoc(numero) {
    const d = digits(numero);
    if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    return d;
  }

  function enderecoFlat(endereco) {
    const e = endereco || {};
    return {
      cep: digits(e.cep), logradouro: e.logradouro || '', numero: e.numero || '',
      complemento: e.complemento || '', bairro: e.bairro || '', cidade: e.cidade || '',
      uf: e.uf || '',
    };
  }

  function autorNome(autor, fallback = null) {
    return autor ? (autor.nome || fallback) : fallback;
  }

  function clienteFromApi(c) {
    const end = enderecoFlat(c.endereco);
    const statusBruto = c.status ?? c.situacao ?? (c.ativo === true ? 'Ativo' : c.ativo === false ? 'Inativo' : null);
    const status = String(statusBruto || 'Ativo').trim().toLowerCase() === 'inativo' ? 'Inativo' : 'Ativo';
    return {
      id: c.id, nome: c.nome, tipo: c.tipoCliente,
      doc: maskDoc(c.documento?.numero), docDigitos: c.documento?.numero || '',
      docTipo: c.documento?.tipo,
      fantasia: c.nomeFantasia || '', inscricao: c.inscricaoEstadual || '',
      municipal: c.inscricaoMunicipal || '', nascimento: c.dataNascimento || '',
      telefone: digits(c.telefone), telefone2: digits(c.telefoneAdicional),
      email: c.email || '', ...end,
      obs: c.observacoes || '', status,
      cadastro: c.criadoEm, atualizacao: c.atualizadoEm,
      atualizadoPor: autorNome(c.autoria?.atualizadoPor),
      criadoPor: autorNome(c.autoria?.criadoPor),
      autoria: c.autoria, etag: null,
    };
  }

  function funcionarioFromApi(f) {
    const end = enderecoFlat(f.endereco);
    return {
      id: f.id, nome: f.nome, doc: maskDoc(f.documento?.numero),
      docDigitos: f.documento?.numero || '', docTipo: f.documento?.tipo,
      nascimento: f.dataNascimento || '', cargo: f.cargo, nivel: f.nivel,
      telefone: digits(f.telefone), telefone2: digits(f.telefoneAdicional),
      email: f.email || '', ...end,
      status: f.status, login: f.login || '',
      exigirTrocaSenha: Boolean(f.exigirTrocaSenha),
      cadastro: f.criadoEm, atualizacao: f.atualizadoEm,
      atualizadoPor: autorNome(f.autoria?.atualizadoPor),
      criadoPor: autorNome(f.autoria?.criadoPor),
      autoria: f.autoria, etag: null,
    };
  }

  function itemFromApi(i) {
    return {
      id: i.id, tipo: i.tipo, desc: i.descricao, descricao: i.descricao,
      q: Number(i.quantidade), quantidade: Number(i.quantidade),
      centavos: Number(i.valorUnitarioCentavos),
      valorUnitarioCentavos: Number(i.valorUnitarioCentavos),
      subtotalCentavos: Number(i.subtotalCentavos),
    };
  }

  function osResumoFromApi(o) {
    return {
      id: o.id, codigo: o.codigo, abertura: o.dataAbertura,
      cliente: o.cliente?.id, clienteNome: o.cliente?.nome,
      funcionario: o.responsavel?.id, funcionarioNome: o.responsavel?.nome,
      titulo: o.titulo, prioridade: o.prioridade, status: o.status,
      etapa: Number(o.etapa), arquivada: Boolean(o.arquivada),
      arquivadaEm: o.arquivadaEm || null,
      resumoFinanceiro: o.resumoFinanceiro || null,
    };
  }

  function osDetalheFromApi(o) {
    const eq = o.equipamento || {};
    const budget = o.orcamento ? {
      id: o.orcamento.id,
      status: o.orcamento.status,
      observacoes: o.orcamento.observacoes || '',
      itens: (o.orcamento.itens || []).map(itemFromApi),
      data_criacao: o.orcamento.dataCriacao,
      data_decisao: o.orcamento.dataDecisao,
      motivo_reprovacao: o.orcamento.motivoReprovacao || '',
      usuario_decisao: autorNome(o.orcamento.registradaPor),
      registradaPor: o.orcamento.registradaPor,
      atualizado: o.orcamento.atualizadoEm,
    } : null;
    const fin = o.finalizacao ? {
      id: o.finalizacao.id,
      estado: o.finalizacao.estado,
      resultado: o.finalizacao.resultado,
      itens: (o.finalizacao.itens || []).map(itemFromApi),
      solucao: o.finalizacao.solucaoAplicada || '',
      consideracoes: o.finalizacao.consideracoes || '',
      justificativa: o.finalizacao.justificativaAcrescimo || '',
      autorizado: Boolean(o.finalizacao.autorizacaoAdicional),
      autorizacaoAdicional: o.finalizacao.autorizacaoAdicional || null,
      autor_autorizacao: autorNome(o.finalizacao.autorizacaoAdicional?.registradaPor),
      data_autorizacao: o.finalizacao.autorizacaoAdicional?.data || null,
      data_finalizacao: o.finalizacao.dataFinalizacao,
      atualizado: o.finalizacao.atualizadoEm,
      autor: autorNome(o.finalizacao.atualizadoPor),
    } : null;
    const diag = o.diagnostico ? {
      id: o.diagnostico.id,
      descricao: o.diagnostico.descricao,
      solucao_proposta: o.diagnostico.solucaoProposta || '',
      data_diagnostico: o.diagnostico.dataDiagnostico,
      diagnostico_atualizado: o.diagnostico.atualizadoEm,
      atualizadoPor: autorNome(o.diagnostico.atualizadoPor),
    } : null;
    return {
      ...osResumoFromApi(o),
      tipo: eq.tipo || '', marca: eq.marca || '', modelo: eq.modelo || '',
      serie: eq.serie || '', conservacao: eq.conservacao || '', secao: '',
      problema: o.problema || '', obs: o.observacoes || '',
      descricao_problema: o.problema || '',
      diagnostico: diag?.descricao || '',
      solucao_proposta: diag?.solucao_proposta || '',
      data_diagnostico: diag?.data_diagnostico || null,
      diagnostico_atualizado: diag?.diagnostico_atualizado || null,
      diagnostico_atualizadoPor: diag?.atualizadoPor || null,
      orcamento: budget,
      aprovado: budget?.status === 'Aprovado',
      finalizacao: fin,
      solucao: fin?.solucao || '',
      permissoes: o.permissoes || {},
      eventos: (o.eventos || []).map(eventoFromApi),
      resumoFinanceiro: o.resumoFinanceiro || null,
    };
  }

  function eventoFromApi(e) {
    return {
      id: e.id, data: e.dataHora, dataHora: e.dataHora,
      tipoEvento: e.tipoEvento, descricao: e.descricao,
      usuario: autorNome(e.autor, 'Não identificado'),
      autor: e.autor, vinculos: {
        ordemServicoId: e.ordemServicoId, clienteId: e.clienteId,
        funcionarioId: e.funcionarioId,
      },
    };
  }

  function optional(v, digitsOnly = false) {
    let value = text(v);
    if (digitsOnly) value = digits(value);
    return value ? value : null;
  }

  function enderecoPayload(v, prefix = '') {
    const get = (k) => v[prefix + k] ?? v[k] ?? '';
    return {
      cep: digits(get('cep')),
      logradouro: text(get('logradouro')),
      numero: text(get('numero')),
      complemento: optional(get('complemento')),
      bairro: text(get('bairro')),
      cidade: text(get('cidade')),
      uf: text(get('uf')).toUpperCase(),
    };
  }

  function clientePayload(v) {
    return {
      tipoCliente: v.tipo,
      nome: text(v.nome),
      documento: {
        tipo: v.tipo === 'Pessoa Jurídica' ? 'CNPJ' : 'CPF',
        numero: digits(v.doc),
      },
      nomeFantasia: optional(v.fantasia),
      inscricaoEstadual: optional(v.inscricao),
      inscricaoMunicipal: optional(v.municipal),
      dataNascimento: optional(v.nascimento),
      telefone: digits(v.telefone),
      telefoneAdicional: optional(v.telefone2, true),
      email: optional(v.email),
      endereco: enderecoPayload(v),
      observacoes: optional(v.obs),
    };
  }

  function funcionarioPayload(v, { criacao = false } = {}) {
    const doc = digits(v.doc);
    const payload = {
      nome: text(v.nome),
      documento: { tipo: doc.length === 14 ? 'CNPJ' : 'CPF', numero: doc },
      dataNascimento: optional(v.nascimento),
      cargo: text(v.cargo),
      telefone: optional(v.telefone, true),
      telefoneAdicional: optional(v.telefone2, true),
      email: optional(v.email),
      endereco: enderecoPayload(v),
    };
    if (criacao) {
      payload.acesso = { login: text(v.login).toLowerCase(), senhaInicial: v.senha || '' };
    }
    return payload;
  }

  function equipamentoPayload(v) {
    return {
      tipo: text(v.tipo), marca: optional(v.marca), modelo: optional(v.modelo),
      serie: optional(v.serie), conservacao: text(v.conservacao),
    };
  }

  function osPayload(v, { criacao = false } = {}) {
    const payload = {
      titulo: text(v.titulo),
      prioridade: v.prioridade,
      problema: text(v.problema),
      observacoes: optional(v.obs),
      equipamento: equipamentoPayload(v),
    };
    if (criacao) {
      payload.clienteId = Number(v.cliente);
      if (v.funcionario) payload.responsavelId = Number(v.funcionario);
    }
    return payload;
  }

  function diagnosticoPayload(v) {
    return { descricao: text(v.diagnostico), solucaoProposta: optional(v.solucao_proposta) };
  }

  function itensPayload(itens) {
    return (itens || []).map((i) => ({
      tipo: i.tipo, descricao: text(i.desc ?? i.descricao),
      quantidade: Number(i.q ?? i.quantidade),
      valorUnitarioCentavos: Number(i.centavos ?? i.valorUnitarioCentavos),
    }));
  }

  function orcamentoPayload(v, itens) {
    return { observacoes: optional(v.observacoes ?? v['budget-obs'] ?? ''), itens: itensPayload(itens) };
  }

  function finalizacaoPayload(v, itens) {
    return {
      itens: itensPayload(itens),
      solucaoAplicada: optional(v.solucao),
      consideracoes: optional(v.consideracoes),
      justificativaAcrescimo: optional(v.justificativa),
    };
  }

  const SystemOSAdapter = {
    clienteFromApi, funcionarioFromApi, osResumoFromApi, osDetalheFromApi,
    eventoFromApi, itemFromApi, clientePayload, funcionarioPayload,
    osPayload, diagnosticoPayload, orcamentoPayload, finalizacaoPayload,
    itensPayload, digits, maskDoc,
  };
  global.SystemOSAdapter = SystemOSAdapter;
})(typeof window !== 'undefined' ? window : globalThis);
