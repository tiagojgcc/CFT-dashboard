// Testes do Dashboard com dados fictícios. Correr na raiz do repositório:
//   node testes/dashboard.js
// Não toca em nada real: sessão, backend e janelas são simulados.
const { abrir, servidor, chromium } = require('./abrir');
const { gerar } = require('./dados-ficticios');
let falhas = 0, total = 0;
const ok = (c, nome, extra) => { total++; if (!c) falhas++; console.log((c ? '  ok    ' : '  FALHA ') + nome + (c || extra === undefined ? '' : '  →  ' + JSON.stringify(extra))); };
const PAINEIS = ['overview', 'jornal', 'list', 'banco', 'comunicacao', 'plano2027', 'financas', 'entregaveis', 'satisfacao', 'historico', 'eliminados'];
const linhas = p => p.locator('#tbody tr[data-id]').count();

(async () => {
  const srv = await servidor(), b = await chromium.launch();
  try {
    console.log('\n1. Nada sai do ecrã nem dos cartões');
    const casos = []; for (const n of [70, 2, 0]) for (const w of [320, 390, 768, 1024, 1101, 1200, 1366, 1920]) casos.push([n, w]);
    const larguras = async ([n, w]) => {
      const p = await abrir(b, srv, { n, fontes: true, viewport: { width: w, height: 850 } });
      const maus = [];
      for (const t of PAINEIS) {
        await p.evaluate(t => showTab(t), t); await p.waitForTimeout(60);
        maus.push(...await p.evaluate(t => {
          const r = [], W = document.documentElement.clientWidth;
          const desliza = e => { for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) { if (/auto|scroll/.test(getComputedStyle(x).overflowX)) return true; } return false; };
          document.querySelectorAll('.appbar *, #panel-' + t + ' *').forEach(e => {
            const q = e.getBoundingClientRect(); if (!q.width || !q.height || e.closest('svg')) return;
            const c = e.closest('.card, .table-wrap, .list-toolbar'), d = c && c !== e ? c.getBoundingClientRect() : null;
            if ((q.right > W + 1 || (d && q.right > d.right + 1)) && !desliza(e)) r.push(t + ' · ' + e.tagName + '.' + e.className);
          });
          return r.slice(0, 3);
        }, t));
      }
      ok(!maus.length && !p.erros.length, `${n} inscrições a ${w}px`, maus.concat(p.erros).slice(0, 5));
      await p.context().close();
    };
    // 4 páginas de cada vez
    await Promise.all([0, 1, 2, 3].map(async () => { while (casos.length) await larguras(casos.shift()); }));

    console.log('\n2. Os números abrem a lista certa');
    const p = await abrir(b, srv, { fontes: true });
    const num = async sel => Number((await p.locator(sel).first().textContent()).replace(/[^\d]/g, ''));
    const emFaltaTopo = await num('.ab-stat--warn .ab-stat-num');
    await p.click('.ab-stat--warn');
    const soma = await p.evaluate(() => getFilteredRows().reduce((t, r) => t + paymentStatus(r).falta, 0));
    ok(emFaltaTopo > 0 && soma === emFaltaTopo, 'Em falta = soma do que falta na lista', [emFaltaTopo, soma]);
    for (const f of ['semcontacto', 'devolver']) {
      await p.evaluate(() => showTab('overview'));
      const linha = p.locator('#actions-mini-body .tf', { has: p.locator(`[data-pag="${f}"]`) });
      const n = Number(await linha.locator('b').first().textContent());
      await linha.locator('button').click();
      ok(n > 0 && n === await linhas(p), `Para fazer · ${f}: ${n} = linhas da lista`, await linhas(p));
    }
    await p.evaluate(() => showTab('overview'));
    const nB = await p.evaluate(() => data.filter(porConfirmarNoBanco).length);
    const lb = p.locator('#actions-mini-body .tf', { hasText: 'no banco' }).first();
    ok(nB > 0 && nB === Number(await lb.locator('b').first().textContent()), 'Para fazer · pagamentos por confirmar no banco', nB);
    await lb.locator('button').click(); ok(await p.locator('#panel-banco.active').count() === 1, 'e abre os Pagamentos');
    const nClubes = await p.locator('.clube-row').count();
    let certos = 0;
    for (let i = 0; i < nClubes; i++) {
      await p.evaluate(() => showTab('overview'));
      const l = p.locator('.clube-row').nth(i), n = Number(await l.locator('.clube-count').textContent());
      await l.click();
      if (n === await p.evaluate(() => getFilteredRows().reduce((t, r) => t + parseSems(r.semana).length, 0))) certos++;
    }
    ok(certos === nClubes && nClubes > 5, 'cada barra de clube abre esse clube', [certos, nClubes]);
    await p.evaluate(() => showTab('overview'));
    const cw = p.locator('.cw-row').last(), ncw = Number(await cw.locator('.cw-counts').textContent());
    await cw.click(); ok(ncw === await linhas(p), 'barra «por semana» filtra clube e semana', [ncw, await linhas(p)]);
    await p.click('.ab-stat--accent'); ok(await linhas(p) === await p.evaluate(() => data.length), 'Atletas únicos limpa os filtros');

    console.log('\n3. Teclado e pesquisa');
    await p.evaluate(() => { document.activeElement.blur(); showTab('overview'); });
    await p.keyboard.press('/'); await p.keyboard.type('goncalo');
    const g = await linhas(p); ok(g > 0 && g < 20 && await p.locator('#panel-list.active').count() === 1, '«/» pesquisa, sem acentos', g);
    await p.keyboard.press('Escape'); ok(await p.inputValue('#search') === '', 'Esc limpa a pesquisa');
    await p.keyboard.type('a/b'); ok(await p.inputValue('#search') === 'a/b', '«/» dentro da pesquisa escreve-se');
    await p.keyboard.press('Escape');
    await p.focus('.side .tab[data-panel="banco"]'); await p.keyboard.press('Enter');
    ok(await p.locator('#panel-banco.active').count() === 1, 'separadores com Enter');

    console.log('\n4. Lista');
    await p.click('.ab-stat--accent');
    const alt = await p.evaluate(() => { const h = [...document.querySelectorAll('#tbody tr')].map(r => r.offsetHeight).sort((a, b) => a - b); return h[h.length >> 1]; });
    ok(alt <= 50, 'altura típica da linha ≤ 50px', alt);
    ok(await p.locator('#panel-list thead th').count() === await p.locator('#tbody tr').first().locator('td').count(), 'cabeçalho e linhas com as mesmas colunas');
    const barras = await p.evaluate(() => data.every(r => { const c = document.querySelector(`tr[data-id="${r.id}"]`).classList, st = paymentStatus(r).st; return c.contains('al-erro') === (st === 'problema') && !(st === 'pago' && (c.contains('al-falta') || c.contains('al-erro'))) && !(st === 'parcial' && c.contains('al-falta') && !restoAVencer()); }));
    ok(barras, 'barra vermelha só em valor errado; quem pagou o sinal não fica marcado antes de junho');
    const id = await p.evaluate(() => data.find(r => r.tipo === 'Interno' && !r.desconto_motivo).id);
    await p.click(`tr[data-id="${id}"] button.desc-tag`);
    await p.selectOption(`tr[data-id="${id}"] .desc-select`, 'irmao'); await p.waitForTimeout(100);
    ok(await p.evaluate(id => __chamadas.some(c => c.action === 'toggleIrmao' && c.id === id && c.valor === true), id), 'etiqueta do desconto abre o menu e grava');
    ok(await p.evaluate(() => fmt(7290).replace(/\s/g, ' ') === '7 290 €' && eur(1059.62).replace(/\s/g, ' ') === '1 059,62 €' && eur(350).replace(/\s/g, ' ') === '350 €'), 'milhares e cêntimos');
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const alvo = await p.evaluate(() => data.find(r => r.telefone && r.email_enc).id);
    await p.evaluate(id => toggleAtletaExpand(id), alvo);
    for (const [i, campo] of [[0, 'email_enc'], [1, 'telefone']]) {
      await p.locator('.email-panel-dest .copiavel').nth(i).click(); await p.waitForTimeout(80);
      ok(await p.evaluate(async ([id, c]) => await navigator.clipboard.readText() === data.find(r => r.id === id)[c], [alvo, campo]), 'copiar ' + campo);
    }

    console.log('\n5. Atualizar sem estragar o que se escreve');
    const antes = await p.evaluate(() => { const i = document.querySelector('#tbody td.pago input'); i.focus(); window.__i = i; const n = __chamadas.filter(c => c.action === 'getAll').length; refreshQuandoLivre(); return n; });
    await p.waitForTimeout(300);
    ok(await p.evaluate(n => __i.isConnected && __chamadas.filter(c => c.action === 'getAll').length === n, antes), 'espera enquanto há um campo aberto');
    await p.evaluate(() => __i.blur()); await p.waitForTimeout(3300);
    ok(await p.evaluate(n => __chamadas.filter(c => c.action === 'getAll').length > n, antes), 'e atualiza depois');
    await p.evaluate(() => { Api.lastUpdate = new Date(Date.now() - 45 * 60000); formatLastUpdate(); });
    ok(/há 45 min/.test(await p.textContent('#live-meta')) && await p.locator('#live-meta.velho').count() === 1, 'sincronização antiga fica laranja');
    ok(/^CFT · \d+ inscrições$/.test(await p.title()), 'título do separador', await p.title());

    console.log('\n6. Recarregar e abrir de novo');
    await p.evaluate(() => irParaLista({ clube: 'Basket Exemplo', pag: 'falta' }));
    const n6 = await linhas(p);
    await p.iniciar(p.dados); await p.waitForTimeout(250);
    ok(await p.locator('#panel-list.active').count() === 1 && await p.inputValue('#filt-clube') === 'Basket Exemplo' && n6 === await linhas(p), 'F5 mantém separador e filtros', [n6, await linhas(p)]);
    const p2 = await abrir(b, srv, { ctx: p.context() });
    ok(await p2.locator('#panel-overview.active').count() === 1 && await p2.inputValue('#filt-clube') === '', 'abrir de novo começa no Hoje, sem filtros');
    await p2.close();

    console.log('\n7. Arquivo 2026');
    let perguntas = 0, aceitar = false;
    p.on('dialog', d => { perguntas++; aceitar ? d.accept() : d.dismiss(); });
    await p.evaluate(() => { selected.add('T1001'); setEdicao('2026'); }); await p.waitForTimeout(300);
    ok(await p.inputValue('#filt-clube') === '' && await p.evaluate(() => selected.size) === 0, 'filtros e seleção de 2027 não passam para 2026');
    const escritas = () => p.evaluate(() => __chamadas.filter(c => c.edicao === '2026' && !['getAll', 'satisfacao_list'].includes(c.action)).length);
    for (const t of PAINEIS) await p.evaluate(t => showTab(t), t);
    ok(perguntas === 0 && await escritas() === 0, 'consultar não pergunta nada nem grava');
    await p.evaluate(() => savePagamento(data[0].id, '999', 1)); await p.waitForTimeout(1300);
    ok(perguntas === 1 && await escritas() === 0 && await p.evaluate(() => data[0].val_pago !== 999), 'recusar não grava e repõe o valor');
    aceitar = true; await p.waitForTimeout(500);
    await p.evaluate(async () => { for (const r of data.slice(0, 5)) await Api.createEmailDraft(r.id, 'x'); });
    ok(perguntas === 2 && await escritas() === 5, 'aceitar pergunta uma só vez por ação', [perguntas, await escritas()]);
    await p.evaluate(() => setEdicao('2027')); await p.waitForTimeout(200);
    await p.evaluate(() => Api.addNota('T1001', 'x')); ok(perguntas === 2, 'em 2027 nunca pergunta');
    ok(!p.erros.length, 'sem erros de JavaScript', p.erros);
    await p.context().close();

    console.log('\n8. Carregamento');
    const c = await abrir(b, srv, { atraso: 700 });
    ok(await c.locator('.espera-blocos').isVisible() && !await c.locator('#panel-overview').isVisible(), 'blocos cinzentos em vez de zeros');
    await c.waitForTimeout(1000); ok(await c.locator('#panel-overview').isVisible() && !await c.locator('#espera').isVisible(), 'desaparecem com os dados');
    await c.context().close();
    const e = await abrir(b, srv, { falhar: true });
    ok(await e.locator('.espera-erro').isVisible() && !await e.locator('#panel-overview').isVisible(), 'falha mostra aviso, não «0 inscrições»');
    await e.evaluate(() => { window.__falhar = false; }); await e.click('.espera-erro button'); await e.waitForTimeout(300);
    ok(await e.locator('#panel-overview').isVisible(), '«Tentar outra vez» recupera');
    ok(await e.evaluate(() => [['2026-11-20', 'em preparação'], ['2026-11-25', 'inscrições abertas'], ['2027-07-10', 'inscrições abertas'], ['2027-07-11', 'a decorrer'], ['2027-07-24', 'a decorrer'], ['2027-07-25', 'terminada']].every(([d, f]) => edFase('2027', new Date(d + 'T12:00:00')) === f)), 'subtítulo segue as datas');
    await e.context().close();

    console.log('\n9. Telemóvel e tarefas');
    const dt = gerar(10, new Date());
    const seed = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'Dashboard.html'), 'utf8').match(/const PLANO_SEED = (\[.*?\]);\n/)[1]);
    dt.tarefas = seed.map((x, i) => ({ id: 'P' + i, criado_em: '2026-11-23T09:06:42Z', titulo: x.t, descricao: JSON.stringify({ prazo: x.p, dono: x.d, nota: x.n }), id_atleta: 'plano', estado: x.f ? 'resolvida' : 'pendente', resolvido_em: x.f ? '2026-11-23T09:06:42Z' : '' }));
    const m = await abrir(b, srv, { dados: dt, fontes: true, viewport: { width: 390, height: 844 }, contexto: { isMobile: true, hasTouch: true } });
    const topo = sel => m.locator(sel).first().evaluate(e => e.getBoundingClientRect().top);
    ok(await topo('#hoje-resumo') < 100 && await topo('#hoje-resumo') < await topo('#actions-mini-card') && await topo('#actions-mini-card') < await topo('.tl-card'), 'abre nas inscrições; tarefas a seguir; datas depois');
    ok((await m.locator('.tl-card').boundingBox()).height < 260, 'linha do tempo não ocupa o ecrã');
    await m.click('.tl-mini .tf-all'); ok(await m.locator('#timeline').isVisible(), '«Ver as datas» mostra a lista'); await m.click('.tl-mini .tf-all');
    ok(await m.evaluate(() => plItems().filter(t => t.auto).length >= 3 && plItems().find(t => /^Abrir inscri/.test(t.titulo)).feito), 'tarefas fecham sozinhas');
    ok(await m.evaluate(() => !__chamadas.some(c => /^tarefa/.test(c.action))), 'e nada é gravado por isso');
    const bt = m.locator('#actions-mini-body .tf-ok').first();
    if (await bt.count()) {
      await bt.dblclick(); await m.waitForTimeout(200);
      ok(await m.evaluate(() => __chamadas.filter(c => /^tarefa/.test(c.action)).map(c => c.action).join()) === 'tarefa_resolve' && await m.locator('#actions-mini-body .tf.feita').count() === 1, 'duplo toque marca uma só vez');
    }
    await m.evaluate(() => { showTab('overview'); window.scrollTo(0, 900); }); await m.click('.tabbar .tab[data-panel="plano2027"]');
    ok(await m.evaluate(() => scrollY) === 0 && await topo('#pl-card') < 250, 'Tarefas abre no topo');
    await m.click('.tabbar .tab[data-panel="list"]'); await m.locator('#tbody tr[data-id] td.clube').first().click();
    ok(await m.locator('#tbody tr.row-expand').count() === 1, 'tocar no cartão abre o atleta');
    await m.evaluate(() => irParaLista({ pag: 'falta' })); ok(/\(1\)/.test(await m.textContent('#btn-filtros')) && await m.locator('#filt-pag').isVisible(), 'filtro ativo fica à vista');
    const criadas = () => m.evaluate(() => __chamadas.filter(c => c.action === 'tarefa_create').length);
    await m.evaluate(() => { setEdicao('2026'); }); await m.waitForTimeout(300); await m.evaluate(() => { setEdicao('2027'); }); await m.waitForTimeout(500);
    ok(await criadas() === 0, 'trocar de edição não duplica tarefas');
    await m.evaluate(() => { showTab('banco'); const v = JSON.parse(sessionStorage.getItem('cft_vista_v1')); v.ts -= 31 * 60000; sessionStorage.setItem('cft_vista_v1', JSON.stringify(v)); });
    await m.iniciar(dt); await m.waitForTimeout(250); ok(await m.locator('#panel-overview.active').count() === 1, 'passados 30 minutos volta a abrir no Hoje');
    ok(!m.erros.length, 'sem erros de JavaScript no telemóvel', m.erros);
    await m.context().close();
  } catch (err) { falhas++; console.log('  FALHA inesperada: ' + err.stack); }
  await b.close(); srv.close();
  console.log(`\n${total - falhas} de ${total} passaram`);
  process.exit(falhas ? 1 : 0);
})();
