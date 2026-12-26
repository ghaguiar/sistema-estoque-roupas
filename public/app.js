'use strict';
// Tela em JavaScript puro. A tela só sugere: quem confere regra é o servidor.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reais = (centavos) => centavos === null || centavos === undefined ? 'sem preço'
  : (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const paraCentavos = (v) => {
  const n = Number(String(v).replace(/\./g, '').replace(',', '.'));
  return v === '' || Number.isNaN(n) ? null : Math.round(n * 100);
};
let usuario = null;
let primeiroAcesso = false;

async function api(caminho, opcoes = {}) {
  let resposta;
  try {
    resposta = await fetch(caminho, { headers: { 'Content-Type': 'application/json' }, ...opcoes });
  } catch {
    throw new Error('Não consegui conectar agora. Confere tua internet e tenta de novo.');
  }
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.erro || 'Deu um erro aqui do nosso lado. Tenta de novo em instantes.');
  return dados;
}
function mostrarErro(id, mensagem) { const el = $(id); el.textContent = mensagem || ''; el.hidden = !mensagem; }

async function iniciar() {
  try {
    const s = await api('/api/sessao');
    usuario = s.usuario; abrirSistema();
  } catch {
    const status = await api('/api/status').catch(() => ({ precisaPrimeiroAcesso: false }));
    primeiroAcesso = status.precisaPrimeiroAcesso;
    $('campo-nome').hidden = !primeiroAcesso;
    $('login-subtitulo').textContent = primeiroAcesso
      ? 'Primeiro acesso: cria a conta do dono.' : 'Entra com teu login e senha.';
    $('login-botao').textContent = primeiroAcesso ? 'Criar conta do dono' : 'Entrar';
    $('tela-login').hidden = false;
  }
}
$('form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  mostrarErro('login-erro', '');
  const login = $('login-login').value.trim();
  const senha = $('login-senha').value;
  try {
    if (!primeiroAcesso && (!login || !senha)) throw new Error('Preencha o login e a senha para entrar.');
    const dados = await api(primeiroAcesso ? '/api/primeiro-acesso' : '/api/entrar', {
      method: 'POST',
      body: JSON.stringify({ nome: $('login-nome').value.trim(), login, senha }),
    });
    usuario = dados.usuario;
    $('tela-login').hidden = true;
    abrirSistema();
  } catch (err) {
    mostrarErro('login-erro', err.message); // caixinha vermelha acima do botão
    $('login-senha').value = ''; // login mantido, só a senha limpa
  }
});
$('sair').addEventListener('click', async () => { await api('/api/sair', { method: 'POST' }).catch(() => {}); location.reload(); });

function abrirSistema() {
  $('tela-sistema').hidden = false;
  $('quem').textContent = `${usuario.nome} (${usuario.tipo === 'dono' ? 'Dono' : 'Funcionário'})`;
  $('aba-usuarios').hidden = usuario.tipo !== 'dono';
  $('opcao-desativadas').hidden = usuario.tipo !== 'dono';
  carregarPecas();
}
document.querySelectorAll('.aba').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.aba').forEach((x) => x.classList.toggle('ativa', x === b));
  for (const aba of ['pecas', 'historico', 'usuarios']) $(`aba-${aba}`).hidden = aba !== b.dataset.aba;
  if (b.dataset.aba === 'historico') carregarHistorico();
  if (b.dataset.aba === 'usuarios') carregarUsuarios();
}));

function preencherOpcoes(id, valores, rotulo) {
  const sel = $(id); const atual = sel.value;
  sel.innerHTML = `<option value="">${rotulo}</option>` + valores.map((v) => `<option>${esc(v)}</option>`).join('');
  sel.value = valores.includes(atual) ? atual : '';
}
async function carregarPecas() {
  const q = new URLSearchParams({
    busca: $('f-busca').value, categoria: $('f-categoria').value, tamanho: $('f-tamanho').value,
    cor: $('f-cor').value, estoque: $('f-estoque').value, ordem: $('f-ordem').value,
  });
  try {
    const d = await api(`/api/pecas?${q}`);
    mostrarErro('aviso', '');
    $('resumo').innerHTML = `<div><strong>${d.resumo.total}</strong> peças ativas</div>
      <div><strong>${d.resumo.baixo}</strong> em estoque baixo</div>
      <div><strong>${d.resumo.zerado}</strong> com estoque zerado</div>`;
    preencherOpcoes('f-categoria', d.opcoesFiltro.categorias, 'Categoria: todas');
    preencherOpcoes('f-tamanho', d.opcoesFiltro.tamanhos, 'Tamanho: todos');
    preencherOpcoes('f-cor', d.opcoesFiltro.cores, 'Cor: todas');
    $('contador').textContent = `${d.total} peça(s) encontrada(s).`;
    $('lista-pecas').innerHTML = d.pecas.length ? d.pecas.map((p) => `
      <article class="peca">
        <h3>${esc(p.nome)}${p.situacao === 'baixo' ? '<span class="selo baixo">ESTOQUE BAIXO</span>' : ''}
        ${p.situacao === 'zerado' ? '<span class="selo zerado">ESTOQUE ZERADO</span>' : ''}</h3>
        <div class="meta">${esc([p.categoria, p.tamanho, p.cor, p.codigo && `código ${p.codigo}`].filter(Boolean).join(' · '))}</div>
        <div>Quantidade: <strong>${p.quantidade}</strong> (mínimo ${p.estoqueMinimo}) · Preço: ${reais(p.precoCentavos)}
        ${usuario.tipo === 'dono' ? `· Custo: ${reais(p.custoCentavos)}` : ''}</div>
        ${p.descricao ? `<div class="meta">${esc(p.descricao)}</div>` : ''}
        <div class="acoes">
          ${p.ativa ? `<button type="button" class="secundario" data-acao="entrada" data-id="${p.id}">Entrada</button>
          <button type="button" class="secundario" data-acao="saida" data-id="${p.id}">Saída</button>` : ''}
          <button type="button" class="secundario" data-acao="editar" data-id="${p.id}">Editar</button>
          <button type="button" class="secundario" data-acao="duplicar" data-id="${p.id}">Duplicar</button>
          ${usuario.tipo === 'dono' && p.ativa ? `<button type="button" class="secundario" data-acao="ajuste" data-id="${p.id}">Ajustar</button>
          <button type="button" class="secundario" data-acao="desativar" data-id="${p.id}">Desativar</button>` : ''}
          ${usuario.tipo === 'dono' && !p.ativa ? `<button type="button" class="secundario" data-acao="reativar" data-id="${p.id}">Reativar</button>` : ''}
        </div>
      </article>`).join('')
      : '<p>Nenhuma peça encontrada com esses filtros.</p>';
    window._pecas = d.pecas;
  } catch (err) { mostrarErro('aviso', err.message); }
}
for (const id of ['f-busca', 'f-categoria', 'f-tamanho', 'f-cor', 'f-estoque', 'f-ordem']) {
  $(id).addEventListener('input', carregarPecas);
}
$('limpar-filtros').addEventListener('click', () => {
  for (const id of ['f-busca', 'f-categoria', 'f-tamanho', 'f-cor']) $(id).value = '';
  $('f-estoque').value = 'tudo'; $('f-ordem').value = 'nome'; carregarPecas();
});

// Diálogo genérico de formulário.
let aoSalvar = null;
function abrirDialogo(titulo, camposHtml, salvar) {
  $('dialogo-titulo').textContent = titulo;
  $('dialogo-campos').innerHTML = camposHtml;
  mostrarErro('dialogo-erro', '');
  aoSalvar = salvar;
  $('dialogo').showModal();
}
$('dialogo-cancelar').addEventListener('click', () => $('dialogo').close());
$('form-dialogo').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { await aoSalvar(); $('dialogo').close(); }
  catch (err) { mostrarErro('dialogo-erro', err.message); }
});
const campo = (id, rotulo, valor = '', tipo = 'text') =>
  `<label>${rotulo}<input id="d-${id}" type="${tipo}" value="${esc(valor)}"></label>`;
const valor = (id) => $(`d-${id}`).value.trim();

function formularioPeca(titulo, p, duplicando) {
  const dono = usuario.tipo === 'dono';
  abrirDialogo(titulo, `
    ${duplicando && p.codigo ? '<p class="meta">O código vem em branco porque código não pode repetir outra peça.</p>' : ''}
    ${campo('nome', 'Nome', p.nome)}${campo('categoria', 'Categoria', p.categoria)}
    ${campo('tamanho', 'Tamanho', p.tamanho)}${campo('cor', 'Cor', p.cor)}
    ${campo('codigo', 'Código (opcional)', duplicando ? '' : p.codigo || '')}
    ${dono ? campo('preco', 'Preço de venda (R$)', p.precoCentavos == null ? '' : (p.precoCentavos / 100).toFixed(2).replace('.', ','))
           + campo('custo', 'Custo (R$, só dono)', p.custoCentavos == null ? '' : (p.custoCentavos / 100).toFixed(2).replace('.', ',')) : ''}
    ${p.id && !duplicando ? '' : campo('quantidade', 'Quantidade em estoque', duplicando ? 0 : p.quantidade ?? 0, 'number')}
    ${campo('estoqueMinimo', 'Estoque mínimo', p.estoqueMinimo ?? 0, 'number')}
    <label>Descrição<textarea id="d-descricao">${esc(p.descricao || '')}</textarea></label>`,
  async () => {
    const corpo = {
      nome: valor('nome'), categoria: valor('categoria'), tamanho: valor('tamanho'), cor: valor('cor'),
      codigo: valor('codigo'), estoqueMinimo: Number(valor('estoqueMinimo') || 0),
      descricao: $('d-descricao').value.trim(),
    };
    if (dono) { corpo.precoCentavos = paraCentavos(valor('preco')); corpo.custoCentavos = paraCentavos(valor('custo')); }
    if (!p.id || duplicando) corpo.quantidade = Number(valor('quantidade') || 0);
    await api(p.id && !duplicando ? `/api/pecas/${p.id}` : '/api/pecas', {
      method: p.id && !duplicando ? 'PUT' : 'POST', body: JSON.stringify(corpo),
    });
    carregarPecas();
  });
}
$('nova-peca').addEventListener('click', () => formularioPeca('Nova peça', {}, false));

$('lista-pecas').addEventListener('click', async (e) => {
  const botao = e.target.closest('button[data-acao]');
  if (!botao) return;
  const p = (window._pecas || []).find((x) => x.id === Number(botao.dataset.id));
  if (!p) return;
  const acao = botao.dataset.acao;
  try {
    if (acao === 'editar') formularioPeca('Editar peça', p, false);
    if (acao === 'duplicar') formularioPeca('Duplicar peça', p, true);
    if (acao === 'desativar' || acao === 'reativar') {
      await api(`/api/pecas/${p.id}/${acao}`, { method: 'POST', body: '{}' }); carregarPecas();
    }
    if (acao === 'entrada' || acao === 'saida') {
      abrirDialogo(`${acao === 'entrada' ? 'Entrada' : 'Saída'}: ${p.nome}`,
        `${campo('quantidade', 'Quantidade', 1, 'number')}${campo('motivo', 'Motivo')}`,
        async () => {
          await api(`/api/pecas/${p.id}/movimentacoes`, { method: 'POST', body: JSON.stringify({
            tipo: acao, quantidade: Number(valor('quantidade')), motivo: valor('motivo'),
            chaveOperacao: crypto.randomUUID(), // reenvio não movimenta duas vezes
          }) });
          carregarPecas();
        });
    }
    if (acao === 'ajuste') {
      abrirDialogo(`Ajustar estoque: ${p.nome}`,
        `${campo('novaQuantidade', 'Nova quantidade', p.quantidade, 'number')}${campo('motivo', 'Motivo do ajuste')}`,
        async () => {
          await api(`/api/pecas/${p.id}/ajuste`, { method: 'POST', body: JSON.stringify({
            novaQuantidade: Number(valor('novaQuantidade')), motivo: valor('motivo'),
          }) });
          carregarPecas();
        });
    }
  } catch (err) { mostrarErro('aviso', err.message); }
});

const rotuloTipo = { entrada: 'Entrada', saida: 'Saída', ajuste: 'Ajuste', cadastro: 'Cadastro',
  edicao: 'Edição', desativacao: 'Desativação', reativacao: 'Reativação' };
async function carregarHistorico() {
  const q = new URLSearchParams({ busca: $('h-busca').value, tipo: $('h-tipo').value });
  try {
    const d = await api(`/api/historico?${q}`);
    $('contador-historico').textContent = `${d.total} registro(s).`;
    $('lista-historico').innerHTML = d.historico.length ? d.historico.map((h) => `
      <article class="evento"><strong>${esc(rotuloTipo[h.tipo] || h.tipo)}</strong> · ${esc(h.pecaNome || '')}
      <div class="meta">${esc(h.pessoa || '')} · ${new Date(h.criadoEm).toLocaleString('pt-BR')}
      ${h.antes !== null && h.depois !== null ? `· estoque ${h.antes} → ${h.depois}` : ''}
      ${h.motivo ? `· motivo: ${esc(h.motivo)}` : ''}</div></article>`).join('')
      : '<p>Nenhum registro encontrado.</p>';
  } catch (err) { mostrarErro('aviso', err.message); }
}
$('h-busca').addEventListener('input', carregarHistorico);
$('h-tipo').addEventListener('change', carregarHistorico);
$('limpar-historico').addEventListener('click', () => { $('h-busca').value = ''; $('h-tipo').value = ''; carregarHistorico(); });

async function carregarUsuarios() {
  try {
    const d = await api('/api/usuarios');
    $('lista-usuarios').innerHTML = d.usuarios.map((u) => `
      <article class="usuario"><strong>${esc(u.nome)}</strong> · login ${esc(u.login)} ·
      ${u.tipo === 'dono' ? 'Dono' : 'Funcionário'} · ${u.ativo ? 'ativo' : 'desativado'}
      ${u.tipo !== 'dono' ? `<div class="acoes"><button type="button" class="secundario"
        data-usuario="${u.id}" data-ativo="${u.ativo ? 0 : 1}">${u.ativo ? 'Desativar' : 'Reativar'}</button></div>` : ''}
      </article>`).join('');
  } catch (err) { mostrarErro('aviso', err.message); }
}
$('form-usuario').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/usuarios', { method: 'POST', body: JSON.stringify({
      nome: $('u-nome').value.trim(), login: $('u-login').value.trim(), senha: $('u-senha').value }) });
    e.target.reset(); carregarUsuarios();
  } catch (err) { mostrarErro('aviso', err.message); }
});
$('lista-usuarios').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-usuario]');
  if (!b) return;
  try {
    await api(`/api/usuarios/${b.dataset.usuario}/ativo`, { method: 'PATCH',
      body: JSON.stringify({ ativo: b.dataset.ativo === '1' }) });
    carregarUsuarios();
  } catch (err) { mostrarErro('aviso', err.message); }
});

iniciar();
