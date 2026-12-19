// Painel do administrador: visão geral, aparelhos, listas, canais (teste/ocultar) e logs.
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
let devices = [], cur = null, curLists = [], clockSkew = 0, viewAtual = 'geral';

async function api(method, params, body) {
  const url = '/api/admin' + (params ? '?' + new URLSearchParams(params) : '');
  const r = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Erro'); e.status = r.status; if (r.status === 401) show('login'); throw e; }
  return j;
}

// ---------- utilidades ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hostOf = (u) => { try { return new URL(u).host; } catch { return u || ''; } };
const fmt = (t) => t ? new Date(t * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const fmtData = (t) => t ? new Date(t * 1000).toLocaleDateString('pt-BR') : '—';
function ago(t) {
  if (!t) return 'nunca';
  const s = srvNow() - t;
  if (s < 120) return 'agora';
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  const dd = Math.round(s / 86400); return dd === 1 ? 'há 1 dia' : `há ${dd} dias`;
}
const fmtDur = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h${String(m).padStart(2, '0')}` : `${m} min`; };
const srvNow = () => Date.now() / 1000 + clockSkew;
const nameOf = (d) => d.label || ({ celular: 'Celular', pc: 'Computador' }[d.kind] || 'TV') + ' ' + d.mac.slice(-5);
const devByMac = (m) => devices.find((d) => d.mac === m);
const ICON = {
  tv: '<svg class="i" viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
  celular: '<svg class="i" viewBox="0 0 24 24"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  pc: '<svg class="i" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>',
};
const icon = (k) => ICON[k] || ICON.tv;
function msg(el, t, kind) { el.textContent = t || ''; el.className = el.className.replace(/\s?(ok|err)\b/g, '') + (kind ? ' ' + kind : ''); }
function aviso(t, kind) { msg($('#panel-msg'), t, kind); if (t) setTimeout(() => { if ($('#panel-msg').textContent === t) msg($('#panel-msg'), ''); }, 5000); }
const tabela = (cls, cab, linhas, vazio) => linhas.length
  ? `<table class="tbl ${cls}"><thead><tr>${cab.map((c) => `<th${c.startsWith('#') ? ' class="num"' : ''}>${esc(c.replace('#', ''))}</th>`).join('')}</tr></thead><tbody>${linhas.join('')}</tbody></table>`
  : `<p class="empty">${vazio}</p>`;

// ---------- sessão ----------
function show(view) {
  $('#view-login').hidden = view !== 'login';
  $('#view-panel').hidden = view !== 'panel';
  if (view === 'login') setTimeout(() => $('#user').focus(), 0);
}
async function boot() {
  try { const me = await api('GET', { action: 'me' }); entrar(me.user); }
  catch { show('login'); }
}
function entrar(user) {
  $('#who').textContent = user; show('panel');
  const h = location.hash.slice(1);
  ir(['geral', 'aparelhos', 'listas', 'canais', 'assistidos', 'logs', 'terminal'].includes(h) ? h : 'geral');
  carregarAparelhos();
}
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  msg($('#login-msg'), 'Entrando…');
  try {
    const r = await api('POST', null, { action: 'login', user: $('#user').value, pass: $('#pass').value });
    $('#pass').value = ''; msg($('#login-msg'), ''); entrar(r.user);
  } catch (err) { msg($('#login-msg'), err.message, 'err'); }
});
$('#logout').addEventListener('click', async () => { await api('POST', null, { action: 'logout' }).catch(() => {}); show('login'); });

// ---------- navegação ----------
const carregado = {};
function ir(v) {
  viewAtual = v;
  $$('.nav [data-go]').forEach((b) => b.classList.toggle('on', b.dataset.go === v));
  $$('.view').forEach((s) => (s.hidden = s.dataset.view !== v));
  history.replaceState(null, '', '#' + v);
  if (v === 'geral') carregarGeral();
  if (v === 'aparelhos') desenharAparelhos();
  if (v === 'listas' && !carregado.listas) carregarListas(false);
  if (v === 'canais' && !carregado.canais) { carregado.canais = 1; preencherListasCanais(); }
  else if (v === 'canais' && ch.pid) acompanharCelular(true);
  if (v === 'assistidos') carregarAssistidos();
  if (v === 'logs' && !carregado.logs) { carregado.logs = 1; carregarLogs(true); }
  if (v === 'terminal') abrirTerminal();
  window.scrollTo(0, 0);
}
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]');
  if (g) { if (g.dataset.nivel != null) filtrarTerminal(g.dataset.nivel); ir(g.dataset.go); return; }
  if (e.target.closest('[data-refresh]')) atualizar();
});
function atualizar() {
  carregarAparelhos();
  if (viewAtual === 'geral') carregarGeral();
}
function seg(el, fn) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    el.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    fn(b.dataset.f ?? b.dataset.v ?? b.dataset.t);
  });
}

// ---------- status ao vivo ----------
const ONLINE_S = 150;
const isOnline = (d) => d.status_at && (srvNow() - d.status_at) < ONLINE_S;
const SCREENS = { home: 'Na tela inicial', live: 'Navegando em TV ao vivo', vod: 'Navegando em Filmes', series: 'Navegando em Séries', settings: 'Em Configurações', episodes: 'Escolhendo episódio', details: 'Vendo detalhes de um filme', guide: 'No guia de programação', device: 'Na tela de ativação' };
function onlineBadge(d) {
  return isOnline(d) ? '<span class="badge ok">● Online</span>' : `<span class="badge">Offline</span>`;
}
function nowLine(d, vazio = '') {
  if (!isOnline(d) || !d.status) return vazio;
  const p = d.status.playing;
  if (p) {
    const kind = p.k === 'live' ? 'Ao vivo' : p.k === 'episode' ? 'Série' : 'Filme';
    let prog = '';
    if (p.dur > 0) { const pct = Math.min(100, Math.round((p.pos / p.dur) * 100)); prog = `<span class="np-bar"><i data-w="${pct}"></i></span><span class="muted">${fmtDur(p.pos)} de ${fmtDur(p.dur)}</span>`; }
    return `<span class="np"><span class="np-tag ${p.k === 'live' ? 'live' : ''}">${p.paused ? 'Pausado' : kind}</span><b>${esc(p.t)}</b>${p.s ? '<span class="muted">' + esc(p.s) + '</span>' : ''}${prog}</span>`;
  }
  return `<span class="np muted">${esc(SCREENS[d.status.screen] || 'Com o app aberto')}</span>`;
}

// ---------- aparelhos ----------
let devFiltro = '', devBusca = '';
async function carregarAparelhos() {
  try {
    const rd = await api('GET', { action: 'devices' });
    devices = rd.devices;
    if (rd.now) clockSkew = rd.now - Date.now() / 1000;
    const on = devices.filter(isOnline).length;
    $('#nav-ap').textContent = devices.length || '';
    $('#dev-count').textContent = `${devices.length} aparelho(s) · ${on} online agora`;
    preencherFiltroLogs();
    if (viewAtual === 'aparelhos') desenharAparelhos();
    if (viewAtual === 'geral') desenharAgora();
    if (viewAtual === 'canais' && ch.pid) desenharPor();
  } catch (err) { if (err.status !== 401) aviso(err.message, 'err'); }
}
function desenharAparelhos() {
  const q = devBusca.toLowerCase();
  const lista = devices.filter((d) => {
    if (devFiltro === 'on' && !isOnline(d)) return false;
    // filtro "Celular" inclui o computador (mesmo app)
    if (devFiltro === 'tv' && (d.kind || 'tv') !== 'tv') return false;
    if (devFiltro === 'celular' && d.kind !== 'celular' && d.kind !== 'pc') return false;
    return !q || [nameOf(d), d.mac, d.model].join(' ').toLowerCase().includes(q);
  });
  const todosMarc = lista.length > 0 && lista.every((d) => devSel.has(d.mac));
  $('#dev-list').innerHTML = tabela('tbl-dev', ['☐', 'Aparelho', 'Status', 'Agora', '#Listas', 'Backup', 'Alertas'], lista.map((d) => {
    const alertas = [d.pending ? '<span class="badge info">restauração pendente</span>' : '', d.errors24 ? `<span class="badge bad">${d.errors24} erro(s) 24 h</span>` : '', d.adult_block ? '<span class="badge roxo">adulto bloqueado</span>' : ''].join('');
    return `<tr class="click${devSel.has(d.mac) ? ' sel' : ''}" data-mac="${esc(d.mac)}">
      <td class="ck"><input type="checkbox" class="dev-ck" aria-label="Selecionar ${esc(nameOf(d))}" ${devSel.has(d.mac) ? 'checked' : ''}></td>
      <td class="main"><div class="cel-dev"><span class="ic-dev">${icon(d.kind)}</span><span>${esc(nameOf(d))}<span class="sub mono">${esc(d.mac)}${d.model ? ' · ' + esc(d.model) : ''}</span></span></div></td>
      <td data-l="Status">${onlineBadge(d)}${isOnline(d) ? '' : `<span class="sub">visto ${ago(d.status_at || d.last_seen)}</span>`}</td>
      <td data-l="Agora" class="wrap full ${nowLine(d) ? '' : 'vazio'}">${nowLine(d, '<span class="muted">—</span>')}</td>
      <td data-l="Listas" class="num">${d.lists}</td>
      <td data-l="Backup">${d.last_backup ? ago(d.last_backup) : '<span class="badge warn">nenhum</span>'}</td>
      <td data-l="Alertas" class="full ${alertas ? '' : 'vazio'}"><div class="chips">${alertas || '<span class="muted">—</span>'}</div></td></tr>`;
  }), devices.length ? 'Nenhum aparelho com esse filtro.' : 'Nenhum aparelho ainda. Abra o NexoTV na TV ou no celular para ele aparecer aqui.');
  const th = $('#dev-list thead th');
  if (th) { th.className = 'ck'; th.innerHTML = `<input type="checkbox" id="dev-ck-todos" aria-label="Selecionar todos os da lista" ${todosMarc ? 'checked' : ''}>`; }
  devVisiveis = lista;
  atualizarMassa();
}
// ---------- seleção em massa ----------
const devSel = new Set();
let devVisiveis = [];
function atualizarMassa() {
  for (const m of [...devSel]) if (!devByMac(m)) devSel.delete(m); // aparelho já removido
  $('#dev-massa').hidden = !devSel.size;
  $('#dev-sel-n').textContent = `${devSel.size} selecionado(s)`;
}
$('#dev-list').addEventListener('change', (e) => {
  if (e.target.id === 'dev-ck-todos') { devVisiveis.forEach((d) => (e.target.checked ? devSel.add(d.mac) : devSel.delete(d.mac))); desenharAparelhos(); return; }
  const tr = e.target.closest('tr[data-mac]');
  if (!tr || !e.target.classList.contains('dev-ck')) return;
  if (e.target.checked) devSel.add(tr.dataset.mac); else devSel.delete(tr.dataset.mac);
  tr.classList.toggle('sel', e.target.checked);
  const t = $('#dev-ck-todos'); if (t) t.checked = devVisiveis.length > 0 && devVisiveis.every((d) => devSel.has(d.mac));
  atualizarMassa();
});
$('#dev-sel-limpar').addEventListener('click', () => { devSel.clear(); desenharAparelhos(); });
$('#dev-sel-vazios').addEventListener('click', () => { devices.filter((d) => !isOnline(d) && !d.lists).forEach((d) => devSel.add(d.mac)); desenharAparelhos(); });
$('#dev-sel-del').addEventListener('click', async () => {
  const macs = [...devSel];
  if (!macs.length) return;
  const nomes = macs.slice(0, 5).map((m) => nameOf(devByMac(m) || { mac: m, kind: 'tv' })).join(', ') + (macs.length > 5 ? ` e mais ${macs.length - 5}` : '');
  if (!confirm(`Remover ${macs.length} aparelho(s) com todas as listas e backups?\n\n${nomes}\n\nNão dá para desfazer.`)) return;
  const b = $('#dev-sel-del'); b.disabled = true;
  try { const r = await api('POST', null, { action: 'devicedelmany', macs }); devSel.clear(); aviso(`${r.removed} aparelho(s) removido(s).`, 'ok'); await carregarAparelhos(); carregado.listas = 0; }
  catch (err) { aviso(err.message, 'err'); }
  finally { b.disabled = false; }
});
$('#dev-list').addEventListener('click', (e) => { if (e.target.closest('.ck')) return; const tr = e.target.closest('tr[data-mac]'); if (tr) openDev(devByMac(tr.dataset.mac)); });
$('#dev-q').addEventListener('input', (e) => { devBusca = e.target.value; desenharAparelhos(); });
seg($('#dev-f'), (f) => { devFiltro = f; desenharAparelhos(); });
// atualiza sozinho enquanto a página estiver aberta
setInterval(() => { if (!document.hidden && !$('#view-panel').hidden && !$('#dlg').open && !testando) carregarAparelhos(); }, 30000);

// ---------- visão geral ----------
async function carregarGeral() {
  try {
    const o = await api('GET', { action: 'overview' });
    const k = (b, s, small, go, cls = '') => `<button class="kpi" type="button" data-go="${go}"${go === 'terminal' ? ' data-nivel="erro"' : ''}><b>${b}</b><span>${s}</span>${small ? `<small class="${cls}">${small}</small>` : ''}</button>`;
    $('#kpis').innerHTML = k(o.aparelhos, 'Aparelhos', `${o.online} online agora`, 'aparelhos', o.online ? 'good' : '')
      + k(o.listas, 'Listas', o.vencendo ? `${o.vencendo} vencendo em 7 dias` : 'nenhuma vencendo', 'listas', o.vencendo ? 'warn' : '')
      + k(o.erros24, 'Erros em 24 h', o.erros24 ? 'abrir o terminal' : 'nenhum erro registrado', 'terminal', o.erros24 ? 'bad' : '')
      + k(o.ocultos, 'Canais ocultos', o.acessosErrados ? `${o.acessosErrados} senha(s) errada(s) no painel (7 dias)` : 'teste e oculte canais fora', o.acessosErrados ? 'canais' : 'canais', o.acessosErrados ? 'bad' : '')
      + k(o.assistindo ?? 0, 'Assistindo agora', o.assistindo ? 'com vídeo tocando' : 'nenhum vídeo tocando', 'assistidos', o.assistindo ? 'good' : '')
      + k(o.minutos24 ? fmtDur(o.minutos24 * 60) : '0 min', 'Assistido em 24 h', 'somando todos os aparelhos', 'assistidos');
    $('#nav-li').textContent = o.listas || '';
    $('#nav-ca').textContent = o.ocultos || '';
    $('#nav-te').textContent = o.erros24 || ''; $('#nav-te').classList.toggle('alerta', !!o.erros24);
    $('#ov-sub').textContent = `${o.aparelhos} aparelho(s), ${o.online} online · atualizado agora`;
  } catch { /* sem resumo */ }
  desenharAgora();
  api('GET', { action: 'watched', days: 7 }).then((w) => {
    $('#ov-chart').innerHTML = grafico(w, 7);
    $('#ov-top').innerHTML = rankTitulos(w.topo.slice(0, 5));
  }).catch(() => { $('#ov-chart').innerHTML = $('#ov-top').innerHTML = ''; });
  try {
    const r = await api('GET', { action: 'logs', tipo: 'todos' });
    $('#ov-log').innerHTML = r.logs.length ? `<div class="mini-log">${r.logs.slice(0, 8).map(miniLog).join('')}</div>` : '<p class="empty">Nada registrado ainda.</p>';
  } catch { $('#ov-log').innerHTML = ''; }
}
const miniLog = (x) => `<div><time>${fmt(x.at)}</time><span class="${x.nivel === 'erro' ? 'erro' : ''}">${x.aparelho ? '<b>' + esc(x.aparelho) + '</b> · ' : ''}${esc(x.msg)}</span></div>`;
function desenharAgora() {
  const on = devices.filter(isOnline);
  $('#ov-now').innerHTML = on.length ? on.map((d) => `<button class="pitem" type="button" data-mac="${esc(d.mac)}"><span class="dot on"></span><span class="pi-t"><b>${esc(nameOf(d))}</b>${nowLine(d, '<small>Com o app aberto</small>')}</span></button>`).join('')
    : '<p class="empty">Ninguém com o app aberto agora.</p>';
  const att = [];
  for (const d of devices) {
    if (d.errors24) att.push({ d, cls: 'bad', t: `${d.errors24} erro(s) nas últimas 24 h`, tab: 'diag' });
    if (d.pending) att.push({ d, cls: 'warn', t: 'Restauração pendente', tab: 'backups' });
    // aparelho novo ainda não teve motivo para mandar backup: só avisa depois de 2 dias
    if (!d.last_backup && d.lists && Date.now() / 1000 - (d.created_at || 0) > 2 * 86400) att.push({ d, cls: 'warn', t: 'Sem backup há mais de 2 dias', tab: 'backups' });
  }
  for (const x of venc) att.push({ lista: x, cls: x.c, t: x.t });
  $('#ov-att').innerHTML = att.length ? att.slice(0, 8).map((a) => a.d
    ? `<button class="pitem" type="button" data-mac="${esc(a.d.mac)}" data-tab="${a.tab}"><span class="dot ${a.cls}"></span><span class="pi-t"><b>${esc(nameOf(a.d))}</b><small>${esc(a.t)}</small></span></button>`
    : `<button class="pitem" type="button" data-go="listas"><span class="dot ${a.cls}"></span><span class="pi-t"><b>${esc(a.lista.name)}</b><small>Lista · ${esc(a.t)}</small></span></button>`).join('')
    : '<p class="empty">Tudo certo por aqui.</p>';
}
let venc = [];
['#ov-now', '#ov-att'].forEach((s) => $(s).addEventListener('click', (e) => {
  const b = e.target.closest('[data-mac]'); if (!b) return;
  openDev(devByMac(b.dataset.mac), b.dataset.tab);
}));

// ---------- janela do aparelho ----------
function abaDlg(nome) {
  $$('.dlg-tabs [data-tab]').forEach((b) => { const on = b.dataset.tab === nome; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $$('.dlg-pane').forEach((p) => p.classList.toggle('on', p.dataset.pane === nome));
}
$$('.dlg-tabs [data-tab]').forEach((b) => b.addEventListener('click', () => abaDlg(b.dataset.tab)));

async function openDev(d, aba) {
  if (!d) return;
  cur = d;
  $('#dlg-title').textContent = nameOf(d);
  $('#dlg-mac').textContent = d.mac + (d.model ? ' · ' + d.model : '');
  $('#dlg-ic').innerHTML = d.kind === 'celular'
    ? '<svg viewBox="0 0 24 24"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>'
    : d.kind === 'pc' ? '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>'
    : '<svg viewBox="0 0 24 24"><rect x="2.5" y="4.5" width="19" height="13" rx="2.5"/><path d="M8 21h8"/></svg>';
  $('#dlg-status').innerHTML = `${onlineBadge(d)}<span>${isOnline(d) ? '' : 'visto ' + ago(d.status_at || d.last_seen) + ' · '}${d.lists} lista(s) · backup ${d.last_backup ? ago(d.last_backup) : 'nenhum'}</span>`;
  $('#n-listas').textContent = d.lists || ''; $('#n-backups').textContent = d.backups || ''; $('#n-diag').textContent = d.errors24 || '';
  const agora = nowLine(d);
  $('#dlg-now-card').hidden = !agora; $('#dlg-now').innerHTML = agora;
  $('#lbl').value = d.label || ''; $('#kind').value = d.kind || 'tv';
  $('#adult-block').checked = !!d.adult_block;
  $('#pending').hidden = !d.pending;
  $('#dlg-info').innerHTML = [['Tipo', { celular: 'Celular', pc: 'Computador' }[d.kind] || 'TV'], ['Modelo', d.model || '—'], ['Versão do app', d.status && d.status.version ? `<span class="mono">${esc(d.status.version)}</span>` : '—'], ['Endereço (MAC)', `<span class="mono">${esc(d.mac)}</span>`],
    ['Cadastrado em', fmt(d.created_at)], ['Último contato', `${fmt(d.status_at || d.last_seen)} (${ago(d.status_at || d.last_seen)})`], ['Backups guardados', d.backups || 0]]
    .map(([k, v]) => `<dt>${k}</dt><dd>${typeof v === 'string' && v.startsWith('<') ? v : esc(v)}</dd>`).join('');
  const others = devices.filter((x) => x.mac !== d.mac);
  $('#from').innerHTML = others.map((x) => `<option value="${esc(x.mac)}">${esc(nameOf(x))} — ${x.last_backup ? 'backup ' + ago(x.last_backup) : 'sem backup'}</option>`).join('') || '<option value="">Nenhum outro aparelho</option>';
  $('#copy-from').innerHTML = others.map((x) => `<option value="${esc(x.mac)}">${esc(nameOf(x))} (${x.lists} lista(s))</option>`).join('') || '<option value="">Nenhum outro aparelho</option>';
  msg($('#dlg-msg'), '');
  abaDlg(aba || 'geral');
  $('#bk-list').innerHTML = $('#lists').innerHTML = '<p class="muted small">Carregando…</p>';
  if (!$('#dlg').open) $('#dlg').showModal();
  dc.carregado = ''; $('#n-cats').textContent = '';
  $('#dc-list').innerHTML = '<p class="muted small">Carregando…</p>';
  carregarDetalhes(d).then(() => { if (cur === d) prepararCats(); });
  loadDiag(d.mac);
  carregarHistorico(d.mac);
  carregarVistos(d.mac);
}
async function carregarDetalhes(d) {
  try {
    const r = await api('GET', { action: 'backups', mac: d.mac });
    const kb = (b) => Math.max(1, Math.round(b.size / 1024)) + ' KB';
    const link = (b) => `/api/admin?action=download&mac=${encodeURIComponent(d.mac)}&id=${b.id}`;
    const [ult, ...ant] = r.backups;
    $('#bk-list').innerHTML = ult
      ? `<div class="bk bk-top"><span class="bk-t"><b>Mais recente</b><small>${fmt(ult.created_at)} · ${ago(ult.created_at)} · ${kb(ult)}</small></span><a class="btn btn-sm btn-ghost" href="${link(ult)}">Baixar</a></div>`
        + (ant.length ? `<details class="bk-mais"><summary>Versões anteriores (${ant.length})</summary><div class="bk-list">${ant.map((b) => `<div class="bk"><span>${fmt(b.created_at)} <span class="muted">· ${kb(b)}</span></span><a href="${link(b)}">Baixar</a></div>`).join('')}</div></details>` : '')
      : '<p class="muted small">Ainda sem backup. O aparelho envia sozinho quando algo muda.</p>';
    curLists = r.lists;
    $('#lists').innerHTML = r.lists.length ? r.lists.map((l, i) => `
      <div class="bk"><span class="bk-t"><b>${esc(l.name)}</b><small>${l.type === 'xtream' ? 'Xtream · ' + esc(hostOf(l.dns)) + ' · ' + esc(l.user) : 'M3U · ' + esc(hostOf(l.url))}</small></span>
        <span class="acts"><button class="mini-btn" type="button" data-edit="${i}">Editar</button><button class="mini-btn perigo" type="button" data-del="${i}">Remover</button></span></div>`).join('')
      : '<p class="muted small">Nenhuma lista neste aparelho.</p>';
  } catch (err) { msg($('#dlg-msg'), err.message, 'err'); }
}
$('#lists').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.edit != null) abrirLista(curLists[+b.dataset.edit], cur.mac);
  if (b.dataset.del != null) delList(curLists[+b.dataset.del], cur.mac);
});

const DIAG_LABEL = { canal: 'Canal', video: 'Vídeo', lista: 'Lista', login: 'Login', crash: 'App fechou', rede: 'Rede', player: 'Vídeo', telas: 'Telas', legenda: 'Legenda', abertura: 'Abertura', proximo: 'Próximo episódio' };
async function loadDiag(mac) {
  $('#diag').innerHTML = '<p class="muted small">Carregando…</p>';
  try {
    const r = await api('GET', { action: 'diag', mac });
    $('#diag').innerHTML = r.diag.length ? r.diag.map((x) => `<div class="bk"><span class="bk-t"><b>${esc(DIAG_LABEL[x.kind] || x.kind)}</b><small>${esc(x.msg)}</small></span><span class="muted small">${fmt(x.at)}</span></div>`).join('')
      : '<p class="muted small">Nenhum erro registrado.</p>';
  } catch { $('#diag').innerHTML = ''; }
}
async function carregarHistorico(mac) {
  $('#dlg-hist').innerHTML = '<p class="muted small">Carregando…</p>';
  try {
    const r = await api('GET', { action: 'logs', tipo: 'todos', mac });
    $('#dlg-hist').innerHTML = r.logs.length ? `<div class="mini-log">${r.logs.map((x) => `<div><time>${fmt(x.at)}</time><span class="${x.nivel === 'erro' ? 'erro' : ''}">${esc(x.msg)}</span></div>`).join('')}</div>`
      + `<button class="linkish small hint" type="button" id="hist-todos">Ver no log completo</button>` : '<p class="muted small">Nada registrado para este aparelho.</p>';
  } catch { $('#dlg-hist').innerHTML = ''; }
}
$('#dlg-hist').addEventListener('click', (e) => {
  if (e.target.id !== 'hist-todos') return;
  $('#log-dev').value = cur.mac; $('#dlg').close(); carregado.logs = 1; ir('logs'); carregarLogs(true);
});

$('#save-lbl').addEventListener('click', async () => {
  try {
    await api('POST', null, { action: 'label', mac: cur.mac, label: $('#lbl').value, kind: $('#kind').value });
    cur.label = $('#lbl').value.trim(); cur.kind = $('#kind').value;
    msg($('#dlg-msg'), 'Salvo.', 'ok'); $('#dlg-title').textContent = nameOf(cur); carregarAparelhos();
  } catch (err) { msg($('#dlg-msg'), err.message, 'err'); }
});
$('#adult-block').addEventListener('change', async (e) => {
  if (!cur) return;
  const on = e.target.checked;
  try {
    await api('POST', null, { action: 'adultblock', mac: cur.mac, on });
    msg($('#dlg-msg'), on ? 'Bloqueado. Vale na próxima vez que o app abrir.' : 'Desbloqueado. Vale na próxima vez que o app abrir.', 'ok');
    cur.adult_block = on ? 1 : 0; carregarAparelhos();
  } catch (err) { e.target.checked = !on; msg($('#dlg-msg'), err.message, 'err'); }
});
$('#do-restore').addEventListener('click', async () => {
  const from = $('#from').value;
  if (!from) return msg($('#dlg-msg'), 'Escolha de qual aparelho trazer o backup.', 'err');
  try {
    await api('POST', null, { action: 'restore', fromMac: from, toMac: cur.mac, copyLists: $('#copy-lists').checked });
    msg($('#dlg-msg'), 'Pronto! Será aplicado quando o app abrir neste aparelho.', 'ok'); $('#pending').hidden = false; carregarAparelhos();
  } catch (err) { msg($('#dlg-msg'), err.message, 'err'); }
});
$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    await api('POST', null, { action: 'restore', toMac: cur.mac, file: await f.text() });
    msg($('#dlg-msg'), 'Arquivo enviado. Será aplicado quando o app abrir neste aparelho.', 'ok'); $('#pending').hidden = false; carregarAparelhos();
  } catch (err) { msg($('#dlg-msg'), err.message, 'err'); }
  e.target.value = '';
});
$('#cancel-restore').addEventListener('click', async () => {
  await api('POST', null, { action: 'cancelrestore', mac: cur.mac }).catch(() => {});
  $('#pending').hidden = true; msg($('#dlg-msg'), 'Restauração cancelada.', 'ok'); carregarAparelhos();
});
$('#do-copy').addEventListener('click', async () => {
  const from = $('#copy-from').value;
  if (!from) return msg($('#dlg-msg'), 'Escolha de onde copiar.', 'err');
  try {
    const r = await api('POST', null, { action: 'copylists', fromMac: from, toMac: cur.mac });
    msg($('#dlg-msg'), `${r.copied} lista(s) copiada(s).`, 'ok'); carregarDetalhes(cur); carregarAparelhos(); carregado.listas = 0;
  } catch (err) { msg($('#dlg-msg'), err.message, 'err'); }
});
$('#del-dev').addEventListener('click', async () => {
  if (!confirm(`Remover "${nameOf(cur)}" com todas as listas e backups? Não dá para desfazer.`)) return;
  try { await api('POST', null, { action: 'devicedel', mac: cur.mac }); $('#dlg').close(); aviso('Aparelho removido.', 'ok'); carregarAparelhos(); carregado.listas = 0; }
  catch (err) { msg($('#dlg-msg'), err.message, 'err'); }
});

// ---------- janela de lista (adicionar/editar) ----------
let lfTipo = 'xtream';
function tipoLista(t) {
  lfTipo = t;
  $$('#lf-type button').forEach((b) => b.classList.toggle('on', b.dataset.v === t));
  $('.lf-x').hidden = t !== 'xtream'; $('.lf-m').hidden = t === 'xtream';
}
seg($('#lf-type'), tipoLista);
function abrirLista(l, mac) {
  $('#lf-title').textContent = l ? 'Editar lista' : 'Adicionar lista';
  $('#lf-id').value = l ? l.id : '';
  $('#lf-name').value = l ? l.name : '';
  $('#lf-dns').value = l ? l.dns || '' : ''; $('#lf-user').value = l ? l.user || '' : ''; $('#lf-url').value = l ? l.url || '' : '';
  $('#lf-pass').value = ''; $('#lf-pass').placeholder = l && l.hasPass ? 'Vazio = manter a atual' : '';
  $('#lf-dev').innerHTML = devices.map((d) => `<option value="${esc(d.mac)}">${esc(nameOf(d))} · ${esc(d.mac)}</option>`).join('');
  if (mac) $('#lf-dev').value = mac;
  $('#lf-dev').disabled = !!l;
  $('#lf-dev-wrap').hidden = !!mac && $('#dlg').open;
  tipoLista(l ? l.type : 'xtream');
  msg($('#lf-msg'), '');
  $('#dlg-list').showModal();
  $('#lf-name').focus();
}
// separa servidor, usuário e senha de um link get.php / player_api.php
function lerLinkM3U(txt) {
  try {
    const u = new URL(String(txt).trim());
    const user = u.searchParams.get('username'), pass = u.searchParams.get('password');
    if (user && pass) return { dns: u.origin, user, pass };
    const m = u.pathname.match(/^\/(?:live\/)?([^/]+)\/([^/]+)\/\d+/); // http://host/user/pass/123
    if (m) return { dns: u.origin, user: decodeURIComponent(m[1]), pass: decodeURIComponent(m[2]) };
  } catch { /* não é link */ }
  return null;
}
$('#lf-colar').addEventListener('click', async () => {
  let txt = '';
  try { txt = await navigator.clipboard.readText(); } catch { /* sem permissão */ }
  if (!lerLinkM3U(txt)) txt = prompt('Cole o link M3U (get.php?username=…&password=…):') || '';
  const r = lerLinkM3U(txt);
  if (!r) return msg($('#lf-msg'), 'Não achei usuário e senha nesse link. Use a aba "Link M3U".', 'err');
  $('#lf-dns').value = r.dns; $('#lf-user').value = r.user; $('#lf-pass').value = r.pass;
  if (!$('#lf-name').value) $('#lf-name').value = hostOf(r.dns).split(':')[0];
  msg($('#lf-msg'), 'Pronto, separei servidor, usuário e senha.', 'ok');
});
$('#lf-url').addEventListener('change', () => {
  // link M3U de painel Xtream vira usuário/senha (dá para ver vencimento e testar canais)
  const r = lerLinkM3U($('#lf-url').value);
  if (r && confirm('Esse link é de um servidor Xtream. Salvar como usuário, senha e servidor (mostra vencimento e conexões)?')) {
    tipoLista('xtream'); $('#lf-dns').value = r.dns; $('#lf-user').value = r.user; $('#lf-pass').value = r.pass;
  }
});
['#lf-cancel', '#lf-cancel2'].forEach((s) => $(s).addEventListener('click', () => $('#dlg-list').close()));
$('#list-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mac = $('#lf-dev').value;
  if (!mac) return msg($('#lf-msg'), 'Escolha o aparelho.', 'err');
  try {
    await api('POST', null, { action: 'listsave', mac, id: $('#lf-id').value, name: $('#lf-name').value, type: lfTipo,
      dns: $('#lf-dns').value, user: $('#lf-user').value, pass: $('#lf-pass').value, url: $('#lf-url').value });
    $('#dlg-list').close();
    const t = 'Lista salva. O aparelho pega na próxima vez que abrir as listas.';
    if ($('#dlg').open && cur && cur.mac === mac) { msg($('#dlg-msg'), t, 'ok'); carregarDetalhes(cur); } else aviso(t, 'ok');
    carregarAparelhos(); carregarListas(false);
  } catch (err) { msg($('#lf-msg'), err.message, 'err'); }
});
async function delList(l, mac) {
  if (!confirm(`Remover a lista "${l.name}" de ${nameOf(devByMac(mac) || { mac, kind: 'tv' })}?`)) return;
  try {
    await api('POST', null, { action: 'listdel', mac, id: l.id });
    if ($('#dlg').open) carregarDetalhes(cur);
    carregarAparelhos(); carregarListas(false);
  } catch (err) { aviso(err.message, 'err'); }
}
$('#add-list').addEventListener('click', () => abrirLista(null, cur.mac));
$('#add-list-top').addEventListener('click', () => {
  if (!devices.length) return aviso('Nenhum aparelho cadastrado ainda: abra o app na TV ou no celular primeiro.', 'err');
  abrirLista(null, '');
});

// ---------- listas (vencimento) ----------
function daysLeft(exp) {
  if (!exp) return { t: 'Sem vencimento', c: 'ok' };
  const d = Math.floor((exp - Date.now() / 1000) / 86400);
  if (d < 0) return { t: 'Vencida', c: 'bad' };
  if (d === 0) return { t: 'Vence hoje', c: 'bad' };
  if (d === 1) return { t: 'Vence amanhã', c: 'warn' };
  return { t: `${d} dias`, c: d <= 7 ? 'warn' : 'ok' };
}
let listas = [];
async function carregarListas(refresh) {
  carregado.listas = 1;
  if (refresh) { $('#exp-refresh').disabled = true; $('#exp-refresh').textContent = 'Verificando…'; }
  if (!listas.length) $('#exp-list').innerHTML = '<p class="empty">Carregando…</p>';
  try {
    const r = await api('GET', { action: 'expiry', ...(refresh ? { refresh: '1' } : {}) });
    listas = r.lists;
    // a mesma conta em vários aparelhos vira uma linha só
    const byAcc = new Map();
    for (const x of r.lists) {
      const g = byAcc.get(x.acc);
      if (!g) { byAcc.set(x.acc, { ...x, itens: [x] }); continue; }
      g.itens.push(x);
      if ((x.checked_at || 0) > (g.checked_at || 0)) Object.assign(g, { ...x, itens: g.itens, name: g.name });
    }
    const rows = [...byAcc.values()].sort((a, b) => (a.ok && a.exp ? a.exp : 9e12) - (b.ok && b.exp ? b.exp : 9e12));
    venc = rows.filter((x) => x.ok && x.exp).map((x) => ({ ...x, ...daysLeft(x.exp) })).filter((x) => x.c !== 'ok');
    $('#nav-li').textContent = rows.length || ''; // a mesma conta em vários aparelhos conta como uma lista
    $('#exp-list').innerHTML = tabela('tbl-li', ['Lista', 'Aparelhos', 'Servidor', 'Vencimento', 'Conexões', ''], rows.map((x) => {
      let vence = '<span class="muted">—</span>', con = '<span class="muted">—</span>';
      if (!x.canCheck) vence = '<span class="badge">M3U · sem dados da conta</span>';
      else if (x.ok) {
        const dl = daysLeft(x.exp);
        vence = `<span class="badge ${dl.c}">${dl.t}</span>${x.exp ? `<span class="sub">${fmtData(x.exp)}</span>` : ''}`;
        // em uso: o que o provedor informa ou, se for mais, quantos aparelhos estão tocando esta lista pelo NexoTV agora
        // em uso: telas abertas pelo NexoTV agora (o "em uso" do servidor fica em 0 ou desatualizado em muitos provedores)
        const uso = Math.max(0, ...x.itens.map((i) => i.emUso || 0));
        const max = x.max || 0, cheio = max && uso >= max;
        con = `<span class="meter ${cheio ? 'cheio' : ''}" title="Telas assistindo agora pelo NexoTV. O servidor da lista informava ${x.active || 0} na última consulta."><i><u data-w="${max ? Math.min(100, (uso / max) * 100) : 0}"></u></i>${uso}/${max || '∞'}</span>`
          + ((x.active || 0) !== uso ? `<span class="sub">servidor informava ${x.active || 0}</span>` : '');
      } else if (x.error) vence = `<span class="badge bad">Erro</span><span class="sub err-txt">${esc(x.error)}</span>`;
      const aps = x.itens.map((i) => `<button class="chipx linkish" type="button" data-ap="${esc(i.mac)}">${esc(i.device)}</button>`).join('');
      return `<tr><td class="main">${esc(x.name)}<span class="sub">${x.type === 'xtream' ? 'Xtream' : 'M3U'}</span></td>
        <td data-l="Aparelhos" class="full"><div class="chips">${aps}</div></td>
        <td data-l="Servidor" class="mono">${esc(x.host || '—')}</td>
        <td data-l="Vencimento">${vence}</td><td data-l="Conexões">${con}</td>
        <td class="full"><div class="acts">${x.canCheck ? `<button class="mini-btn" type="button" data-telas="${x.id}">Testar telas</button>` : ''}<button class="mini-btn" type="button" data-canais="${x.id}">Canais</button><button class="mini-btn" type="button" data-adulto="${x.id}">Adulto</button><button class="mini-btn" type="button" data-editl="${x.id}">Editar</button><button class="mini-btn perigo" type="button" data-dell="${x.id}">Remover</button></div></td></tr>`;
    }), 'Nenhuma lista cadastrada. Use "+ Adicionar lista".');
    const last = Math.max(0, ...r.lists.map((x) => x.checked_at || 0));
    const nAp = new Set(r.lists.map((x) => x.mac)).size;
    $('#exp-sub').textContent = `${rows.length} ${rows.length === 1 ? 'lista' : 'listas'} em ${nAp} ${nAp === 1 ? 'aparelho' : 'aparelhos'}` + (last ? ` · servidores consultados ${ago(last)}` : '');
    if (viewAtual === 'geral') desenharAgora();
  } catch (err) { $('#exp-list').innerHTML = `<p class="empty err-txt">${esc(err.message)}</p>`; }
  $('#exp-refresh').disabled = false; $('#exp-refresh').textContent = 'Verificar agora';
}
$('#exp-refresh').addEventListener('click', () => carregarListas(true));

// ---------- Testar telas: os aparelhos com a lista abrem um canal ao mesmo tempo ----------
let telasT = null;
function fecharTelas() { clearTimeout(telasT); telasT = null; $('#dlg-telas').close(); }
$('#telas-fechar').addEventListener('click', fecharTelas);
$('#telas-ok').addEventListener('click', fecharTelas);
// 1º: quantas telas cada aparelho abre (com um aparelho só, 3 simula 3 telas nele)
function testarTelas(pid) {
  clearTimeout(telasT);
  $('#telas-corpo').innerHTML = `<p class="telas-topo">Quantas telas abrir em cada aparelho?</p>
    <div class="telas-n">${[1, 2, 3].map((n) => `<button class="btn btn-ghost btn-sm" type="button" data-n="${n}">${n} ${n === 1 ? 'tela' : 'telas'}</button>`).join('')}</div>
    <p class="muted telas-fora">Só tem um celular à mão? Escolha 3: ele abre 3 canais ao mesmo tempo. Alguns provedores contam várias telas do mesmo aparelho como uma só; o número que o servidor informar no meio do teste tira a dúvida.</p>`;
  $('#dlg-telas').showModal();
  $('#telas-corpo').querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => rodarTelas(pid, Number(b.dataset.n))));
}
async function rodarTelas(pid, porAparelho) {
  clearTimeout(telasT);
  const corpo = $('#telas-corpo');
  corpo.innerHTML = '<p class="muted">Pedindo aos aparelhos…</p>';
  let r;
  try { r = await api('POST', null, { action: 'telascriar', pid, porAparelho }); }
  catch (err) { corpo.innerHTML = `<p class="form-msg err">${esc(err.message)}</p>`; return; }
  const dif = r.agora - Date.now() / 1000; // relógio do site x deste navegador
  const fechados = r.fechados.length ? `<p class="muted telas-fora">Fora do teste: ${r.fechados.map((x) => esc(x.nome) + (x.tv ? ' (a TV não participa)' : ' (app fechado)')).join(', ')}.</p>` : '';
  const ver = async () => {
    let st;
    try { st = await api('GET', { action: 'telas', id: r.id }); } catch { st = null; }
    const agora = Date.now() / 1000 + dif;
    const falta = Math.ceil(r.inicio - agora), corrido = Math.floor(agora - r.inicio);
    const res = st ? st.res : {};
    const aps = st ? st.aparelhos : r.aparelhos;
    const responderam = aps.filter((a) => res[a.mac]).length;
    const n = (st && st.n) || r.n || 1;
    const total = aps.length * n; // telas pedidas no total
    const ok = aps.reduce((s, a) => s + (res[a.mac] ? (res[a.mac].okN ?? (res[a.mac].ok ? 1 : 0)) : 0), 0); // telas que assistiram
    const acabou = responderam === aps.length || corrido > 75;
    const topo = falta > 0 ? `Começa em <b>${falta} s</b>. Deixe o NexoTV aberto nos aparelhos.`
      : !acabou ? `Assistindo ao mesmo tempo… <b>${Math.min(corrido, 30)} de 30 s</b>` : '';
    const linhas = aps.map((a) => {
      const x = res[a.mac];
      const est = x ? `<span class="badge ${x.ok ? 'ok' : 'bad'}">${x.ok ? 'Funcionou' : 'Falhou'}</span><span class="sub">${esc(x.d)}</span>`
        : acabou ? '<span class="badge">Sem resposta</span><span class="sub">O app fechou ou saiu da tela?</span>' : '<span class="muted">aguardando…</span>';
      return `<li class="telas-ap"><b>${esc(a.nome)}</b><span>${est}</span></li>`;
    }).join('');
    const srv = st && st.srv && st.srv.ok ? `<p class="muted">No meio do teste, o servidor da lista contava <b>${st.srv.active} de ${st.srv.max || '∞'}</b> telas em uso.</p>` : '';
    let conclusao = '';
    if (acabou) {
      const max = st && st.srv && st.srv.ok ? st.srv.max : 0;
      conclusao = `<p class="telas-fim"><b>${ok} de ${total} ${total === 1 ? 'tela assistiu' : 'telas assistiram'} ao mesmo tempo.</b> `
        + (ok < total && ok > 0 ? `O provedor deixou só ${ok}: o limite dele está em ${ok} tela(s) (contando quem mais estava assistindo).`
          : max && ok > max ? `Funcionaram mais telas do que o servidor informa (${max}): a tela extra está liberada, só o número que ele mostra está desatualizado.`
          : ok === total && total > 1 ? 'Todas funcionaram.' : '')
        + (total < 3 ? ' Para testar 3 telas, escolha 3 telas por aparelho ou abra o NexoTV em mais aparelhos.' : '') + '</p>';
    }
    corpo.innerHTML = (topo ? `<p class="telas-topo">${topo}</p>` : '') + `<ul class="telas-lista">${linhas}</ul>` + srv + conclusao + fechados;
    if (!acabou && $('#dlg-telas').open) telasT = setTimeout(ver, 2000);
  };
  ver();
}
$('#exp-list').addEventListener('click', async (e) => {
  const bt = e.target.closest('[data-telas]');
  if (bt) return testarTelas(Number(bt.dataset.telas));
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.adulto) return abrirAdulto(listas.find((l) => String(l.id) === b.dataset.adulto));
  if (b.dataset.ap) return openDev(devByMac(b.dataset.ap), 'listas');
  if (b.dataset.canais) { ir('canais'); await preencherListasCanais(); $('#ch-lista').value = b.dataset.canais; abaCanais('teste'); carregarCanais(); return; }
  const x = listas.find((l) => String(l.id) === (b.dataset.editl || b.dataset.dell)); if (!x) return;
  if (b.dataset.dell) return delList(x, x.mac);
  try { const r = await api('GET', { action: 'backups', mac: x.mac }); const l = r.lists.find((i) => i.id === x.id); if (l) abrirLista(l, x.mac); }
  catch (err) { aviso(err.message, 'err'); }
});

// ---------- Listas > Adulto: o que os apps escondem sozinhos + bloqueio rápido do que escapou ----------
const ad = { pid: 0, sig: '', tipo: 'live', tipos: null, nome: '' };
const semAcento = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
async function abrirAdulto(x) {
  if (!x) return;
  Object.assign(ad, { pid: x.id, sig: '', tipo: 'live', tipos: null, nome: x.name });
  $('#ad-tit').textContent = `Conteúdo adulto · ${x.name}`;
  $$('#ad-tipos button').forEach((b) => b.classList.toggle('on', b.dataset.t === 'live'));
  $('#ad-corpo').innerHTML = '<p class="muted">Consultando as categorias no servidor da lista…</p>';
  $('#dlg-adulto').showModal();
  try { const r = await api('GET', { action: 'listcats', pid: x.id }); ad.sig = r.sig; ad.tipos = r.tipos; desenharAdulto(); }
  catch (err) { $('#ad-corpo').innerHTML = `<p class="form-msg err">${esc(err.message)}</p>`; }
}
function desenharAdulto() {
  const cats = (ad.tipos && ad.tipos[ad.tipo]) || [];
  const quem = (c) => c.cel && c.tv ? 'Celular, PC e TV' : c.cel ? 'Só celular e PC' : 'Só TV';
  const auto = cats.filter((c) => c.cel || c.tv);
  const bloq = cats.filter((c) => c.bloq && !c.cel && !c.tv);
  const sus = cats.filter((c) => c.sus && !c.cel && !c.tv && !c.bloq);
  const linha = (c, acao) => `<div class="ad-l"><span class="ad-n">${esc(c.nome)}</span>${acao}</div>`;
  const btn = (c, on) => `<button class="mini-btn ${on ? 'perigo' : ''}" type="button" data-cat="${esc(c.id)}" data-on="${on ? 1 : 0}">${on ? 'Bloquear' : 'Desbloquear'}</button>`;
  const bloco = (tit, sub, itens, fn, vazio) => `<div class="ad-b"><h3>${tit} <span class="tab-n">${itens.length}</span></h3><p class="muted small">${sub}</p>${itens.length ? itens.map(fn).join('') : `<p class="muted small ad-vazio">${vazio}</p>`}</div>`;
  $('#ad-corpo').innerHTML = !cats.length ? '<p class="muted">Nenhuma categoria deste tipo na lista.</p>'
    : bloco('Escondidas sozinhas pelos apps', 'Somem quando "ocultar adulto" está ligado no aparelho ou o bloqueio de adulto do painel está ativo nele.', auto,
        (c) => linha(c, `<span class="badge ${c.cel && c.tv ? 'ok' : 'warn'}">${quem(c)}</span>`), 'Nenhuma categoria com nome de adulto.')
    + bloco('Bloqueadas no painel', 'Somem de todos os aparelhos com esta lista, sempre.', bloq, (c) => linha(c, btn(c, false)), 'Nada bloqueado aqui.')
    + bloco('Podem ter escapado', 'O nome lembra conteúdo adulto, mas nenhum app esconde sozinho. Confira e bloqueie se for.', sus, (c) => linha(c, btn(c, true)), 'Nada suspeito.')
    + `<details class="ad-todas"><summary>Bloquear outra categoria (${cats.length})</summary><input class="inp" id="ad-busca" placeholder="Buscar categoria"><div id="ad-lista"></div></details>`;
  desenharAdultoTodas();
}
function desenharAdultoTodas() {
  const el = $('#ad-lista'); if (!el) return;
  const t = semAcento($('#ad-busca').value || '');
  const cats = ((ad.tipos && ad.tipos[ad.tipo]) || []).filter((c) => !c.cel && !c.tv && (!t || semAcento(c.nome).includes(t))).slice(0, 80);
  el.innerHTML = cats.map((c) => `<div class="ad-l"><span class="ad-n">${esc(c.nome)}</span><button class="mini-btn ${c.bloq ? '' : 'perigo'}" type="button" data-cat="${esc(c.id)}" data-on="${c.bloq ? 0 : 1}">${c.bloq ? 'Desbloquear' : 'Bloquear'}</button></div>`).join('') || '<p class="muted small">Nada encontrado.</p>';
}
$('#ad-tipos').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (!b) return; ad.tipo = b.dataset.t; $$('#ad-tipos button').forEach((x) => x.classList.toggle('on', x === b)); desenharAdulto(); });
$('#ad-corpo').addEventListener('input', (e) => { if (e.target.id === 'ad-busca') desenharAdultoTodas(); });
$('#ad-corpo').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  const c = ad.tipos[ad.tipo].find((x) => String(x.id) === b.dataset.cat); if (!c) return;
  const on = b.dataset.on === '1';
  b.disabled = true;
  try {
    await api('POST', null, { action: 'catblock', sig: ad.sig, tipo: ad.tipo, cat_id: c.id, cat: c.nome, on });
    c.bloq = on;
    const aberto = $('.ad-todas') && $('.ad-todas').open, busca = $('#ad-busca') ? $('#ad-busca').value : '';
    desenharAdulto();
    if (aberto) { $('.ad-todas').open = true; $('#ad-busca').value = busca; desenharAdultoTodas(); }
    aviso(on ? `"${c.nome}" bloqueada em todos os aparelhos da lista.` : `"${c.nome}" desbloqueada.`);
  } catch (err) { aviso(err.message, 'err'); b.disabled = false; }
});
['#ad-fechar', '#ad-ok'].forEach((s) => $(s).addEventListener('click', () => $('#dlg-adulto').close()));

// ---------- canais ----------
function abaCanais(t) {
  $$('#ch-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  $$('[data-tp]').forEach((p) => (p.hidden = p.dataset.tp !== t));
  if (t === 'relatos') loadFailures();
  if (t === 'ocultos') carregarOcultos();
}
seg($('#ch-tabs'), abaCanais);
async function preencherListasCanais() {
  if (!listas.length) await carregarListas(false);
  const vistos = new Set();
  const op = listas.filter((x) => { if (vistos.has(x.acc)) return false; vistos.add(x.acc); return true; })
    .map((x) => `<option value="${x.id}">${esc(x.name)} — ${esc(x.host || 'M3U')} (${esc(x.device)})</option>`).join('');
  const v = $('#ch-lista').value;
  $('#ch-lista').innerHTML = op || '<option value="">Nenhuma lista cadastrada</option>';
  if (v) $('#ch-lista').value = v;
}
let ch = { pid: 0, canais: [], cats: {}, testes: {}, ocultos: new Set(), recusas: {} }, chFiltro = '', chSel = new Set(), chLimite = 100, testando = false, parar = false;
let chPor = null; // '' = site, mac = celular
let chRun = null; // { modo, total, feitos, ok, fora, rec, ini, mac }
const chTestando = new Set();
const TESTADOR_V = 3;
const estadoCh = (c) => { const t = ch.testes[c.id]; return !t ? 'nt' : t.ok ? 'ok' : 'fora'; };
const lerLS = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const gravarLS = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

async function carregarCanais() {
  const pid = Number($('#ch-lista').value); if (!pid) return;
  const b = $('#ch-carregar'); b.disabled = true; b.textContent = 'Carregando…';
  try {
    const r = await api('GET', { action: 'channels', pid });
    ch = { pid, canais: r.canais, cats: r.cats, testes: r.testes || {}, ocultos: new Set(r.ocultos.map(String)), recusas: {}, siteRecusa: lerLS('site_recusa_' + pid) === '1' };
    chSel.clear(); chLimite = 100; chFiltro = '';
    $$('#ch-f button').forEach((x) => x.classList.toggle('on', x.dataset.f === ''));
    $('#ch-q').value = '';
    $('#ch-cat').innerHTML = '<option value="">Todas as categorias</option>' + Object.entries(r.cats).sort((a, b) => a[1].localeCompare(b[1])).map(([id, n]) => `<option value="${esc(id)}">${esc(n)}</option>`).join('');
    $('#ch-area').hidden = false;
    escolherPorPadrao();
    desenharPor();
    desenharCanais();
    acompanharCelular(true);
  } catch (err) { aviso(err.message, 'err'); }
  b.disabled = false; b.textContent = 'Carregar canais';
}
$('#ch-carregar').addEventListener('click', carregarCanais);
$('#ch-lista').addEventListener('change', carregarCanais);

function canaisFiltrados(ignorarEstado) {
  const q = $('#ch-q').value.trim().toLowerCase(), cat = $('#ch-cat').value;
  return ch.canais.filter((c) => {
    if (cat && c.c !== cat) return false;
    if (q && !c.n.toLowerCase().includes(q)) return false;
    if (ignorarEstado) return true;
    if (chFiltro === 'oc') return ch.ocultos.has(c.id);
    if (chFiltro && estadoCh(c) !== chFiltro) return false;
    return true;
  });
}

// ---------- onde testar ----------
const ehPc = (mac) => devByMac(mac)?.kind === 'pc';
const celulares = () => devices.filter((d) => d.kind === 'celular' || d.kind === 'pc').sort((a, b) => (b.tester_at || b.status_at || 0) - (a.tester_at || a.status_at || 0));
function estadoCel(d) {
  if (!d) return { cls: 'off', t: 'Aparelho não encontrado.' };
  const aberto = d.tester_at && srvNow() - d.tester_at < 90;
  if (d.kind === 'pc') return aberto
    ? { cls: 'on', curto: 'pronto', t: 'Testador aberto no computador e pronto. O teste usa a internet de casa, que o provedor não bloqueia.' }
    : { cls: 'off', curto: 'fechado', t: `Testador fechado${d.tester_at ? ` (visto ${ago(d.tester_at)})` : ''}. Cole o comando no PowerShell do computador e deixe a janela aberta.` };
  if (aberto && (d.tester_v || 0) < TESTADOR_V) return { cls: 'warn', curto: 'app desatualizado', t: 'O app deste celular está desatualizado. Feche e abra o NexoTV nele 2 vezes para pegar a atualização.' };
  if (aberto) return { cls: 'on', curto: 'pronto', t: 'App aberto e pronto. O teste usa a internet do celular, que o provedor não bloqueia.' };
  if (d.tester_at && (d.tester_v || 0) < TESTADOR_V) return { cls: 'warn', curto: 'app desatualizado', t: 'O app deste celular está desatualizado. Abra o NexoTV, feche e abra de novo.' };
  return { cls: 'off', curto: 'app fechado', t: `App fechado (visto ${ago(d.tester_at || d.status_at || d.last_seen)}). Abra o NexoTV no celular e deixe na tela: o teste começa sozinho.` };
}
function escolherPorPadrao() {
  if (chRun) return;
  const salvo = lerLS('ch_por');
  const cels = celulares();
  if (salvo !== null && (salvo === '' || cels.some((d) => d.mac === salvo))) chPor = salvo;
  else chPor = cels[0] ? cels[0].mac : '';
}
function desenharPor() {
  if (!$('#ch-por')) return;
  const cels = celulares();
  const op = cels.map((d) => { const e = estadoCel(d); return `<button type="button" role="radio" data-por="${esc(d.mac)}" class="${chPor === d.mac ? 'on' : ''}" aria-checked="${chPor === d.mac}">
      <span class="ic">${icon(d.kind)}</span><span class="t"><b>${esc(nameOf(d))}</b><small><i class="dot ${e.cls === 'on' ? 'on' : e.cls === 'warn' ? 'warn' : ''}"></i>${esc(e.curto)}</small></span></button>`; });
  op.push(`<button type="button" role="radio" data-por="" class="${chPor === '' ? 'on' : ''}" aria-checked="${chPor === ''}">
      <span class="ic"><svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg></span><span class="t"><b>Servidor do site</b><small>${ch.siteRecusa ? '<i class="dot bad"></i>o provedor recusa' : 'sem precisar do celular'}</small></span></button>`);
  if (!cels.some((d) => d.kind === 'pc')) op.push(`<button type="button" class="add" data-pcnovo>
      <span class="ic">${ICON.pc}</span><span class="t"><b>Este computador</b><small>+ usar o PC de casa</small></span></button>`);
  $('#ch-por').innerHTML = op.join('');
  $$('#ch-por button').forEach((b) => (b.disabled = !!chRun && b.dataset.por !== chPor));
  let st;
  if (chPor === '') st = ch.siteRecusa ? { cls: 'bad', t: 'O servidor desta lista recusou os testes feitos pelo site. Use o celular.' } : { cls: '', t: 'Testa direto do servidor do site. Muitos provedores recusam: se isso acontecer, use o celular.' };
  else st = estadoCel(devByMac(chPor));
  $('#ch-por-st').className = 'ch-por-st ' + (st.cls || '');
  $('#ch-por-st').textContent = st.t;
  if (chPor && devByMac(chPor)?.kind === 'pc') $('#ch-por-st').insertAdjacentHTML('beforeend', ' <button type="button" class="linkish" data-pccmd>Ver o comando</button>');
  desenharBotaoTestar();
}
$('#ch-por-st').addEventListener('click', (e) => { if (e.target.closest('[data-pccmd]')) abrirPc(chPor); });
$('#ch-por').addEventListener('click', (e) => {
  if (e.target.closest('[data-pcnovo]')) return abrirPc('');
  const b = e.target.closest('[data-por]'); if (!b || chRun) return;
  chPor = b.dataset.por; gravarLS('ch_por', chPor);
  desenharPor(); acompanharCelular(true);
});
function desenharBotaoTestar() {
  if (!ch.pid) return;
  const n = canaisFiltrados().length;
  const s = chPor ? 4 : 3;
  $('#ch-testar').textContent = n ? `▶ Testar ${n === ch.canais.length ? 'todos os' : ''} ${n} cana${n === 1 ? 'l' : 'is'}` : 'Nenhum canal no filtro';
  $('#ch-testar').disabled = !n;
  $('#ch-eta').textContent = n ? `leva uns ${duracao(n * s)}${n > 300 ? ' · dica: filtre por categoria e teste aos poucos' : ''}` : '';
  $('#ch-go').hidden = !!chRun;
}
const duracao = (seg) => seg < 90 ? `${Math.max(1, Math.round(seg))} s` : seg < 5400 ? `${Math.round(seg / 60)} min` : `${(seg / 3600).toFixed(1).replace('.', ',')} h`;

// ---------- testador no computador (PowerShell) ----------
async function abrirPc(mac) {
  if (mac && !confirm('Gerar o comando de novo?\n\nO código muda: se o testador já estiver aberto no computador, feche aquela janela e cole o comando novo.')) return;
  let r;
  try { r = await api('POST', null, { action: 'pcnew', mac }); } catch (err) { return aviso(err.message || 'Não deu para criar o testador.', 'err'); }
  $('#pc-cmd').value = `$env:NEXOTV_TESTADOR='${r.mac}|${r.key}'; irm https://nexotv.farias.app.br/testador.ps1 | iex`;
  msg($('#pc-msg'), '');
  $('#dlg-pc').showModal();
  if (!mac) { chPor = r.mac; gravarLS('ch_por', chPor); await carregarAparelhos(); }
}
$('#pc-copiar').addEventListener('click', async () => {
  const el = $('#pc-cmd');
  try { await navigator.clipboard.writeText(el.value); } catch { el.select(); document.execCommand('copy'); }
  msg($('#pc-msg'), 'Copiado. Agora cole no PowerShell e aperte Enter.', 'ok');
});
$('#pc-fechar').addEventListener('click', () => $('#dlg-pc').close());
$('#pc-ok').addEventListener('click', () => $('#dlg-pc').close());

// ---------- tabela ----------
function origemDe(t) { const cel = / \(celular\)$/.test(t.detalhe || ''); return { cel, d: (t.detalhe || '').replace(/ \(celular\)$/, '').replace(/\.$/, '') }; }
function resultadoCh(c) {
  if (chTestando.has(c.id)) return '<span class="rs run"><i></i>Testando…</span>';
  const t = ch.testes[c.id];
  if (!t && ch.recusas[c.id]) return `<span class="rs warn"><i></i>Não deu para testar</span><span class="sub">${esc(ch.recusas[c.id])}</span>`;
  if (!t) return '<span class="rs nt"><i></i>Sem teste</span>';
  const o = origemDe(t);
  const det = t.ok ? (t.ms ? `abriu em ${(t.ms / 1000).toFixed(1).replace('.', ',')} s` : o.d) : o.d;
  return `<span class="rs ${t.ok ? 'ok' : 'bad'}"><i></i>${t.ok ? 'No ar' : 'Fora do ar'}</span><span class="sub">${esc(det)} · ${o.cel ? 'aparelho' : 'site'} · ${ago(t.at)}</span>`;
}
function linhaCh(c) {
  const oc = ch.ocultos.has(c.id);
  return `<tr class="${oc ? 'oculto' : ''}${chSel.has(c.id) ? ' sel' : ''}" data-id="${esc(c.id)}"><td class="w1"><input type="checkbox" data-sel ${chSel.has(c.id) ? 'checked' : ''} aria-label="Selecionar ${esc(c.n)}"></td>
    <td class="main">${esc(c.n)}${oc ? ' <span class="badge roxo">oculto</span>' : ''}<span class="sub">${esc(ch.cats[c.c] || c.c || '')}</span></td>
    <td data-l="Resultado" class="res">${resultadoCh(c)}</td>
    <td class="w1"><button class="mini-btn" type="button" data-t1 title="Testar só este canal" ${chRun || chTestando.has(c.id) ? 'disabled' : ''}>▶ Testar</button></td></tr>`;
}
function desenharCanais() {
  const tot = ch.canais.length;
  let ok = 0, fora = 0;
  for (const c of ch.canais) { const e = estadoCh(c); if (e === 'ok') ok++; else if (e === 'fora') fora++; }
  const qt = { '': tot, ok, fora, nt: tot - ok - fora, oc: ch.ocultos.size };
  $$('#ch-f button').forEach((b) => { b.querySelector('b').textContent = qt[b.dataset.f].toLocaleString('pt-BR'); });
  const lista = canaisFiltrados();
  const vis = lista.slice(0, chLimite);
  const todosSel = lista.length > 0 && lista.every((c) => chSel.has(c.id));
  $('#ch-list').innerHTML = lista.length
    ? `<table class="tbl tbl-ch"><thead><tr><th class="w1"><input type="checkbox" id="ch-todos" ${todosSel ? 'checked' : ''} title="Selecionar os ${lista.length} do filtro" aria-label="Selecionar todos do filtro"></th><th>Canal</th><th>Resultado</th><th></th></tr></thead><tbody>${vis.map(linhaCh).join('')}</tbody></table>`
    : `<p class="empty">${tot ? (chFiltro === 'fora' ? 'Nenhum canal fora do ar nesse filtro.' : chFiltro === 'ok' ? 'Nenhum canal no ar ainda: teste primeiro.' : 'Nenhum canal com esse filtro.') : 'Essa lista não tem canais ao vivo.'}</p>`;
  $('#ch-mais').hidden = lista.length <= chLimite;
  $('#ch-mais').textContent = `Mostrar mais (${(lista.length - chLimite).toLocaleString('pt-BR')} restantes)`;
  desenharBotaoTestar();
  selInfo();
}
function atualizarLinha(c) {
  const tr = $(`#ch-list tr[data-id="${CSS.escape(c.id)}"]`);
  if (tr) tr.outerHTML = linhaCh(c);
}
function selInfo() {
  const n = chSel.size, ocSel = [...chSel].filter((id) => ch.ocultos.has(id)).length;
  $('#ch-bulk').hidden = !n;
  $('#ch-sel').innerHTML = `<b>${n.toLocaleString('pt-BR')}</b> selecionado${n === 1 ? '' : 's'}`;
  $('#ch-ocultar').hidden = ocSel === n;
  $('#ch-mostrar').hidden = !ocSel;
}
let tBusca;
$('#ch-q').addEventListener('input', () => { clearTimeout(tBusca); tBusca = setTimeout(() => { chLimite = 100; desenharCanais(); }, 150); });
$('#ch-cat').addEventListener('change', () => { chLimite = 100; desenharCanais(); });
seg($('#ch-f'), (f) => { chFiltro = f; chLimite = 100; desenharCanais(); });
$('#ch-mais').addEventListener('click', () => { chLimite += 200; desenharCanais(); });
$('#ch-list').addEventListener('change', (e) => {
  if (e.target.id === 'ch-todos') {
    const lista = canaisFiltrados();
    lista.forEach((c) => (e.target.checked ? chSel.add(c.id) : chSel.delete(c.id)));
    return desenharCanais();
  }
  if (!e.target.matches('[data-sel]')) return;
  const tr = e.target.closest('tr'), id = tr.dataset.id;
  e.target.checked ? chSel.add(id) : chSel.delete(id);
  tr.classList.toggle('sel', e.target.checked);
  selInfo();
});
$('#ch-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-t1]'); if (!b) return;
  const c = ch.canais.find((x) => x.id === b.closest('tr').dataset.id);
  if (c) testar([c], true);
});
$('#ch-limpar').addEventListener('click', () => { chSel.clear(); desenharCanais(); });

// ---------- rodar o teste ----------
$('#ch-testar').addEventListener('click', () => testar(canaisFiltrados(), false));
async function testar(fila, um) {
  if (!fila.length || chRun) return;
  if (chPor) return testarPeloCelular(fila, um);
  if (!um && fila.length > 30 && !confirm(`Testar ${fila.length} canais pelo site? Leva uns ${duracao(fila.length * 3)}.`)) return;
  if (um) {
    const c = fila[0];
    chTestando.add(c.id); atualizarLinha(c);
    await testarUm(c);
    chTestando.delete(c.id); atualizarLinha(c); desenharCanais();
    return;
  }
  parar = false; testando = true;
  chRun = { modo: 'site', total: fila.length, feitos: 0, ok: 0, fora: 0, rec: 0, ini: Date.now() };
  chAviso('');
  let recSeguidas = 0;
  for (const c of fila) {
    if (parar) break;
    progresso();
    chTestando.add(c.id); atualizarLinha(c);
    const r = await testarUm(c);
    chTestando.delete(c.id); atualizarLinha(c);
    chRun.feitos++;
    if (r === 'ok') { chRun.ok++; recSeguidas = 0; } else if (r === 'fora') { chRun.fora++; recSeguidas = 0; } else if (r === 'rec') { chRun.rec++; recSeguidas++; }
    if (recSeguidas >= 3) {
      ch.siteRecusa = true; gravarLS('site_recusa_' + ch.pid, '1');
      const temCel = celulares().length > 0;
      chAviso(`O servidor desta lista recusou os testes feitos pelo site (bloqueia pedidos que não vêm de casa). Isso não quer dizer que os canais estão fora.${temCel ? ' Escolha um celular ou o computador em "Onde testar" e teste de novo.' : ''}`);
      break;
    }
  }
  const tot = chRun.feitos, okN = chRun.ok, foraN = chRun.fora;
  chRun = null; testando = false;
  $('#ch-prog').hidden = true;
  desenharPor(); desenharCanais();
  if (!parar && recSeguidas < 3) aviso(`Teste concluído: ${tot} canal(is) · ${okN} no ar · ${foraN} fora.`, 'ok');
}
async function testarUm(c) {
  try {
    const r = await api('POST', null, { action: 'chantest', pid: ch.pid, chave: c.id });
    if (r.estado === 'ok' || r.estado === 'fora') {
      ch.testes[c.id] = { ok: r.estado === 'ok' ? 1 : 0, ms: r.ms || 0, detalhe: r.detalhe || '', at: Math.round(srvNow()) };
      delete ch.recusas[c.id];
      if (r.estado === 'ok' && ch.siteRecusa) { ch.siteRecusa = false; gravarLS('site_recusa_' + ch.pid, '0'); }
      return r.estado;
    }
    ch.recusas[c.id] = r.recusado ? 'o servidor recusou o teste pelo site' : (r.detalhe || '');
    return 'rec';
  } catch (err) { ch.recusas[c.id] = err.message; return 'erro'; }
}
function progresso(msg) {
  if (!chRun) return;
  $('#ch-prog').hidden = false; $('#ch-go').hidden = true;
  const r = chRun, pct = r.total ? Math.min(100, (r.feitos / r.total) * 100) : 0;
  const d = r.mac ? devByMac(r.mac) : null;
  $('#ch-prog-t').textContent = r.modo === 'cel' ? `Testando pelo ${d?.kind === 'pc' ? 'computador' : 'celular'} ${d ? nameOf(d) : ''}` : 'Testando pelo site';
  const passou = (Date.now() - r.ini) / 1000, porCanal = r.feitos > 2 ? passou / r.feitos : (r.modo === 'cel' ? 4 : 3);
  const resta = (r.total - r.feitos) * porCanal;
  $('#ch-prog-n').innerHTML = `<b>${r.feitos.toLocaleString('pt-BR')}</b> de ${r.total.toLocaleString('pt-BR')}`
    + `<span class="k ok">${r.ok} no ar</span><span class="k bad">${r.fora} fora</span>${r.rec ? `<span class="k warn">${r.rec} recusados</span>` : ''}`
    + (r.feitos < r.total ? `<span class="muted">falta ~${duracao(resta)}</span>` : '');
  $('#ch-prog-u').style.width = pct + '%';
  $('#ch-prog-msg').textContent = msg || (r.modo === 'cel' ? (d?.kind === 'pc' ? 'Deixe a janela do PowerShell aberta até terminar.' : 'Deixe o NexoTV aberto na tela do celular até terminar.') + ' Os resultados aparecem aqui sozinhos.' : 'Não feche esta página até terminar.');
  $('#ch-prog-msg').className = 'ch-prog-msg' + (msg && /parou|fechado|desatualizado/i.test(msg) ? ' warn' : '');
  $$('#ch-por button').forEach((b) => (b.disabled = b.dataset.por !== chPor));
}
$('#ch-parar').addEventListener('click', () => {
  parar = true;
  if (chRun && chRun.modo === 'cel') api('POST', null, { action: 'jobstop', mac: chRun.mac }).catch(() => {});
  $('#ch-parar').textContent = 'Parando…'; $('#ch-parar').disabled = true;
  setTimeout(() => { $('#ch-parar').textContent = 'Parar'; $('#ch-parar').disabled = false; }, 2000);
});
function chAviso(t) { $('#ch-aviso').textContent = t || ''; $('#ch-aviso').hidden = !t; }

async function ocultar(on) {
  const ids = [...chSel].filter((id) => ch.ocultos.has(id) !== on);
  if (!ids.length) return;
  if (on && !confirm(`Ocultar ${ids.length} canal(is)? Eles somem da TV e do celular de quem usa essa lista (na próxima vez que o app abrir).`)) return;
  const itens = ids.map((id) => ({ id, n: (ch.canais.find((c) => c.id === id) || {}).n || '' }));
  try {
    await api('POST', null, { action: 'chanhide', pid: ch.pid, itens, on });
    ids.forEach((id) => (on ? ch.ocultos.add(id) : ch.ocultos.delete(id)));
    chSel.clear(); desenharCanais();
    aviso(`${ids.length} canal(is) ${on ? 'ocultado(s)' : 'visível(is) de novo'}.`, 'ok');
  } catch (err) { aviso(err.message, 'err'); }
}
$('#ch-ocultar').addEventListener('click', () => ocultar(true));
$('#ch-mostrar').addEventListener('click', () => ocultar(false));

// ---------- teste pelo celular (internet de casa: o provedor não recusa) ----------
let celTimer = 0, celDesde = 0, celVistos = new Set();
async function testarPeloCelular(fila, um) {
  const mac = chPor, d = devByMac(mac), e = estadoCel(d);
  if (!um && !confirm(`Pedir ao ${d?.kind === 'pc' ? 'computador' : 'celular'} "${d ? nameOf(d) : mac}" para testar ${fila.length} canal(is)?\n\n${d?.kind === 'pc' ? 'Deixe a janela do PowerShell aberta' : 'Deixe o NexoTV aberto na tela'} até terminar (leva uns ${duracao(fila.length * 4)}).${e.cls !== 'on' ? '\n\nAgora: ' + e.t : ''}`)) return;
  try {
    await api('POST', null, { action: 'jobcreate', mac, pid: ch.pid, ids: fila.map((c) => c.id) });
    fila.forEach((c) => delete ch.recusas[c.id]);
    if (um) { chTestando.add(fila[0].id); atualizarLinha(fila[0]); }
    acompanharCelular(true);
  } catch (err) { aviso(err.message, 'err'); }
}
async function acompanharCelular(inicio) {
  clearTimeout(celTimer);
  const mac = chPor;
  if (!mac || !ch.pid || viewAtual !== 'canais') { if (chRun && chRun.modo === 'cel') { chRun = null; testando = false; $('#ch-prog').hidden = true; } return; }
  try {
    const r = await api('GET', { action: 'jobstatus', mac, ...(celDesde && !inicio ? { desde: celDesde } : {}) });
    if (r.now) clockSkew = r.now - Date.now() / 1000;
    const d = devByMac(mac);
    if (d && r.tester) { d.tester_at = r.tester.at; d.tester_v = r.tester.v; }
    const j = r.job;
    const novos = Object.keys(r.testes || {});
    if (j && j.pid === ch.pid) Object.assign(ch.testes, r.testes);
    if (r.now) celDesde = r.now - 5;
    const ativo = j && j.pid === ch.pid && !j.fim && !j.parar;
    const contar = () => { for (const id of novos) { if (celVistos.has(id)) continue; celVistos.add(id); chTestando.delete(id); if (r.testes[id].ok) chRun.ok++; else chRun.fora++; } };
    if (!ativo) {
      if (chRun && chRun.modo === 'cel') { contar(); chRun.feitos = j ? j.feitos : chRun.feitos; fimCelular(j); }
      else if (inicio) desenharPor();
      if (novos.length) desenharCanais();
      return;
    }
    if (!chRun) { chRun = { modo: 'cel', mac, total: j.total, feitos: j.feitos, ok: 0, fora: 0, rec: 0, ini: Date.now() - j.feitos * 4000 }; celVistos = new Set(); testando = true; chAviso(''); desenharPor(); }
    chRun.total = j.total; chRun.feitos = j.feitos;
    contar();
    chRun.rec = Math.max(0, j.feitos - chRun.ok - chRun.fora);
    const e = estadoCel(d), parado = (r.now || srvNow()) - j.updated_at > 60;
    progresso(e.cls === 'warn' ? e.t : !parado ? '' : j.feitos ? (ehPc(mac) ? 'O computador parou de mandar resultados. Confira se a janela do PowerShell continua aberta: ele continua de onde parou.' : 'O celular parou de mandar resultados. Confira se o NexoTV está aberto na tela, com a tela ligada: ele continua de onde parou.') : `Esperando o ${ehPc(mac) ? 'computador' : 'celular'}. ${e.cls === 'on' ? 'Começa em instantes.' : e.t}`);
    if (novos.length) desenharCanais();
    celTimer = setTimeout(() => acompanharCelular(false), 4000);
  } catch { celTimer = setTimeout(() => acompanharCelular(false), 8000); }
}
function fimCelular(j) {
  const r = chRun;
  chRun = null; testando = false; celDesde = 0; chTestando.clear();
  $('#ch-prog').hidden = true;
  if (j && j.fim && j.feitos < j.total) chAviso(`${r && ehPc(r.mac) ? 'O computador' : 'O celular'} parou: o servidor da lista recusou 5 testes seguidos também pela internet de casa. Provavelmente todas as telas da conta estão em uso: tente com ninguém assistindo.`);
  else if (j && j.parar) chAviso('');
  else if (j && j.fim && r && r.total > 1) aviso(`Teste pelo ${ehPc(r.mac) ? 'computador' : 'celular'} concluído: ${j.feitos} canal(is) · ${r.ok} no ar · ${r.fora} fora.`, 'ok');
  desenharPor(); desenharCanais();
}

let ocultosTodos = [];
async function carregarOcultos() {
  $('#hid-list').innerHTML = '<p class="empty">Carregando…</p>';
  try {
    const r = await api('GET', { action: 'hidden' });
    ocultosTodos = r.ocultos;
    $('#nav-ca').textContent = r.ocultos.length || '';
    $('#hid-list').innerHTML = tabela('', ['Canal', 'Lista', 'Ocultado', ''], r.ocultos.map((x, i) => `<tr><td class="main">${esc(x.nome || x.stream_id)}</td>
      <td data-l="Lista">${esc(x.lista)}</td><td data-l="Ocultado">${fmt(x.at)}</td>
      <td class="w1"><div class="acts"><button class="mini-btn" type="button" data-mostrar="${i}">Mostrar de novo</button></div></td></tr>`), 'Nenhum canal oculto.');
  } catch (err) { $('#hid-list').innerHTML = `<p class="empty err-txt">${esc(err.message)}</p>`; }
}
$('#hid-list').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-mostrar]'); if (!b) return;
  const x = ocultosTodos[+b.dataset.mostrar];
  try { await api('POST', null, { action: 'chanhide', pid: x.pid, sig: x.sig, itens: [{ id: x.stream_id }], on: false }); carregarOcultos(); if (ch.pid === x.pid) ch.ocultos.delete(x.stream_id); }
  catch (err) { aviso(err.message, 'err'); }
});

// canais que caíram nos aparelhos (vem no backup)
let falhas = [], bloqueios = [];
const bloqueada = (x) => x.cat_id && bloqueios.some((b) => b.sig === x.sig && b.cat_id === x.cat_id);
function desenharFalhas() {
  $('#fail-list').innerHTML = tabela('', ['Canal', 'Categoria', 'Onde', '#Quedas', 'Última', ''], falhas.map((x, i) => `<tr>
    <td class="main">${esc(x.channel)}<span class="teste-res ${x.teste ? x.teste.cls : ''}">${x.teste ? esc(x.teste.txt) : ''}</span></td>
    <td data-l="Categoria">${x.cat ? esc(x.cat) + (bloqueada(x) ? ' <span class="badge bad">bloqueada</span>' : '') : '<span class="muted">descobrindo…</span>'}</td>
    <td data-l="Onde">${esc(x.device)}<span class="sub">${esc(x.list)}</span></td>
    <td data-l="Quedas" class="num">${x.n}</td><td data-l="Última">${x.at ? fmt(x.at) : '—'}</td>
    <td class="full"><div class="acts"><button class="mini-btn" data-testar="${i}" type="button">▶ Testar</button>${x.cat_id ? `<button class="mini-btn ${bloqueada(x) ? '' : 'perigo'}" data-bloq="${i}" type="button">${bloqueada(x) ? 'Desbloquear categoria' : '⊘ Bloquear categoria'}</button>` : ''}</div></td></tr>`),
  'Nenhum canal caiu nesse período.');
}
async function loadFailures() {
  $('#fail-list').innerHTML = '<p class="empty">Carregando…</p>';
  try {
    const r = await api('GET', { action: 'failures', days: $('#fail-days').value });
    falhas = r.rows; bloqueios = r.blocks || [];
    desenharFalhas();
    const porLista = new Map();
    falhas.forEach((x) => { if (!x.cat && x.pid) { if (!porLista.has(x.pid)) porLista.set(x.pid, []); porLista.get(x.pid).push(String(x.chave)); } });
    for (const [pid, chaves] of porLista) {
      try {
        const c = await api('POST', null, { action: 'chaninfo', pid, chaves });
        falhas.forEach((x) => { if (x.pid === pid && c.cats[String(x.chave)]) { x.cat = c.cats[String(x.chave)].nome; x.cat_id = c.cats[String(x.chave)].id; } });
      } catch { falhas.forEach((x) => { if (x.pid === pid && !x.cat) x.cat = 'não deu para descobrir'; }); }
      desenharFalhas();
    }
  } catch { $('#fail-list').innerHTML = ''; }
}
$('#fail-list').addEventListener('click', async (e) => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.testar != null) {
    const x = falhas[+t.dataset.testar];
    t.disabled = true; x.teste = { cls: '', txt: 'testando…' }; desenharFalhas();
    try {
      const r = await api('POST', null, { action: 'chantest', pid: x.pid, chave: x.chave });
      x.teste = { cls: r.estado === 'ok' ? 'ok' : r.estado === 'fora' ? 'bad' : '', txt: (r.estado === 'ok' ? '✓ no ar · ' : r.estado === 'fora' ? '✕ fora do ar · ' : '? ') + (r.detalhe || '') };
    } catch (err) { x.teste = { cls: 'bad', txt: err.message }; }
    desenharFalhas();
  }
  if (t.dataset.bloq != null) {
    const x = falhas[+t.dataset.bloq], on = !bloqueada(x);
    if (on && !confirm(`Bloquear a categoria "${x.cat}" da lista "${x.list}"?\nEla some do app nos celulares com essa lista (na próxima vez que abrirem).`)) return;
    try {
      await api('POST', null, { action: 'catblock', sig: x.sig, cat_id: x.cat_id, cat: x.cat, on });
      bloqueios = on ? [...bloqueios, { sig: x.sig, cat_id: x.cat_id, cat: x.cat }] : bloqueios.filter((b) => !(b.sig === x.sig && b.cat_id === x.cat_id));
      desenharFalhas();
    } catch (err) { aviso(err.message, 'err'); }
  }
});
$('#fail-days').addEventListener('change', loadFailures);

// ---------- assistidos ----------
const KIND_AS = { live: 'Canal', vod: 'Filme', episode: 'Série' };
const tempoVisto = (s) => (s < 60 ? '< 1 min' : fmtDur(s));
const DIA_S = 86400, FUSO = 10800; // dias do calendário em Brasília
const rotuloDia = (dia, hoje) => dia === hoje ? 'Hoje' : dia === hoje - 1 ? 'Ontem'
  : new Date((dia * DIA_S + FUSO + 43200) * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
function grafico(w, dias) {
  const mapa = new Map(w.porDia.map((x) => [x.dia, x]));
  const max = Math.max(60, ...w.porDia.map((x) => x.seg));
  const passo = dias > 31 ? 10 : dias > 7 ? 5 : 1;
  let barras = '';
  for (let i = dias - 1; i >= 0; i--) {
    const dia = w.hoje - i, x = mapa.get(dia), seg = x ? x.seg : 0;
    const rot = (i % passo === 0) ? rotuloDia(dia, w.hoje) : '';
    barras += `<div class="bar${seg ? '' : ' zero'}" title="${esc(rotuloDia(dia, w.hoje))}: ${esc(tempoVisto(seg))}"><span class="bar-v">${seg && dias <= 14 ? esc(tempoVisto(seg)) : ''}</span><i data-h="${Math.max(seg ? 3 : 0, Math.round((seg / max) * 100))}"></i><em>${esc(rot)}</em></div>`;
  }
  const total = w.porDia.reduce((a, x) => a + x.seg, 0);
  return total || w.porDia.length ? `<div class="chart c${dias > 31 ? 'l' : dias > 7 ? 'm' : 's'}">${barras}</div>` : '<p class="empty">Nada assistido nesse período.</p>';
}
function rankTitulos(topo) {
  if (!topo.length) return '<p class="empty">Nada assistido nesse período.</p>';
  const max = Math.max(...topo.map((x) => x.seg), 1);
  return topo.map((x, i) => `<div class="rk"><span class="rk-n">${i + 1}</span><span class="rk-t"><b>${esc(x.t)}</b><small>${KIND_AS[x.k] || 'Vídeo'} · ${tempoVisto(x.seg)}${x.aparelhos > 1 ? ` · ${x.aparelhos} aparelhos` : ''}</small><span class="rk-bar"><u data-w="${Math.round((x.seg / max) * 100)}"></u></span></span></div>`).join('');
}
let as = { days: 7, k: '', linhas: [] };
// minutagem: trechos do vídeo vistos em cada sessão (tr = [[de, até, hora]]). Sessões antigas (sem tr) = estimativa pelo tempo
const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const hm = (t) => new Date(t * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const vistoDe = (x) => (x.visto != null && x.tr ? x.visto : x.fim - x.ini);
function trechosDe(x) {
  if (x.k === 'live' || !(x.dur > 0)) return { segs: [], aprox: false };
  if (x.tr && x.tr.length) return { segs: x.tr.map((t) => [t[0], Math.max(t[0], t[1]), t[2] || 0, t[3] || 0]).filter((t, i, a) => t[1] - t[0] >= (Array.isArray(x.ev) ? 2 : 5) || a.length === 1), aprox: false };
  return { segs: [[Math.max(0, x.pos - (x.fim - x.ini)), x.pos, x.ini, 0]], aprox: true };
}
const pctDe = (v, dur) => Math.max(0, Math.min(100, (v / dur) * 100)).toFixed(2);
// barra do vídeo inteiro: roxo = trechos vistos, traço branco = onde parou
function barraTl(segs, dur, pos, { aprox = false } = {}) {
  const tr = (t) => `<i class="tl-v${t[3] === 2 ? ' m2' : t[3] === 9 ? ' m9' : ''}" data-x="${pctDe(t[0], dur)}" data-w="${Math.max(0.6, pctDe(t[1] - t[0], dur))}" title="${MODO_TR[t[3] || 0]}${mmss(t[0])} – ${mmss(t[1])}"></i>`;
  return `<span class="tl${aprox ? ' aprox' : ''}">${segs.map(tr).join('')}${pos != null ? `<b class="tl-pos" data-x="${pctDe(pos, dur)}"></b>` : ''}</span>`;
}
const MODO_TR = { 0: '', 2: '2× · ', 9: 'pulando · ' };
// análise da sessão: voltas para trás, saltos, trechos revistos (o que passou de novo na tela) e a sequência do que aconteceu
// como foi o pulo (só no celular/PC novos: eles avisam cada pulo na hora)
const COMO_TXT = { seta: 'seta/botão', toque: 'toque duplo', barra: 'barra', arrastar: 'arrastou no vídeo', abertura: 'pular abertura', outro: '' };
const tempoPausa = (s) => (s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : fmtDur(s));
const hms = (t) => new Date(t * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
// análise da sessão: voltas para trás, saltos, trechos revistos e a sequência do que aconteceu.
// Com ev (sessão exata) os pulos vêm do app; sem ev, deduzidos pela diferença entre os trechos (~1 min).
function analisar(segs, ev) {
  let voltas = [], saltos = [];
  const rev = [], vistos = [];
  if (Array.isArray(ev)) {
    for (const e of ev) {
      if (e[4] || e[3] === 'pausa') continue; // toque que faz parte de um trecho "pulando" / pausa
      const o = { de: e[1], para: e[2], em: e[0], como: e[3] };
      if (e[2] < e[1] - 1) voltas.push(o); else if (e[2] > e[1] + 1) saltos.push(o);
    }
  }
  for (let i = 0; i < segs.length; i++) {
    const t = segs[i];
    if (!Array.isArray(ev) && i > 0) {
      const ant = segs[i - 1][1];
      if (t[0] < ant - 5) voltas.push({ de: ant, para: t[0], em: t[2], como: '' });
      else if (t[0] > ant + 20) saltos.push({ de: ant, para: t[0], em: t[2], como: '' });
    }
    for (const v of vistos) { const a = Math.max(t[0], v[0]), b = Math.min(t[1], v[1]); if (b - a >= 3) rev.push([a, b]); }
    vistos.push([t[0], t[1]]);
  }
  const revUn = [];
  for (const r of rev.sort((a, b) => a[0] - b[0])) { const l = revUn[revUn.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else revUn.push([...r]); }
  const toques = Array.isArray(ev) ? ev.filter((e) => e[4]).length : 0;
  return { voltas, saltos, toques, rev: revUn, revSeg: revUn.reduce((a, r) => a + r[1] - r[0], 0) };
}
// "2 pela seta/botão, 1 pela barra"
function porComo(lista) {
  const c = {};
  for (const e of lista) if (COMO_TXT[e.como]) c[e.como] = (c[e.como] || 0) + 1;
  const p = Object.entries(c).map(([k, n]) => `${n} ${k === 'abertura' ? 'no' : 'pel' + (k === 'barra' || k === 'seta' ? 'a' : 'o')} ${COMO_TXT[k]}`);
  return p.length ? ` <small>(${p.join(', ')})</small>` : '';
}
function resumoTr(x) {
  const { segs, aprox } = trechosDe(x);
  if (!segs.length) return '';
  const exato = Array.isArray(x.ev);
  const hora = exato ? hms : hm;
  const fimPct = Math.round((x.pos / x.dur) * 100);
  const soma = (m) => segs.filter((t) => (t[3] || 0) === m).reduce((a, t) => a + t[1] - t[0], 0);
  const direto = soma(0), dois = soma(2), pulando = soma(9);
  const an = aprox ? { voltas: [], saltos: [], toques: 0, rev: [], revSeg: 0 } : analisar(segs, x.ev);
  const ini = Math.min(...segs.map((t) => t[0])), fim = Math.max(...segs.map((t) => t[1]));
  // números da sessão (só o que aconteceu)
  const st = [`<span class="st"><i>▶</i>direto <b>${tempoVisto(direto)}</b></span>`];
  if (dois) st.push(`<span class="st m2"><i>2×</i><b>${tempoVisto(dois)}</b> do filme</span>`);
  if (pulando) st.push(`<span class="st m9"><i>»</i>pulando <b>${tempoVisto(pulando)}</b> do filme${an.toques ? ` <small>(${an.toques} toques)</small>` : ''}</span>`);
  if (an.voltas.length) st.push(`<span class="st rw"><i>↶</i>voltou <b>${an.voltas.length}×</b>${porComo(an.voltas)}${an.revSeg >= 5 ? ` · reviu <b>${tempoVisto(an.revSeg)}</b>` : ''}</span>`);
  const nPz = exato ? x.ev.filter((e) => e[3] === 'pausa') : [];
  if (nPz.length) st.push(`<span class="st pz"><i>❚❚</i>pausou <b>${nPz.length}×</b> <small>(${tempoPausa(nPz.reduce((a, e) => a + (e[5] || 0), 0))})</small></span>`);
  if (an.saltos.length) st.push(`<span class="st sl"><i>↷</i>avançou <b>${an.saltos.length}×</b>${porComo(an.saltos)}</span>`);
  // barra: trechos por modo, revisto por cima, setinhas onde voltou
  const marcas = an.rev.map((r) => `<i class="tl-rv" data-x="${pctDe(r[0], x.dur)}" data-w="${Math.max(0.6, pctDe(r[1] - r[0], x.dur))}" title="revisto ${mmss(r[0])} – ${mmss(r[1])}"></i>`).join('')
    + an.voltas.map((v) => `<b class="tl-rw" data-x="${pctDe(v.para, x.dur)}" title="voltou ${mmss(v.de)} → ${mmss(v.para)}"></b>`).join('');
  const barra = barraTl(segs, x.dur, x.pos, { aprox }).replace(/<\/span>$/, `${marcas}</span>`);
  // sequência: trechos e pulos na ordem em que aconteceram
  const linhas = [];
  const pulo = (e, tipo) => {
    const c = COMO_TXT[e.como] ? ` <small>· ${COMO_TXT[e.como]}</small>` : '';
    return tipo === 'rw' ? ['rw', e.em, `Voltou <b>${mmss(e.de)} → ${mmss(e.para)}</b>${c}`, `−${mmss(e.de - e.para)}`]
      : ['sl', e.em, `${e.como === 'abertura' ? 'Pulou abertura' : 'Avançou'} <b>${mmss(e.de)} → ${mmss(e.para)}</b>${c}`, `+${mmss(e.para - e.de)}`];
  };
  const pulos = [...an.voltas.map((e) => [e, 'rw']), ...an.saltos.map((e) => [e, 'sl'])];
  const pausas = exato ? x.ev.filter((e) => e[3] === 'pausa') : [];
  segs.forEach((t, i) => {
    const m = t[3] || 0;
    const nome = m === 2 ? 'Em 2×' : m === 9 ? 'Pulando' : i === 0 ? 'Começou' : 'Assistiu';
    const linha = [m === 2 ? 'm2' : m === 9 ? 'm9' : 'v', t[2], `${nome} <b>${mmss(t[0])} – ${mmss(t[1])}</b>${m === 9 && an.toques ? ' <small>· seta/toque duplo seguidos</small>' : ''}`, t[1] > t[0] ? mmss(t[1] - t[0]) : ''];
    if (exato) linhas.push(linha);
    else {
      const v = an.voltas.find((e) => e.em === t[2] && e.para === t[0]);
      const sl = an.saltos.find((e) => e.em === t[2] && e.para === t[0]);
      if (v) linhas.push(pulo(v, 'rw'));
      if (sl) linhas.push(pulo(sl, 'sl'));
      linhas.push(linha);
    }
  });
  if (exato) { pulos.forEach(([e, tipo]) => linhas.push(pulo(e, tipo))); pausas.forEach((e) => linhas.push(['pz', e[0], `Pausou em <b>${mmss(e[1])}</b>`, tempoPausa(e[5] || 0)])); linhas.sort((a, b) => a[1] - b[1] || (a[0] === 'rw' || a[0] === 'sl' ? -1 : 1)); }
  linhas.push(['fim', x.fim, fimPct >= 92 ? '<b>Terminou</b>' : `Parou em <b>${mmss(x.pos)}</b> de ${mmss(x.dur)}`, `${fimPct}%`]);
  const n = linhas.length - 1;
  const seq = aprox ? '' : `<details class="tr-seq-d"${segs.length > 1 || pulos.length ? ' open' : ''}><summary>O que aconteceu (${n} ${n === 1 ? 'item' : 'itens'})</summary><ol class="tr-seq${exato ? ' ex' : ''}">${linhas.map((l) => `<li class="${l[0]}"><span class="sq-h">${l[1] ? hora(l[1]) : ''}</span><span class="sq-i"></span><span class="sq-t">${l[2]}</span><span class="sq-d">${l[3]}</span></li>`).join('')}</ol></details>`;
  return `<div class="tr-wrap">
    <div class="tr-bar">${barra}<span class="tr-ends"><span>0:00</span><span>${aprox ? '' : `passou por ${mmss(ini)} → ${mmss(fim)}`}</span><span>${mmss(x.dur)}</span></span></div>
    <div class="tr-st">${aprox ? `<span class="st"><i>≈</i>${mmss(ini)} – ${mmss(fim)}</span>` : st.join('')}<span class="tr-fim">${fimPct >= 92 ? 'Terminou' : `Parou em <b>${mmss(x.pos)}</b> (${fimPct}%)`}</span></div>
    ${seq}
    ${aprox ? '<p class="tr-aviso">Sessão antiga: trecho estimado pelo tempo assistido.</p>' : !exato ? '<p class="tr-aviso">Minutagem aproximada (avisos a cada ~1 min).</p>' : ''}
  </div>`;
}
function cartaoAs(x) {
  const d = devByMac(x.mac) || { mac: x.mac, label: x.label, kind: x.kind };
  const v = vistoDe(x);
  return `<article class="as-card">
    <div class="as-top">
      <span class="np-tag ${x.k === 'live' ? 'live' : ''}">${KIND_AS[x.k] || 'Vídeo'}</span>
      <span class="as-tit"><b>${esc(x.t)}</b>${x.s ? `<small>${esc(x.s)}</small>` : ''}</span>
      <button class="linkish as-ap" type="button" data-ap="${esc(x.mac)}">${icon(d.kind)}<span>${esc(nameOf(d))}</span></button>
    </div>
    <div class="as-meta"><span>${hm(x.ini)} → ${hm(x.fim)}</span>${Array.isArray(x.ev) ? '<span class="ex-tag">minutagem exata</span>' : ''}<span>assistiu <b>${tempoVisto(v)}</b></span>${x.fim - x.ini - v > 90 ? `<span class="muted">${tempoVisto(x.fim - x.ini - v)} pausado</span>` : ''}</div>
    ${resumoTr(x)}
  </article>`;
}
function listaAs(linhas, hoje) {
  if (!linhas.length) return '<p class="empty">Nada assistido com esse filtro. O registro começa quando alguém assiste com o app atualizado.</p>';
  let html = '<div class="tr-leg"><span><i class="lg v"></i>visto</span><span><i class="lg m2"></i>2×</span><span><i class="lg m9"></i>pulando (setas)</span><span><i class="lg rv"></i>revisto</span><span><i class="lg rw"></i>voltou para</span><span><i class="lg fim"></i>onde parou</span><span>buraco = saltou (arrastou a barra)</span></div>', dia = null;
  for (const x of linhas) {
    const dd = Math.floor((x.ini - FUSO) / DIA_S);
    if (dd !== dia) { if (dia !== null) html += '</div>'; dia = dd; html += `<h3 class="as-dia">${esc(rotuloDia(dd, hoje))}</h3><div class="as-grupo">`; }
    html += cartaoAs(x);
  }
  return html + '</div>';
}
async function carregarAssistidos() {
  const p = { action: 'watched', days: as.days };
  if (as.k) p.k = as.k;
  if ($('#as-dev').value) p.mac = $('#as-dev').value;
  if ($('#as-q').value.trim()) p.q = $('#as-q').value.trim();
  if (!as.linhas.length) $('#as-list').innerHTML = '<p class="empty">Carregando…</p>';
  try {
    const w = await api('GET', p);
    as.linhas = w.linhas;
    const t = w.tot || {};
    const k = (b, s, small) => `<div class="kpi kpi-st"><b>${b}</b><span>${s}</span>${small ? `<small>${small}</small>` : ''}</div>`;
    const periodo = as.days === 1 ? 'hoje' : `nos últimos ${as.days} dias`;
    $('#as-kpis').innerHTML = k(tempoVisto(t.seg || 0), 'Tempo assistido', periodo)
      + k(t.n || 0, 'Sessões', t.n ? `média de ${tempoVisto((t.seg || 0) / t.n)}` : '')
      + k(t.titulos || 0, 'Títulos diferentes', '')
      + k(t.aparelhos || 0, 'Aparelhos', '');
    $('#as-sub').textContent = `O que foi assistido ${periodo}. Guarda 90 dias.`;
    const dias = as.days === 1 ? 7 : as.days;
    $('#as-chart').innerHTML = grafico(as.days === 1 ? { ...w, porDia: w.porDia } : w, dias);
    $('#as-top').innerHTML = rankTitulos(w.topo);
    const maxA = Math.max(...w.porAparelho.map((x) => x.seg), 1);
    $('#as-devs-p').hidden = !!$('#as-dev').value || w.porAparelho.length < 2;
    $('#as-devs').innerHTML = w.porAparelho.map((x) => { const d = devByMac(x.mac) || x; return `<button class="rk rk-dev" type="button" data-ap="${esc(x.mac)}"><span class="ic-dev">${icon(d.kind)}</span><span class="rk-t"><b>${esc(nameOf(d))}</b><small>${tempoVisto(x.seg)} · ${x.n} sessão(ões)</small><span class="rk-bar"><u data-w="${Math.round((x.seg / maxA) * 100)}"></u></span></span></button>`; }).join('');
    $('#as-list').innerHTML = listaAs(w.linhas, w.hoje);
    $('#nav-as').textContent = '';
  } catch (err) { $('#as-list').innerHTML = `<p class="empty err-txt">${esc(err.message)}</p>`; }
}
seg($('#as-dias'), (f) => { as.days = Number(f); carregarAssistidos(); });
seg($('#as-k'), (f) => { as.k = f; carregarAssistidos(); });
$('#as-dev').addEventListener('change', carregarAssistidos);
let tAs;
$('#as-q').addEventListener('input', () => { clearTimeout(tAs); tAs = setTimeout(carregarAssistidos, 300); });
['#as-list', '#as-devs'].forEach((sel) => $(sel).addEventListener('click', (e) => {
  const ap = e.target.closest('[data-ap]');
  if (ap) openDev(devByMac(ap.dataset.ap), 'vistos');
}));
$('#as-csv').addEventListener('click', () => {
  if (!as.linhas.length) return aviso('Nada para exportar.');
  const c = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const linhas = [['inicio', 'fim', 'tipo', 'titulo', 'detalhe', 'aparelho', 'mac', 'minutos_assistidos', 'trechos', 'parou_em', 'duracao'].join(';')]
    .concat(as.linhas.map((x) => [fmt(x.ini), fmt(x.fim), KIND_AS[x.k] || x.k, x.t, x.s, nameOf(devByMac(x.mac) || x), x.mac, Math.round(vistoDe(x) / 60), trechosDe(x).segs.map((t) => `${t[3] === 2 ? '2x ' : t[3] === 9 ? 'pulando ' : ''}${mmss(t[0])}-${mmss(t[1])}`).join(' | '), x.dur ? mmss(x.pos) : '', x.dur ? mmss(x.dur) : ''].map(c).join(';')));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + linhas.join('\n')], { type: 'text/csv' }));
  a.download = `nexotv-assistidos-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

// aba do aparelho: um cartão por filme/episódio; a barra junta todas as sessões (o que já foi visto do vídeo)
function gruposVistos(linhas) {
  const m = new Map();
  for (const x of linhas) { const c = `${x.k}|${x.t}|${x.s}`; if (!m.has(c)) m.set(c, []); m.get(c).push(x); }
  return [...m.values()].slice(0, 40).map((ss) => {
    const u = ss[0], visto = ss.reduce((a, x) => a + vistoDe(x), 0);
    const dur = Math.max(...ss.map((x) => x.dur || 0));
    let cob = '', barra = '';
    if (u.k !== 'live' && dur > 0) {
      const todos = ss.flatMap((x) => trechosDe(x).segs);
      const juntar = (lista) => { const un = []; for (const t of [...lista].sort((a, b) => a[0] - b[0])) { const l = un[un.length - 1]; if (l && t[0] <= l[1] + 10) l[1] = Math.max(l[1], t[1]); else un.push([t[0], t[1]]); } return un; };
      const pctDe2 = (un) => Math.min(100, Math.round((un.reduce((a, t) => a + t[1] - t[0], 0) / dur) * 100));
      const tudo = juntar(todos), direto = juntar(todos.filter((t) => (t[3] || 0) !== 9));
      const pT = pctDe2(tudo), pD = pctDe2(direto);
      const nV = ss.reduce((a, x) => a + (trechosDe(x).aprox ? 0 : analisar(trechosDe(x).segs, x.ev).voltas.length), 0);
      cob = `<small class="vg-cob">${pD}% visto${pT > pD ? ` · ${pT}% passou na tela (com pulos)` : ''}${nV ? ` · voltou ${nV}×` : ''} · parou em ${mmss(u.pos)} de ${mmss(dur)}</small>`;
      const camadas = [...juntar(todos.filter((t) => t[3] === 9)).map((t) => [...t, 0, 9]), ...juntar(todos.filter((t) => t[3] === 2)).map((t) => [...t, 0, 2]), ...juntar(todos.filter((t) => !t[3])).map((t) => [...t, 0, 0])];
      barra = `<div class="tr-bar">${barraTl(camadas, dur, u.pos, { aprox: ss.every((x) => trechosDe(x).aprox) })}</div>`;
    }
    const sessoes = ss.map((x) => {
      const { segs, aprox } = trechosDe(x);
      const tr = segs.length ? segs.map((t) => `${aprox ? '≈ ' : ''}${t[3] === 2 ? '2× ' : t[3] === 9 ? 'pulando ' : ''}${mmss(t[0])}–${mmss(t[1])}`).join(', ') : 'ao vivo';
      return `<li><span>${new Date(x.ini * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hm(x.ini)}</span><span class="vg-tr">${tr}</span><b>${tempoVisto(vistoDe(x))}</b></li>`;
    }).join('');
    return `<details class="vg"><summary><span class="bk-t"><b>${esc(u.t)}</b><small>${KIND_AS[u.k] || 'Vídeo'}${u.s ? ' · ' + esc(u.s) : ''} · ${fmt(u.fim)}</small>${cob}</span><span class="vt">${tempoVisto(visto)}<small>${ss.length === 1 ? '1 sessão' : ss.length + ' sessões'}</small></span></summary>${barra}<ul class="vg-s">${sessoes}</ul></details>`;
  });
}
// assistidos de um aparelho (aba do painel lateral)
async function carregarVistos(mac) {
  $('#dlg-vistos').innerHTML = '<p class="muted small">Carregando…</p>';
  try {
    const w = await api('GET', { action: 'watched', days: 30, mac });
    if (!cur || cur.mac !== mac) return;
    $('#dlg-vistos').innerHTML = w.linhas.length
      ? `<p class="muted small">${tempoVisto(w.linhas.reduce((a, x) => a + vistoDe(x), 0))} em ${w.tot.n} sessão(ões) · ${w.tot.titulos} título(s) · toque para ver as sessões</p><div class="bk-list">${gruposVistos(w.linhas).join('')}</div>`
      : '<p class="muted small">Nada assistido nos últimos 30 dias.</p>';
  } catch { $('#dlg-vistos').innerHTML = ''; }
}
$('#vistos-todos').addEventListener('click', () => { $('#as-dev').value = cur.mac; $('#dlg').close(); ir('assistidos'); });

// ---------- categorias ocultas por aparelho ----------
const dc = { carregado: '', tipo: 'live', cats: [], ocultas: new Set(), daLista: new Set(), sel: new Set(), filtro: '' };
function prepararCats() {
  $('#dc-lista').innerHTML = curLists.length ? curLists.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('') : '<option value="">Nenhuma lista neste aparelho</option>';
  if (curLists.length) carregarCats(); else $('#dc-list').innerHTML = '<p class="muted small">Adicione uma lista para escolher categorias.</p>';
}
async function carregarCats() {
  const pid = $('#dc-lista').value; if (!pid || !cur) return;
  const chave = `${cur.mac}|${pid}|${dc.tipo}`;
  dc.carregado = chave; dc.sel.clear();
  $('#dc-list').innerHTML = '<p class="muted small">Buscando categorias no servidor da lista…</p>'; desenharBulkCats();
  try {
    const r = await api('GET', { action: 'devcats', mac: cur.mac, pid, tipo: dc.tipo });
    if (dc.carregado !== chave) return;
    dc.cats = r.cats; dc.ocultas = new Set(r.ocultas.map(String)); dc.daLista = new Set(r.daLista.map(String));
    desenharCats();
  } catch (err) { if (dc.carregado === chave) $('#dc-list').innerHTML = `<p class="muted small err-txt">${esc(err.message)}</p>`; }
}
function catsFiltradas() {
  const q = $('#dc-q').value.trim().toLowerCase();
  return dc.cats.filter((c) => (!q || c.nome.toLowerCase().includes(q)) && (dc.filtro !== 'oc' || dc.ocultas.has(c.id) || dc.daLista.has(c.id)));
}
function desenharCats() {
  const lst = catsFiltradas();
  $('#n-cats').textContent = dc.ocultas.size || '';
  $('#dc-list').innerHTML = lst.length ? lst.map((c) => {
    const lista = dc.daLista.has(c.id), oc = dc.ocultas.has(c.id);
    return `<label class="dc-it${oc || lista ? ' oc' : ''}${lista ? ' trava' : ''}"><input type="checkbox" data-id="${esc(c.id)}"${dc.sel.has(c.id) ? ' checked' : ''}${lista ? ' disabled' : ''}><span class="dc-t">${esc(c.nome)}</span>${lista ? '<span class="badge">Oculta na lista toda</span>' : oc ? '<span class="badge bad">Oculta aqui</span>' : ''}</label>`;
  }).join('') : `<p class="muted small">${dc.cats.length ? 'Nenhuma categoria com esse filtro.' : 'A lista não tem categorias desse tipo.'}</p>`;
  const livres = lst.filter((c) => !dc.daLista.has(c.id));
  $('#dc-all').checked = livres.length > 0 && livres.every((c) => dc.sel.has(c.id));
  $('#dc-n').textContent = `Selecionar todas (${livres.length})`;
  desenharBulkCats();
}
function desenharBulkCats() {
  const n = dc.sel.size;
  $('#dc-bulk').hidden = !n;
  if (!n) return;
  const oc = [...dc.sel].filter((id) => dc.ocultas.has(id)).length;
  $('#dc-sel').innerHTML = `<b>${n}</b> selecionada(s)`;
  $('#dc-mostrar').hidden = !oc; $('#dc-ocultar').hidden = oc === n;
}
$('#dc-lista').addEventListener('change', carregarCats);
seg($('#dc-tipo'), (f) => { dc.tipo = f; carregarCats(); });
seg($('#dc-f'), (f) => { dc.filtro = f; desenharCats(); });
let tDc;
$('#dc-q').addEventListener('input', () => { clearTimeout(tDc); tDc = setTimeout(desenharCats, 150); });
$('#dc-list').addEventListener('change', (e) => {
  const id = e.target.dataset.id; if (id == null) return;
  if (e.target.checked) dc.sel.add(id); else dc.sel.delete(id);
  desenharCats();
});
$('#dc-all').addEventListener('change', (e) => {
  for (const c of catsFiltradas()) { if (dc.daLista.has(c.id)) continue; if (e.target.checked) dc.sel.add(c.id); else dc.sel.delete(c.id); }
  desenharCats();
});
async function ocultarCats(on) {
  const itens = dc.cats.filter((c) => dc.sel.has(c.id) && (on ? !dc.ocultas.has(c.id) : dc.ocultas.has(c.id))).map((c) => ({ id: c.id, nome: c.nome }));
  if (!itens.length) return;
  for (const b of ['#dc-mostrar', '#dc-ocultar']) $(b).disabled = true;
  try {
    for (let i = 0; i < itens.length; i += 100) await api('POST', null, { action: 'devcatblock', mac: cur.mac, pid: Number($('#dc-lista').value), tipo: dc.tipo, itens: itens.slice(i, i + 100), on });
    for (const x of itens) { if (on) dc.ocultas.add(x.id); else dc.ocultas.delete(x.id); }
    dc.sel.clear(); desenharCats();
    msg($('#dlg-msg'), `${itens.length} categoria(s) ${on ? 'oculta(s)' : 'visível(is) de novo'}. Vale na próxima vez que o app abrir.`, 'ok');
  } catch (err) { msg($('#dlg-msg'), err.message, 'err'); }
  for (const b of ['#dc-mostrar', '#dc-ocultar']) $(b).disabled = false;
}
$('#dc-ocultar').addEventListener('click', () => ocultarCats(true));
$('#dc-mostrar').addEventListener('click', () => ocultarCats(false));

// ---------- logs ----------
let logTipo = 'todos', logAntes = 0, logs = [];
const ORIGEM = { painel: 'Painel', site: 'Site', aparelho: 'Aparelho' };
function browserOf(ua) {
  if (!ua) return '';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  return os ? `${br} · ${os}` : br;
}
function preencherFiltroLogs() {
  const v = $('#log-dev').value;
  $('#log-dev').innerHTML = '<option value="">Todos os aparelhos</option>' + devices.map((d) => `<option value="${esc(d.mac)}">${esc(nameOf(d))}</option>`).join('');
  $('#log-dev').value = v;
  const vt = $('#term-dev').value;
  $('#term-dev').innerHTML = '<option value="">Todos os aparelhos</option>' + devices.map((d) => `<option value="${esc(d.mac)}">${esc(nameOf(d))}</option>`).join('');
  $('#term-dev').value = vt;
  const va = $('#as-dev').value;
  $('#as-dev').innerHTML = '<option value="">Todos os aparelhos</option>' + devices.map((d) => `<option value="${esc(d.mac)}">${esc(nameOf(d))}</option>`).join('');
  $('#as-dev').value = va;
}
function linhaLog(x, i) {
  const o = x.nivel === 'erro' && x.origem === 'aparelho' && x.kind === 'erro' ? 'erro' : x.origem;
  const det = [x.ip && 'IP ' + x.ip, x.pais, browserOf(x.ua), x.mac && 'MAC ' + x.mac, x.sub && 'tipo ' + (DIAG_LABEL[x.sub] || x.sub)].filter(Boolean).join(' · ');
  return `<tr class="click ${x.nivel === 'erro' ? 'nivel-erro' : ''}" data-i="${i}">
    <td data-l="Quando" class="when">${fmt(x.at)}</td>
    <td data-l="Origem"><span class="log-o ${o}">${o === 'erro' ? 'Erro' : ORIGEM[x.origem] || x.origem}</span></td>
    <td class="msg full">${esc(x.msg)}${det ? `<span class="det">${esc(det)}</span>` : ''}</td>
    <td data-l="Aparelho" class="${x.mac ? '' : 'vazio'}">${x.mac ? `<button class="linkish" type="button" data-ap="${esc(x.mac)}">${esc(x.aparelho || x.mac)}</button>` : '<span class="muted">—</span>'}</td>
    <td data-l="IP" class="mono ${x.ip ? '' : 'vazio'}">${esc(x.ip || '—')}</td></tr>`;
}
async function carregarLogs(reset) {
  if (reset) { logAntes = 0; logs = []; $('#log-list').innerHTML = '<p class="empty">Carregando…</p>'; }
  const p = { action: 'logs', tipo: logTipo };
  if ($('#log-dev').value) p.mac = $('#log-dev').value;
  if ($('#log-q').value.trim()) p.q = $('#log-q').value.trim();
  if (logAntes) p.antes = logAntes;
  try {
    const r = await api('GET', p);
    logs = logs.concat(r.logs); logAntes = r.antes;
    $('#log-list').innerHTML = tabela('tbl-log', ['Quando', 'Origem', 'O que aconteceu', 'Aparelho', 'IP'], logs.map(linhaLog), 'Nada registrado com esse filtro.');
    $('#log-mais').hidden = !r.mais;
  } catch (err) { $('#log-list').innerHTML = `<p class="empty err-txt">${esc(err.message)}</p>`; }
}
seg($('#log-f'), (f) => { logTipo = f; carregarLogs(true); });
$('#log-dev').addEventListener('change', () => carregarLogs(true));
let tLog;
$('#log-q').addEventListener('input', () => { clearTimeout(tLog); tLog = setTimeout(() => carregarLogs(true), 300); });
$('#log-mais').addEventListener('click', () => carregarLogs(false));
$('#log-list').addEventListener('click', (e) => {
  const ap = e.target.closest('[data-ap]');
  if (ap) return openDev(devByMac(ap.dataset.ap), 'hist');
  const tr = e.target.closest('tr[data-i]'); if (tr) tr.classList.toggle('aberto');
});
$('#log-csv').addEventListener('click', () => {
  if (!logs.length) return aviso('Nada para exportar.');
  const c = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const linhas = [['data', 'origem', 'tipo', 'mensagem', 'aparelho', 'mac', 'ip', 'pais', 'navegador'].join(';')]
    .concat(logs.map((x) => [fmt(x.at), x.origem, x.sub || x.kind, x.msg, x.aparelho, x.mac, x.ip, x.pais, browserOf(x.ua)].map(c).join(';')));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + linhas.join('\n')], { type: 'text/csv' }));
  a.download = `nexotv-logs-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
$('#clear-log').addEventListener('click', async () => {
  if (!confirm('Apagar os logs do painel, do site e dos aparelhos?')) return;
  const erros = confirm('Apagar também os erros enviados pelos aparelhos?\n(OK = apagar tudo · Cancelar = manter os erros)');
  try { await api('POST', null, { action: 'clearlog', erros }); aviso('Logs apagados.', 'ok'); carregarLogs(true); carregarAparelhos(); }
  catch (err) { aviso(err.message, 'err'); }
});
$('#logout-all').addEventListener('click', async () => {
  if (!confirm('Encerrar o acesso ao painel em todos os aparelhos (inclusive este)?')) return;
  await api('POST', null, { action: 'logoutall' }).catch(() => {});
  show('login');
});

// ---------- terminal ----------
// Linhas do term_log (apps + site). Ao vivo: pergunta só as novas a cada 4 s enquanto a tela está aberta.
const term = { linhas: [], ult: 0, prim: 0, nivel: '', origem: '', vivo: true, timer: 0, carregando: false };
const ORIG_T = { android: 'celular', pc: 'pc', tv: 'tv', site: 'site', app: 'app' };
const NV_T = { erro: 'ERRO', aviso: 'AVISO', info: 'INFO' };
const hora = (t) => new Date(t * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(',', '');
function filtrarTerminal(n) {
  term.nivel = n || '';
  $$('#term-n button').forEach((b) => b.classList.toggle('on', b.dataset.f === term.nivel));
  term.linhas = []; term.ult = term.prim = 0;
}
function paramsTerm() {
  const p = { action: 'terminal' };
  if (term.nivel) p.nivel = term.nivel;
  if (term.origem) p.origem = term.origem;
  if ($('#term-dev').value) p.mac = $('#term-dev').value;
  if ($('#term-q').value.trim()) p.q = $('#term-q').value.trim();
  return p;
}
const ctxTxt = (c) => { if (!c) return ''; try { return JSON.stringify(JSON.parse(c), null, 1).replace(/^\{\n?|\n?\}$/g, '').replace(/\n\s*/g, ' · '); } catch { return c; } };
const linhaTerm = (x) => `<div class="term-l ${x.nivel}" data-id="${x.id}"><time>${hora(x.at)}</time><span class="nv">${NV_T[x.nivel] || x.nivel}</span><span class="or">${esc(ORIG_T[x.origem] || x.origem)}</span><span class="ap">${esc(x.aparelho || '')}</span><span class="tx">${x.cat ? `<b>[${esc(x.cat)}]</b> ` : ''}${esc(x.msg)}${x.ctx ? `<span class="term-ctx">${esc(ctxTxt(x.ctx))}</span>` : ''}</span></div>`;
function desenharTerm(rolar) {
  const box = $('#term'), noFim = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  $('#term-l').innerHTML = term.linhas.length ? term.linhas.map(linhaTerm).join('') : '<p class="term-vazio">$ nada registrado com esse filtro ainda.</p>';
  if (rolar || noFim) box.scrollTop = box.scrollHeight;
}
async function puxarTerm(modo) {
  if (term.carregando) return; term.carregando = true;
  const p = paramsTerm();
  if (modo === 'novas' && term.ult) p.depois = term.ult;
  if (modo === 'antigas') p.antes = term.prim;
  try {
    const r = await api('GET', p);
    if (modo === 'antigas') { term.linhas = r.linhas.concat(term.linhas); $('#term-mais').hidden = !r.mais; }
    else if (modo === 'novas' && term.ult) term.linhas = term.linhas.concat(r.linhas).slice(-2000);
    else { term.linhas = r.linhas; $('#term-mais').hidden = !r.mais; }
    if (term.linhas.length) { term.ult = term.linhas[term.linhas.length - 1].id; term.prim = term.linhas[0].id; }
    $('#term-sub').textContent = `${r.erros24} erro(s) e ${r.avisos24} aviso(s) nas últimas 24 h · ${term.vivo ? 'ao vivo' : 'pausado'}`;
    if (modo !== 'antigas') desenharTerm(modo === 'tudo'); else { const box = $('#term'), h = box.scrollHeight; desenharTerm(false); box.scrollTop = box.scrollHeight - h; }
  } catch (err) { if (modo === 'tudo') $('#term-l').innerHTML = `<p class="term-vazio err-txt">${esc(err.message)}</p>`; }
  term.carregando = false;
}
function abrirTerminal() {
  puxarTerm(term.ult ? 'novas' : 'tudo');
  clearInterval(term.timer);
  term.timer = setInterval(() => {
    if (viewAtual !== 'terminal') { clearInterval(term.timer); return; }
    if (term.vivo && !document.hidden) puxarTerm('novas');
  }, 4000);
}
const recarregarTerm = () => { term.linhas = []; term.ult = term.prim = 0; puxarTerm('tudo'); };
seg($('#term-n'), (f) => { term.nivel = f; recarregarTerm(); });
seg($('#term-o'), (f) => { term.origem = f; recarregarTerm(); });
$('#term-dev').addEventListener('change', recarregarTerm);
let tTerm;
$('#term-q').addEventListener('input', () => { clearTimeout(tTerm); tTerm = setTimeout(recarregarTerm, 300); });
$('#term-mais').addEventListener('click', () => puxarTerm('antigas'));
$('#term-l').addEventListener('click', (e) => { const l = e.target.closest('.term-l'); if (l && !getSelection().toString()) l.classList.toggle('aberto'); });
$('#term-vivo').addEventListener('click', () => {
  term.vivo = !term.vivo; $('#term-vivo').textContent = term.vivo ? 'Pausar' : 'Ao vivo';
  $('#term-sub').textContent = $('#term-sub').textContent.replace(/ao vivo|pausado/, term.vivo ? 'ao vivo' : 'pausado');
  if (term.vivo) puxarTerm('novas');
});
$('#term-copiar').addEventListener('click', async () => {
  if (!term.linhas.length) return aviso('Nada para copiar.');
  const txt = term.linhas.map((x) => `${hora(x.at)} ${(NV_T[x.nivel] || x.nivel).padEnd(5)} ${(ORIG_T[x.origem] || x.origem).padEnd(7)} ${x.aparelho || '-'} ${x.cat ? `[${x.cat}] ` : ''}${x.msg}${x.ctx ? ` {${ctxTxt(x.ctx)}}` : ''}`).join('\n');
  try { await navigator.clipboard.writeText(txt); aviso(`${term.linhas.length} linha(s) copiadas.`, 'ok'); } catch { aviso('Não deu para copiar neste navegador.', 'err'); }
});
$('#term-limpar').addEventListener('click', async () => {
  if (!confirm('Apagar todas as linhas do terminal?')) return;
  try { await api('POST', null, { action: 'clearterm' }); recarregarTerm(); aviso('Terminal limpo.', 'ok'); } catch (err) { aviso(err.message, 'err'); }
});

// a CSP não deixa usar style="" no HTML gerado: larguras das barras vêm de data-w
new MutationObserver(() => {
  $$('[data-w]').forEach((el) => { el.style.width = el.dataset.w + '%'; delete el.dataset.w; });
  $$('[data-h]').forEach((el) => { el.style.height = el.dataset.h + '%'; delete el.dataset.h; });
  $$('[data-x]').forEach((el) => { el.style.left = el.dataset.x + '%'; delete el.dataset.x; });
})
  .observe(document.body, { childList: true, subtree: true });

boot();
