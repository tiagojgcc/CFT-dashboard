// Abre o Dashboard num browser com sessão e backend simulados. Nenhum pedido sai para fora.
const path = require('path'), http = require('http'), fs = require('fs');
const { chromium } = require('playwright');
const { gerar } = require('./dados-ficticios');
const RAIZ = path.join(__dirname, '..');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };

function servidor() {
  return new Promise(res => {
    const s = http.createServer((q, r) => {
      const f = path.join(RAIZ, decodeURIComponent(q.url.split('?')[0]));
      if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
    }).listen(0, () => res(s));
  });
}

// opcoes: { n, hoje, viewport, contexto, atraso, entrar, fontes, dados, falhar }
async function abrir(browser, srv, opcoes = {}) {
  const hoje = opcoes.hoje || new Date();
  const ctx = opcoes.ctx || await browser.newContext({ viewport: opcoes.viewport || { width: 1366, height: 850 }, ...(opcoes.contexto || {}) });
  const base = 'http://localhost:' + srv.address().port;
  await ctx.route('**/*', r => r.request().url().startsWith(base) || (opcoes.fontes && /^https:\/\/fonts\./.test(r.request().url())) ? r.continue() : r.abort());
  const p = await ctx.newPage();
  p.erros = [];
  p.on('pageerror', e => p.erros.push(e.message));
  p.iniciar = async (dados) => {
    await p.goto(base + '/Dashboard.html', { waitUntil: 'domcontentloaded' });
  await p.evaluate(([dados, atraso, entrar, falhar]) => {
    window.__falhar = falhar;
    window.__chamadas = [];
    window.google = { accounts: { id: { initialize() {}, renderButton() {}, prompt() {} } } };
    window.__dados = dados;
    // Só o transporte é simulado: a proteção do arquivo 2026 e o resto do api.js correm a sério.
    window.fetch = async (u, o) => {
      if (!o || !o.body) return new Response('{"edicoes":[]}');
      const b = JSON.parse(o.body); window.__chamadas.push(b);
      if (atraso) await new Promise(r => setTimeout(r, atraso));
      if (window.__falhar) return new Response(JSON.stringify({ ok: false, error: 'falha simulada' }));
      return new Response(JSON.stringify({ ok: true, data: b.action === 'getAll' ? window.__dados : b.action === 'satisfacao_list' ? (window.__satisfacao || []) : /^banco_list/.test(b.action) ? [] : {} }));
    };
    window.__abertas = [];
    window.open = (u) => { const o = { u: u || '', html: '' }; window.__abertas.push(o); return { document: { open() {}, write(h) { o.html += h; }, close() {} }, focus() {}, print() {}, close() {} }; };
    if (entrar !== false) { Auth.token = 'teste'; Auth.email = 'teste@exemplo.invalid'; Auth._hideOverlay(); Auth._emit(); }
  }, [dados, opcoes.atraso || 0, opcoes.entrar, !!opcoes.falhar]);
  };
  p.dados = opcoes.dados || gerar(opcoes.n === undefined ? 70 : opcoes.n, hoje);
  await p.iniciar(p.dados);
  if (!opcoes.atraso) await p.waitForTimeout(250);
  return p;
}
module.exports = { abrir, servidor, chromium };
