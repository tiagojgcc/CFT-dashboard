/**
 * Wrapper para o backend Apps Script (CFT Dashboard).
 *
 * Configurar antes de usar:
 *   window.CFT_CONFIG = { API_URL: '.../exec', CLIENT_ID: '...' }
 *
 * Adapter: backend devolve atletas com campos da aba "Atletas". Aqui mapeamos para
 * o formato que as funções de render existentes esperam (r.nome, r.email_enc, r.tipo, etc.)
 * para minimizar churn no Dashboard.html.
 */
(function () {
  const LEITURA = new Set(['getAll', 'satisfacao_list', 'banco_list', 'banco_listForAtleta']);

  // A resposta serve para a ação inteira: um envio para várias famílias faz muitos
  // pedidos seguidos e não pode perguntar em cada um.
  let respArquivo = { sim: false, ate: 0 };
  function podeAlterarArquivo() {
    if (Date.now() > respArquivo.ate) {
      respArquivo.sim = window.confirm('Estás no ARQUIVO 2026.\n\nIsto mexe nos dados de 2026, não nos de 2027. Continuar mesmo assim?');
    }
    respArquivo.ate = Date.now() + (respArquivo.sim ? 60000 : 1500);
    return respArquivo.sim;
  }

  const Api = {
    lastUpdate: null,
    _cache: null,

    async _call(action, params) {
      if (!window.CFT_CONFIG || !window.CFT_CONFIG.API_URL) {
        throw new Error('CFT_CONFIG.API_URL não configurado');
      }
      if (!Auth.token) throw new Error('Não autenticado');
      // O arquivo 2026 é para consulta: qualquer alteração pede confirmação.
      if (this.edicao() === '2026' && !LEITURA.has(action) && !podeAlterarArquivo()) {
        window.dispatchEvent(new Event('cft-cancelado'));
        throw new Error('cancelado, o arquivo 2026 ficou como estava');
      }
      // Edição ativa (2026 = arquivo, lê a Sheet de 2026; 2027 = atual)
      const body = Object.assign({ action, token: Auth.token, edicao: this.edicao() }, params || {});
      const resp = await fetch(window.CFT_CONFIG.API_URL, {
        method: 'POST',
        // text/plain evita CORS preflight no Apps Script
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        redirect: 'follow'
      });
      const json = await resp.json();
      if (!json.ok) {
        if (/token|authorized/i.test(json.error || '')) {
          Auth.forceLogin();
        }
        throw new Error(json.error || 'erro desconhecido');
      }
      return json.data;
    },

    // Cache separada por edição, para o arquivo 2026 não se misturar com 2027.
    get CACHE_KEY() { return 'cft_dashboard_cache_v3_' + this.edicao(); },

    edicao() {
      let ed = (document.body && document.body.dataset.edicao) || '';
      if (!ed) { try { ed = localStorage.getItem('cft_edicao_v1') || ''; } catch (e) {} }
      return ed === '2026' ? '2026' : '2027';
    },

    async getAll() {
      // A edição e a chave da cache ficam fixadas ANTES do pedido. Se o utilizador
      // trocar de edição enquanto a resposta vem a caminho, esta resposta é da
      // edição antiga: guarda-se na cache dela e não se mostra (senão o arquivo
      // 2026 aparecia com os números de 2027, e vice-versa).
      const ed = this.edicao();
      const key = this.CACHE_KEY;
      const data = await this._call('getAll');
      // Persistir snapshot para load instantâneo na próxima visita
      try {
        const payload = JSON.stringify({ ts: Date.now(), data });
        // localStorage tem limite ~5MB; corta historico/emails se preciso
        if (payload.length < 4_000_000) {
          localStorage.setItem(key, payload);
        }
      } catch (e) { /* quota cheia ou desativado — ignora */ }
      if (this.edicao() !== ed) {
        const err = new Error('Edição mudou durante o pedido');
        err.stale = true;
        throw err;
      }
      this.lastUpdate = new Date(data.lastUpdate);
      this._cache = data;
      return this._unpack(data);
    },

    _unpack(data) {
      return {
        atletas: (data.atletas || []).map(a => this.adapt(a)),
        historico: data.historico || [],
        emails: data.emails || [],
        config: data.config || {},
        clube_counts: data.clube_counts || {},
        counts: data.counts || { inscricoes_ativas: 0, atletas_unicos: 0, vagas_por_semana: {}, total_vagas_ocupadas: 0 },
        banco_files: data.banco_files || [],
        tarefas: data.tarefas || [],
        financas: data.financas || { despesas: [], margemAlvo: 35 },
        lastUpdate: this.lastUpdate
      };
    },

    // Devolve snapshot persistido (ou null). Nunca lança.
    getCachedSync() {
      const data = this._lerCache();
      // Sem cópia desta edição: não deixar ficar em memória os números da outra.
      this._cache = data;
      this.lastUpdate = data && data.lastUpdate ? new Date(data.lastUpdate) : null;
      return data ? this._unpack(data) : null;
    },

    _lerCache() {
      try {
        const raw = localStorage.getItem(this.CACHE_KEY);
        if (!raw) return null;
        const obj = JSON.parse(raw);
        if (!obj || !obj.data) return null;
        // Ignora cache > 24h. O arquivo 2026 já não muda: a cópia serve sempre
        // (é confirmada com a Sheet de 2026 logo a seguir).
        if (this.edicao() !== '2026' && Date.now() - (obj.ts || 0) > 24 * 3600 * 1000) return null;
        return obj.data;
      } catch (e) { return null; }
    },

    clearCache() { try { localStorage.removeItem(this.CACHE_KEY); } catch (e) {} },

    adapt(a) {
      const isExterno = String(a.opcao_inscricao || '').trim().toLowerCase() === 'externo';
      const ymd = a.timestamp_inscricao instanceof Date
        ? a.timestamp_inscricao.toISOString().slice(0, 10)
        : (a.timestamp_inscricao
            ? new Date(a.timestamp_inscricao).toISOString().slice(0, 10)
            : '');
      const sim = v => /^sim/i.test(String(v || '').trim());
      const r = {
        // chaves usadas pelo render legado
        id: a.id_inscricao,
        num: (a.num_inscricao === '' || a.num_inscricao == null) ? null : Number(a.num_inscricao),
        nome: a.atleta || '',
        email_enc: a.email || '',
        clube: a.clube || '',
        tipo: isExterno ? 'Externo' : 'Interno',
        ts: ymd,
        timestamp: a.timestamp_inscricao || '',
        semana: String(a.semanas_atuais || ''),
        val_pago: (a.valor_pago === '' || a.valor_pago === null || a.valor_pago === undefined)
          ? null : Number(a.valor_pago),
        nota: a.notas_internas || '',
        iban: !!(a.iban && String(a.iban).trim()),
        med: sim(a.medicacao),
        doenca: sim(a.doenca),
        alergia: sim(a.alergia_alim) || sim(a.alergia_med),
        // novos campos
        ativo: a.ativo !== false,
        irmao: !!a.irmao_desconto,
        desconto_motivo: a.desconto_motivo || null,
        desconto_outro_motivo: a.desconto_outro_motivo || '',
        eliminado_em: a.eliminado_em || null,
        eliminado_por: a.eliminado_por || '',
        motivo_eliminacao: a.motivo_eliminacao || '',
        valor_confirmado: !!a.valor_confirmado,
        valor_devido_override: (a.valor_devido_override === '' || a.valor_devido_override == null) ? null : Number(a.valor_devido_override),
        bank_confirmed_em: a.bank_confirmed_em || null,
        bank_confirmed_por: a.bank_confirmed_por || '',
        duplicate_warning: !!a.duplicate_warning,
        duplicate_ids: a.duplicate_ids || [],
        comprovativo_url: a.comprovativo_url || '',
        encarregado: a.encarregado || '',
        telefone: a.telefone || '',
        data_nascimento: a.data_nascimento || '',
        semanas_originais: a.semanas_originais || '',
        como_conheceu: a.como_conheceu || '',
        treinador_indicou: a.treinador_indicou || '',
        pricing: a.pricing || null,
        // legacy fallbacks (já não usados — mantidos para evitar undefined)
        custom_total: 0,
        // raw para debug
        _raw: a
      };
      return r;
    },

    updateSemanas(id, novas, motivo) { return this._call('updateSemanas', { id, novas, motivo }); },
    setOpcaoInscricao(id, opcao, motivo) { return this._call('setOpcaoInscricao', { id, opcao, motivo }); },
    tarefa_create(titulo, descricao, atletaId, atletaNome) { return this._call('tarefa_create', { titulo, descricao, atletaId, atletaNome }); },
    tarefa_resolve(id) { return this._call('tarefa_resolve', { id }); },
    tarefa_reopen(id)  { return this._call('tarefa_reopen',  { id }); },
    tarefa_delete(id)  { return this._call('tarefa_delete',  { id }); },
    softDelete(id, motivo)            { return this._call('softDelete',     { id, motivo }); },
    reactivate(id, motivo)            { return this._call('reactivate',     { id, motivo }); },
    updatePagamento(id, valor, confirm) { return this._call('updatePagamento',{ id, valor, confirm: !!confirm }); },
    confirmValor(id, valor)           { return this._call('confirmValor',   { id, valor }); },
    unconfirmValor(id)                { return this._call('unconfirmValor', { id }); },
    setDevidoOverride(id, valor)      { return this._call('setDevidoOverride', { id, valor }); },
    setDescontoOutro(id, motivo)      { return this._call('setDescontoOutro', { id, motivo }); },
    toggleIrmao(id, valor)            { return this._call('toggleIrmao',    { id, valor }); },
    addNota(id, nota)                 { return this._call('addNota',        { id, nota }); },
    logEmail(p)                       { return this._call('logEmail', p); },
    markEmailSent(id)                 { return this._call('markEmailSent',  { id }); },
    createEmailDraft(atletaId, template, overrides)     { return this._call('createEmailDraft',     { atletaId, template, overrides }); },
    createBulkEmailDraft(atletaIds, template, overrides){ return this._call('createBulkEmailDraft', { atletaIds, template, overrides }); },
    readComprovativo(id)              { return this._call('readComprovativo', { id }); },
    readAllPending()                  { return this._call('readAllPending'); },
    markTrabalhoResolved(itemId, atletaId, atletaNome) { return this._call('markTrabalhoResolved', { itemId, atletaId, atletaNome }); },
    unmarkTrabalhoResolved(itemId, atletaId, atletaNome){ return this._call('unmarkTrabalhoResolved', { itemId, atletaId, atletaNome }); },
    banco_processAll()          { return this._call('banco_processAll'); },
    banco_matchAll()            { return this._call('banco_matchAll'); },
    markBankConfirmed(atletaId)   { return this._call('markBankConfirmed',   { atletaId }); },
    unmarkBankConfirmed(atletaId) { return this._call('unmarkBankConfirmed', { atletaId }); },
    banco_delete(movId)         { return this._call('banco_delete',     { movId }); },
    banco_reprocessFile(fileId) { return this._call('banco_reprocessFile', { fileId }); },
    banco_list()                { return this._call('banco_list'); },
    banco_listForAtleta(atletaId) { return this._call('banco_listForAtleta', { atletaId }); },
    banco_confirm(movId, atletaId)   { return this._call('banco_confirm',   { movId, atletaId }); },
    banco_unconfirm(movId)           { return this._call('banco_unconfirm', { movId }); },
    banco_reassign(movId, atletaId)  { return this._call('banco_reassign',  { movId, atletaId }); },
    despesa_add(categoria, descricao, valor, semana) { return this._call('despesa_add', { categoria, descricao, valor, semana }); },
    despesa_delete(id)               { return this._call('despesa_delete', { id }); },
    despesa_import(items)            { return this._call('despesa_import', { items }); },
    fin_setMargem(valor)             { return this._call('fin_setMargem',  { valor }); },
    satisfacao_list()                { return this._call('satisfacao_list'); }
  };

  window.Api = Api;
})();
