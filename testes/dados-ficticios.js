// Dados FICTÍCIOS para testar o Dashboard sem tocar em nada real.
// Os preços e estados vêm do Pricing verdadeiro (apps-script/CFT_All.gs), corrido em memória.
const fs = require('fs'), path = require('path'), vm = require('vm');

function carregarPricing() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'CFT_All.gs'), 'utf8');
  const ctx = vm.createContext({ console });
  vm.runInContext(src + '\n;this.__P = Pricing; Config.get = () => null;', ctx);
  return ctx.__P;
}

const CLUBES = ['Clube Fictício do Norte', 'Associação Desportiva e Recreativa de Vila Imaginária', 'Basket Exemplo', 'Dragões de Teste', 'SC Amostra', 'União "Teste" & Filhos', 'Académico Inventado', 'Sem Clube'];
const NOMES = ['João', 'Gonçalo', 'Inês', 'Maria do Carmo', 'Tomás', 'Conceição', 'Zé', 'Bartolomeu Maximiliano'];
const APELIDOS = ['Exemplo', 'Fictício', 'Amostra da Silva', 'Teste e Vasconcelos de Albuquerque', 'Modelo'];

// n = número de inscrições; hoje = Date de referência
function gerar(n, hoje) {
  const Pricing = carregarPricing();
  const atletas = [], historico = [];
  for (let i = 0; i < n; i++) {
    const ts = new Date(hoje - (i * 11 + 1) * 3600e3 * 3);
    atletas.push({
      id_inscricao: 'T' + (1000 + i), num_inscricao: n - i,
      atleta: `${NOMES[i % 8]} ${APELIDOS[(i * 3) % 5]} ${i}`, email: `familia${i}@exemplo.invalid`,
      clube: CLUBES[i < 14 ? 0 : i < 21 ? 1 : 2 + (i % 6)], encarregado: `Encarregado ${APELIDOS[i % 5]} ${i}`,
      telefone: i % 9 === 4 ? '' : '9100000' + String(i).padStart(2, '0'), iban: i % 7 === 3 ? '' : 'PT50 0000 0000 0000 0000 ' + (10000 + i),
      opcao_inscricao: i % 10 === 6 ? 'Externo' : 'Interno', semanas_atuais: ['1', '2', '1,2', '2'][i % 4],
      timestamp_inscricao: ts.toISOString(), ativo: i % 19 !== 18, irmao_desconto: i % 13 === 5,
      desconto_outro_motivo: i === 24 ? 'parceria com um clube de nome bastante comprido' : '',
      comprovativo_url: i % 5 === 0 ? '' : 'https://example.invalid/comp/' + i,
      data_nascimento: '2012-05-0' + (1 + i % 9), alergia_alim: i % 8 === 2 ? 'Sim' : 'Não',
      valor_devido_override: i === 25 ? 200 : '', eliminado_em: i % 19 === 18 ? ts.toISOString() : '', eliminado_por: i % 19 === 18 ? 'teste' : '',
      motivo_eliminacao: i % 19 === 18 ? 'desistência fictícia' : ''
    });
  }
  const cc = {};
  atletas.filter(a => a.ativo).forEach(a => { cc[a.clube] = (cc[a.clube] || 0) + Pricing.parseSems(a.semanas_atuais).length; });
  atletas.forEach((a, i) => {
    const p = Pricing.calc(a, cc);
    // pago, sinal, nada, valor errado, a mais, nada com comprovativo por ler
    a.valor_pago = [p.prontoTotal, p.prest1, '', 77, p.prontoTotal + 40, p.prontoTotal, p.prest1, ''][i % 8];
    a.valor_confirmado = i % 3 !== 0 && !!a.valor_pago;
    a.bank_confirmed_em = i % 8 === 0 && i % 3 ? hoje.toISOString() : '';
    a.pricing = Pricing.classify(a, a.valor_pago, cc);
    a.desconto_motivo = Pricing.descontoMotivo(a, cc);
    a.duplicate_warning = i === 7;
    if (i % 4 === 0) historico.push({ timestamp: hoje.toISOString(), tipo: 'email_rascunho', id_atleta: a.id_inscricao, atleta: a.atleta, depois: 'semPagamento', motivo: 'Assunto fictício ' + i, utilizador: 'teste' });
  });
  const at = atletas.filter(a => a.ativo);
  const v = { 1: 0, 2: 0 }; at.forEach(a => Pricing.parseSems(a.semanas_atuais).forEach(s => v[s]++));
  return {
    atletas, historico, emails: [], config: {}, clube_counts: cc,
    counts: { atletas_ativos: at.length, atletas_unicos: at.length, inscricoes: v[1] + v[2], vagas_por_semana: v, total_vagas_ocupadas: v[1] + v[2] },
    banco_files: [], tarefas: [], lastUpdate: hoje.toISOString(),
    financas: { margemAlvo: 35, despesas: [{ id: 'd1', categoria: 'Refeições', descricao: 'Despesa fictícia', valor: 1234.5, semana: '1' }] }
  };
}
module.exports = { gerar };
