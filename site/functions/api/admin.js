// /api/admin — painel do dono (login próprio). Lista aparelhos, backups, restauração e cópia de listas.
import {
  db, json, fail, readJson, now, normalizeMac, checkAdmin, adminUser, createAdminSession, destroyAdminSession, isAdmin,
  saveBackup, BACKUP_MAX, adminLocked, logAdmin, sameOrigin, adminPasswordOk, destroyAllAdminSessions, normalizeUrl, isUrl, MAX_PLAYLISTS, logEvent, hashKey, NIVEIS,
} from '../../src/lib.js';
import { contaChave, TELA_TTL } from './tela.js';
import { adultoCelular, adultoTv, suspeita } from '../../src/adulto.js';
import { assinaturaLista, categoriasDosCanais, testarCanal, canaisDaLista, contaDe, categoriasDoTipo } from '../../src/provedor.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// nome do aparelho igual ao da tela Aparelhos: apelido ou "Celular 44:55" / "Computador 99:00" / "TV 00:01"
const nomeAp = (x) => (x && x.label) || ({ celular: 'Celular', pc: 'Computador' }[x && x.kind] || 'TV') + ' ' + String((x && x.mac) || '').slice(-5);

export async function onRequestGet({ request, env }) {
  if (!(await isAdmin(env, request))) return fail('Entre com seu usuário.', 401);
  const q = new URL(request.url).searchParams;
  const action = q.get('action') || 'devices';
  const d = await db(env);

  if (action === 'me') return json({ user: adminUser(env) });

  if (action === 'expiry') {
    // vencimento das listas: usa o que já foi consultado; refresh=1 consulta os servidores de novo
    const refresh = q.get('refresh') === '1';
    const { results: pls } = await d.prepare(`SELECT p.id, p.name, p.type, p.url, p.dns, p.username, p.password, p.mac, COALESCE(m.label,'') AS label, COALESCE(m.kind,'tv') AS kind
      FROM playlists p LEFT JOIN device_meta m ON m.mac = p.mac ORDER BY p.id`).all();
    const { results: st } = await d.prepare('SELECT * FROM list_status').all();
    const byId = new Map(st.map((r) => [r.playlist_id, r]));
    // aparelhos tocando algo agora pelo NexoTV (o "em uso" de alguns provedores fica sempre em 0)
    const { results: vivos } = await d.prepare('SELECT mac, data FROM device_status WHERE at > ?').bind(now() - 150).all();
    const tocando = new Set(vivos.filter((v) => { try { return !!JSON.parse(v.data).playing; } catch { return false; } }).map((v) => v.mac));
    // telas em uso pelo NexoTV, por conta (cada player pega uma vaga em /api/tela); aparelho tocando com app antigo (sem vaga) conta 1
    const { results: vagas } = await d.prepare('SELECT acc, mac FROM screen_lease WHERE at > ?').bind(now() - TELA_TTL).all();
    const usoDa = (acc, macsDaConta) => vagas.filter((v) => v.acc === acc).length
      + macsDaConta.filter((m) => tocando.has(m) && !vagas.some((v) => v.mac === m)).length;
    // a mesma conta em vários aparelhos é consultada uma vez só
    const seen = new Map();
    const out = [];
    const macsPorConta = new Map();
    for (const p of pls) { const k = contaChave(p); macsPorConta.set(k, [...new Set([...(macsPorConta.get(k) || []), p.mac])]); }
    for (const p of pls) {
      const acc = xtreamAccount(p);
      let s = byId.get(p.id);
      if (acc && (refresh || !s || now() - s.checked_at > 6 * 3600)) {
        const key = `${acc.base}|${acc.user}`;
        if (!seen.has(key)) seen.set(key, await checkXtream(acc));
        const r = seen.get(key);
        s = { playlist_id: p.id, checked_at: now(), ...r };
        await d.prepare(`INSERT INTO list_status (playlist_id, checked_at, ok, exp, status, active, max, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(playlist_id) DO UPDATE SET checked_at = excluded.checked_at, ok = excluded.ok, exp = excluded.exp, status = excluded.status, active = excluded.active, max = excluded.max, error = excluded.error`)
          .bind(p.id, s.checked_at, s.ok, s.exp, s.status, s.active, s.max, s.error).run();
      }
      out.push({ id: p.id, mac: p.mac, name: p.name, device: nomeAp(p), type: p.type, host: acc ? hostOf(acc.base) : '',
        acc: acc ? `${hostOf(acc.base)}|${acc.user}`.toLowerCase() : `id${p.id}`,
        canCheck: !!acc, tocando: tocando.has(p.mac) ? 1 : 0, emUso: usoDa(contaChave(p), macsPorConta.get(contaChave(p)) || []), ...(s ? { ok: s.ok, exp: s.exp, status: s.status, active: s.active, max: s.max, error: s.error, checked_at: s.checked_at } : {}) });
    }
    return json({ lists: out });
  }

  if (action === 'telas') {
    const t = await d.prepare('SELECT * FROM screen_test WHERE id = ?').bind(Number(q.get('id')) || 0).first();
    if (!t) return fail('Teste não encontrado.', 404);
    let srv = t.srv ? JSON.parse(t.srv) : null;
    // no meio do teste (todos conectados): pergunta ao provedor quantas telas ele está contando
    if (!srv && now() >= t.inicio + 12) {
      const p = await d.prepare('SELECT * FROM playlists WHERE id = ?').bind(t.pid).first();
      const acc = p && xtreamAccount(p);
      srv = acc ? await checkXtream(acc) : { ok: 0, error: 'Lista M3U sem dados da conta' };
      await d.prepare('UPDATE screen_test SET srv = ? WHERE id = ?').bind(JSON.stringify(srv), t.id).run();
    }
    const macs = JSON.parse(t.macs);
    const { results: nomes } = await d.prepare(`SELECT mac, kind, label FROM device_meta WHERE mac IN (${macs.map(() => '?').join(',') || "''"})`).bind(...macs).all();
    const nm = new Map(nomes.map((x) => [x.mac, nomeAp(x)]));
    return json({ inicio: t.inicio, n: t.n || 1, agora: now(), aparelhos: macs.map((m) => ({ mac: m, nome: nm.get(m) || m })), res: JSON.parse(t.res || '{}'), srv });
  }

  if (action === 'diag') {
    const mac = normalizeMac(q.get('mac'));
    // "App fechou" (tabela diag) + erros/avisos do registro (falhas de vídeo, reconexões), mais recentes primeiro
    const { results: a } = await d.prepare('SELECT at, kind, msg FROM diag WHERE mac = ? ORDER BY id DESC LIMIT 40').bind(mac).all();
    const { results: b } = await d.prepare("SELECT at, cat AS kind, nivel, msg FROM term_log WHERE mac = ? AND nivel IN ('erro','aviso') ORDER BY id DESC LIMIT 60").bind(mac).all();
    return json({ diag: [...a, ...b].sort((x, y) => y.at - x.at).slice(0, 60) });
  }

  if (action === 'log') {
    const { results } = await d.prepare('SELECT at, ok, ip, country, ua FROM admin_log ORDER BY id DESC LIMIT 15').all();
    return json({ log: results });
  }

  // Terminal: linhas do term_log (apps + site). depois=<id> traz só as novas (ao vivo); antes=<id> pagina para trás.
  if (action === 'terminal') {
    const cond = ['1=1'], args = [];
    const depois = Number(q.get('depois')) || 0, antes = Number(q.get('antes')) || 0;
    if (depois) { cond.push('id > ?'); args.push(depois); }
    if (antes) { cond.push('id < ?'); args.push(antes); }
    const nivel = q.get('nivel') || '';
    if (nivel === 'problemas') cond.push("nivel IN ('erro','aviso')");
    else if (NIVEIS.includes(nivel)) { cond.push('nivel = ?'); args.push(nivel); }
    const origem = q.get('origem') || '';
    if (['android', 'pc', 'tv', 'site'].includes(origem)) { cond.push('origem = ?'); args.push(origem); }
    const mac = normalizeMac(q.get('mac') || '');
    if (mac) { cond.push('mac = ?'); args.push(mac); }
    const busca = String(q.get('q') || '').trim().slice(0, 60);
    if (busca) { cond.push('(msg LIKE ? OR cat LIKE ? OR ctx LIKE ?)'); args.push(`%${busca}%`, `%${busca}%`, `%${busca}%`); }
    const LIM = 300;
    const { results } = await d.prepare(`SELECT id, at, mac, origem, nivel, cat, msg, ctx FROM term_log WHERE ${cond.join(' AND ')} ORDER BY id DESC LIMIT ${LIM}`).bind(...args).all();
    const { results: nomes } = await d.prepare('SELECT mac, label, kind FROM device_meta').all();
    const nm = new Map(nomes.map((x) => [x.mac, x]));
    for (const r of results) if (r.mac) r.aparelho = nomeAp(nm.get(r.mac) || { mac: r.mac });
    const t = now();
    const cont = await d.prepare("SELECT SUM(nivel = 'erro') AS erros, SUM(nivel = 'aviso') AS avisos FROM term_log WHERE at > ?").bind(t - 86400).first();
    return json({ linhas: results.reverse(), mais: results.length === LIM, erros24: cont?.erros || 0, avisos24: cont?.avisos || 0 });
  }

  // Logs completos: acessos ao painel + eventos (painel, site, aparelhos) + erros enviados pelos aparelhos
  if (action === 'logs') {
    const tipo = q.get('tipo') || 'todos';
    const mac = normalizeMac(q.get('mac') || '') || '';
    const busca = String(q.get('q') || '').trim().slice(0, 60);
    const antes = Number(q.get('antes')) || now() + 1;
    const LIM = 60;
    const like = `%${busca}%`;
    const out = [];
    if ((tipo === 'todos' || tipo === 'acesso') && !mac) {
      const { results } = await d.prepare(`SELECT at, ok, ip, country, ua FROM admin_log WHERE at < ? ${busca ? 'AND (ip LIKE ? OR ua LIKE ?)' : ''} ORDER BY at DESC LIMIT ${LIM}`)
        .bind(...(busca ? [antes, like, like] : [antes])).all();
      for (const r of results) out.push({ at: r.at, origem: 'painel', kind: 'acesso', nivel: r.ok ? 'ok' : 'erro', msg: r.ok ? 'Entrou no painel' : 'Senha errada no painel', ip: r.ip, pais: r.country, ua: r.ua });
    }
    if (tipo !== 'erro') {
      const cond = ['at < ?'], args = [antes];
      if (mac) { cond.push('mac = ?'); args.push(mac); }
      if (busca) { cond.push('(msg LIKE ? OR ip LIKE ?)'); args.push(like, like); }
      if (tipo === 'acesso') cond.push("kind = 'acesso'");
      else if (tipo === 'painel' || tipo === 'site' || tipo === 'aparelho') { cond.push('origem = ?'); args.push(tipo); }
      const { results } = await d.prepare(`SELECT at, kind, origem, mac, msg, ip FROM events WHERE ${cond.join(' AND ')} ORDER BY at DESC LIMIT ${LIM}`).bind(...args).all();
      for (const r of results) out.push({ ...r, nivel: /errada|desconhecido/i.test(r.msg) ? 'erro' : 'info' });
    }
    if (tipo === 'todos' || tipo === 'erro' || tipo === 'aparelho') {
      const cond = ['at < ?'], args = [antes];
      if (mac) { cond.push('mac = ?'); args.push(mac); }
      if (busca) { cond.push('msg LIKE ?'); args.push(like); }
      const { results } = await d.prepare(`SELECT at, kind, mac, msg FROM diag WHERE ${cond.join(' AND ')} ORDER BY at DESC LIMIT ${LIM}`).bind(...args).all();
      for (const r of results) out.push({ at: r.at, origem: 'aparelho', kind: 'erro', sub: r.kind, mac: r.mac, msg: r.msg, nivel: 'erro' });
    }
    out.sort((a, b) => b.at - a.at);
    const page = out.slice(0, LIM);
    const { results: nomes } = await d.prepare("SELECT mac, label, kind FROM device_meta").all();
    const nm = new Map(nomes.map((x) => [x.mac, x]));
    for (const r of page) if (r.mac) { const m = nm.get(r.mac); r.aparelho = nomeAp(m || { mac: r.mac }); r.tipoAp = m?.kind || 'tv'; }
    return json({ logs: page, mais: out.length > LIM, antes: page.length ? page[page.length - 1].at : 0 });
  }

  // Resumo da visão geral
  const CONTA = "CASE WHEN playlists.type = 'xtream' THEN lower(playlists.dns) || '|' || lower(playlists.username) ELSE lower(playlists.url) END";
  if (action === 'overview') {
    const um = async (sql, ...a) => (await d.prepare(sql).bind(...a).first())?.n ?? 0;
    const t = now();
    return json({
      aparelhos: await um('SELECT COUNT(*) AS n FROM devices'),
      online: await um('SELECT COUNT(*) AS n FROM device_status WHERE at > ?', t - 150),
      // a mesma conta (servidor + usuário, ou o mesmo link M3U) em vários aparelhos conta como uma lista só
      listas: await um(`SELECT COUNT(DISTINCT ${CONTA}) AS n FROM playlists`),
      vencendo: await um(`SELECT COUNT(DISTINCT ${CONTA}) AS n FROM playlists JOIN list_status s ON s.playlist_id = playlists.id WHERE s.ok = 1 AND s.exp > 0 AND s.exp < ?`, t + 7 * 86400),
      erros24: await um("SELECT COUNT(*) AS n FROM term_log WHERE nivel = 'erro' AND at > ?", t - 86400),
      acessosErrados: await um('SELECT COUNT(*) AS n FROM admin_log WHERE ok = 0 AND at > ?', t - 7 * 86400),
      ocultos: await um('SELECT COUNT(*) AS n FROM chan_hide'),
      assistindo: await um("SELECT COUNT(*) AS n FROM device_status WHERE at > ? AND data LIKE '%\"t\":\"%'", t - 150),
      minutos24: Math.round((await um('SELECT COALESCE(SUM(CASE WHEN x.id IS NULL THEN w.fim - w.ini ELSE x.visto END), 0) AS n FROM watch_log w LEFT JOIN watch_tr x ON x.id = w.id WHERE w.ini > ?', t - 86400)) / 60),
    });
  }

  // Histórico do que foi assistido: linhas + totais por dia, por título e por aparelho
  if (action === 'watched') {
    const days = Math.min(90, Math.max(1, Number(q.get('days')) || 7));
    const since = now() - days * 86400;
    const onde = ['w.ini > ?'], args = [since];
    const mac = normalizeMac(q.get('mac'));
    if (mac) { onde.push('w.mac = ?'); args.push(mac); }
    const k = String(q.get('k') || '');
    if (['live', 'vod', 'episode'].includes(k)) { onde.push('w.k = ?'); args.push(k); }
    const busca = String(q.get('q') || '').trim().slice(0, 60);
    if (busca) { onde.push('(w.t LIKE ? OR w.s LIKE ?)'); args.push(`%${busca}%`, `%${busca}%`); }
    const W = onde.join(' AND ');
    // tr/visto: trechos com minutagem (sessões gravadas antes disso vêm sem; o painel estima pelo tempo)
    const { results: linhas } = await d.prepare(`SELECT w.id, w.mac, w.k, w.t, w.s, w.ini, w.fim, w.pos, w.dur, COALESCE(m.label, '') AS label, COALESCE(m.kind, 'tv') AS kind, x.tr, x.visto, z.ev
      FROM watch_log w LEFT JOIN device_meta m ON m.mac = w.mac LEFT JOIN watch_tr x ON x.id = w.id LEFT JOIN watch_sid z ON z.id = w.id WHERE ${W} ORDER BY w.ini DESC LIMIT 300`).bind(...args).all();
    for (const r of linhas) { try { r.tr = r.tr ? JSON.parse(r.tr) : null; } catch { r.tr = null; } try { r.ev = r.ev ? JSON.parse(r.ev) : null; } catch { r.ev = null; } }
    // tempo = segundos tocando de verdade (sem pausa); sessões antigas sem trechos usam fim - início
    const { results: porDia } = await d.prepare(`SELECT CAST((w.ini - 10800) / 86400 AS INTEGER) AS dia, SUM(CASE WHEN x.id IS NULL THEN w.fim - w.ini ELSE x.visto END) AS seg, COUNT(*) AS n FROM watch_log w LEFT JOIN watch_tr x ON x.id = w.id WHERE ${W} GROUP BY dia`).bind(...args).all();
    const { results: topo } = await d.prepare(`SELECT w.t, w.k, SUM(CASE WHEN x.id IS NULL THEN w.fim - w.ini ELSE x.visto END) AS seg, COUNT(*) AS n, COUNT(DISTINCT w.mac) AS aparelhos FROM watch_log w LEFT JOIN watch_tr x ON x.id = w.id WHERE ${W} GROUP BY w.t, w.k ORDER BY seg DESC LIMIT 10`).bind(...args).all();
    const { results: porAparelho } = await d.prepare(`SELECT w.mac, COALESCE(m.label, '') AS label, COALESCE(m.kind, 'tv') AS kind, SUM(CASE WHEN x.id IS NULL THEN w.fim - w.ini ELSE x.visto END) AS seg, COUNT(*) AS n
      FROM watch_log w LEFT JOIN device_meta m ON m.mac = w.mac LEFT JOIN watch_tr x ON x.id = w.id WHERE ${W} GROUP BY w.mac ORDER BY seg DESC LIMIT 20`).bind(...args).all();
    const tot = await d.prepare(`SELECT COALESCE(SUM(CASE WHEN x.id IS NULL THEN w.fim - w.ini ELSE x.visto END), 0) AS seg, COUNT(*) AS n, COUNT(DISTINCT w.t) AS titulos, COUNT(DISTINCT w.mac) AS aparelhos FROM watch_log w LEFT JOIN watch_tr x ON x.id = w.id WHERE ${W}`).bind(...args).first();
    // dia = dia do calendário no horário de Brasília (UTC-3)
    return json({ days, since, linhas, porDia, topo, porAparelho, tot, hoje: Math.floor((now() - 10800) / 86400), now: now() });
  }

  // Canais de uma lista (para o teste): vem do servidor da lista + último teste + ocultos
  if (action === 'channels') {
    const p = await d.prepare('SELECT * FROM playlists WHERE id = ?').bind(Number(q.get('pid')) || 0).first();
    if (!p) return fail('Lista não encontrada.', 404);
    let r;
    try { r = await canaisDaLista(p); } catch (e) { return fail('O servidor da lista não respondeu agora. Tente de novo.', 502); }
    const { results: tests } = await d.prepare('SELECT stream_id, ok, ms, detalhe, at FROM chan_test WHERE pid = ?').bind(p.id).all();
    const { results: hid } = await d.prepare('SELECT stream_id FROM chan_hide WHERE sig = ?').bind(assinaturaLista(p)).all();
    return json({ ...r, testes: Object.fromEntries(tests.map((x) => [x.stream_id, x])), ocultos: hid.map((x) => x.stream_id), xtream: !!contaDe(p) });
  }

  // Canais ocultos de todas as listas
  if (action === 'hidden') {
    const { results: hid } = await d.prepare('SELECT sig, stream_id, nome, at FROM chan_hide ORDER BY at DESC').all();
    const { results: pls } = await d.prepare('SELECT * FROM playlists ORDER BY id').all();
    const porSig = new Map();
    for (const p of pls) { const s = assinaturaLista(p); if (!porSig.has(s)) porSig.set(s, { pid: p.id, lista: p.name }); }
    return json({ ocultos: hid.map((x) => ({ ...x, ...(porSig.get(x.sig) || { pid: 0, lista: '(lista removida)' }) })) });
  }

  if (action === 'failures') {
    // canais que falharam (vem no backup de cada aparelho: chaves fav_<lista>_chfail)
    const days = Math.min(30, Number(q.get('days')) || 7);
    const since = now() - days * 86400;
    const { results: devs } = await d.prepare(`SELECT b.mac, b.data, COALESCE(m.label,'') AS label, COALESCE(m.kind,'tv') AS kind FROM backups b
      JOIN (SELECT mac, MAX(id) AS id FROM backups GROUP BY mac) x ON x.id = b.id LEFT JOIN device_meta m ON m.mac = b.mac`).all();
    const { results: pls } = await d.prepare('SELECT id, name, type, url, dns, username FROM playlists').all();
    const plName = new Map(pls.map((p) => [String(p.id), p.name]));
    const plSig = new Map(pls.map((p) => [String(p.id), assinaturaLista(p)]));
    const rows = [];
    for (const dv of devs) {
      let data; try { data = JSON.parse(dv.data); } catch { continue; }
      for (const [k, v] of Object.entries(data)) {
        const mm = /^fav_(\d+)_chfail$/.exec(k); if (!mm) continue;
        let mp; try { mp = JSON.parse(v); } catch { continue; }
        for (const [cid, e] of Object.entries(mp || {})) {
          const o = typeof e === 'object' && e ? e : { n: Number(e) || 0 };
          if (o.at && o.at < since) continue;
          const n = o.tot ?? o.n ?? 0; if (!n) continue;
          rows.push({ device: nomeAp(dv), list: plName.get(mm[1]) || 'Lista ' + mm[1], channel: o.t || 'Canal ' + cid, n, at: o.at || 0, pid: Number(mm[1]), chave: cid, sig: plSig.get(mm[1]) || '' });
        }
      }
    }
    rows.sort((a, b) => b.n - a.n || b.at - a.at);
    const top = rows.slice(0, 100);
    // categoria já descoberta antes (guardada 7 dias) e categorias bloqueadas
    for (const r of top) {
      const c = await d.prepare('SELECT cat_id, cat FROM chan_cat WHERE pid = ? AND chave = ? AND at > ?').bind(r.pid, String(r.chave), now() - 7 * 86400).first();
      if (c) { r.cat_id = c.cat_id; r.cat = c.cat; }
    }
    const { results: blocks } = await d.prepare("SELECT sig, cat_id, cat FROM cat_block WHERE tipo = 'live'").all();
    return json({ days, rows: top, blocks });
  }

  if (action === 'devices') {
    const { results } = await d.prepare(`
      SELECT dv.mac, dv.created_at, dv.last_seen, COALESCE(m.label, '') AS label, COALESCE(m.kind, 'tv') AS kind, COALESCE(m.model, '') AS model,
        (SELECT COUNT(*) FROM playlists p WHERE p.mac = dv.mac) AS lists,
        (SELECT MAX(created_at) FROM backups b WHERE b.mac = dv.mac) AS last_backup,
        (SELECT COUNT(*) FROM backups b WHERE b.mac = dv.mac) AS backups,
        (SELECT COUNT(*) FROM restores r WHERE r.mac = dv.mac) AS pending,
        (SELECT COUNT(*) FROM diag g WHERE g.mac = dv.mac AND g.at > strftime('%s','now') - 86400) AS errors24,
        (SELECT at FROM device_status st WHERE st.mac = dv.mac) AS status_at,
        (SELECT data FROM device_status st WHERE st.mac = dv.mac) AS status,
        (SELECT adult_block FROM device_flags f WHERE f.mac = dv.mac) AS adult_block,
        (SELECT at FROM tester_seen ts WHERE ts.mac = dv.mac) AS tester_at,
        (SELECT v FROM tester_seen ts WHERE ts.mac = dv.mac) AS tester_v
      FROM devices dv LEFT JOIN device_meta m ON m.mac = dv.mac ORDER BY dv.last_seen DESC`).all();
    for (const r of results) { try { r.status = r.status ? JSON.parse(r.status) : null; } catch { r.status = null; } }
    return json({ devices: results, now: now() });
  }

  // Painel > Listas > Adulto: categorias da lista com o que cada app esconde sozinho e o que foi bloqueado no painel
  if (action === 'listcats') {
    const p = await d.prepare('SELECT * FROM playlists WHERE id = ?').bind(Number(q.get('pid')) || 0).first();
    if (!p) return fail('Lista não encontrada.', 404);
    const sig = assinaturaLista(p);
    const { results: bl } = await d.prepare('SELECT tipo, cat_id FROM cat_block WHERE sig = ?').bind(sig).all();
    const out = { sig, tipos: {} };
    let falhou = 0;
    await Promise.all(['live', 'vod', 'series'].map(async (tipo) => {
      let cats = [];
      try { cats = await categoriasDoTipo(p, tipo); } catch { falhou++; }
      const bloq = new Set(bl.filter((b) => b.tipo === tipo).map((b) => String(b.cat_id)));
      out.tipos[tipo] = cats.map((c) => ({ id: c.id, nome: c.nome, cel: adultoCelular(c.nome), tv: adultoTv(c.nome), sus: suspeita(c.nome), bloq: bloq.has(String(c.id)) }));
    }));
    if (falhou === 3) return fail('O servidor da lista não respondeu agora. Tente de novo.', 502);
    return json(out);
  }

  const mac = normalizeMac(q.get('mac'));
  if (!mac) return fail('Aparelho inválido.');

  // andamento do teste de canais feito pelo celular + resultados novos
  if (action === 'jobstatus') {
    const j = await d.prepare('SELECT pid, total, feitos, parar, fim, created_at, updated_at FROM chan_job WHERE mac = ?').bind(mac).first();
    const tester = await d.prepare('SELECT at, v FROM tester_seen WHERE mac = ?').bind(mac).first();
    if (!j) return json({ job: null, testes: {}, tester, now: now() });
    const desde = Number(q.get('desde')) || j.created_at;
    const { results } = await d.prepare('SELECT stream_id, ok, ms, detalhe, at FROM chan_test WHERE pid = ? AND at >= ?').bind(j.pid, desde).all();
    return json({ job: j, tester, testes: Object.fromEntries(results.map((x) => [x.stream_id, x])), now: now() });
  }

  // Categorias de uma lista (por tipo) e o que está oculto neste aparelho / na lista toda
  if (action === 'devcats') {
    const p = await d.prepare('SELECT * FROM playlists WHERE id = ? AND mac = ?').bind(Number(q.get('pid')) || 0, mac).first();
    if (!p) return fail('Lista não encontrada.', 404);
    const tipo = ['live', 'vod', 'series'].includes(q.get('tipo')) ? q.get('tipo') : 'live';
    let cats;
    try { cats = await categoriasDoTipo(p, tipo); } catch { return fail('O servidor da lista não respondeu agora. Tente de novo.', 502); }
    const sig = assinaturaLista(p);
    const { results: dev } = await d.prepare('SELECT cat_id FROM device_cat_block WHERE mac = ? AND sig = ? AND tipo = ?').bind(mac, sig, tipo).all();
    const { results: lista } = await d.prepare('SELECT cat_id FROM cat_block WHERE sig = ? AND tipo = ?').bind(sig, tipo).all();
    return json({ tipo, cats, ocultas: dev.map((x) => x.cat_id), daLista: lista.map((x) => x.cat_id) });
  }

  if (action === 'backups') {
    const { results } = await d.prepare('SELECT id, created_at, size FROM backups WHERE mac = ? ORDER BY id DESC').bind(mac).all();
    const { results: lists } = await d.prepare("SELECT id, name, type, url, dns, username AS user, CASE WHEN password <> '' THEN 1 ELSE 0 END AS hasPass FROM playlists WHERE mac = ? ORDER BY id").bind(mac).all();
    return json({ backups: results, lists });
  }

  if (action === 'download') {
    const id = Number(q.get('id')) || 0;
    const r = id
      ? await d.prepare('SELECT id, created_at, data FROM backups WHERE mac = ? AND id = ?').bind(mac, id).first()
      : await d.prepare('SELECT id, created_at, data FROM backups WHERE mac = ? ORDER BY id DESC LIMIT 1').bind(mac).first();
    if (!r) return fail('Nenhum backup deste aparelho ainda.', 404);
    const file = JSON.stringify({ nexotv: 1, mac, created_at: r.created_at, lists: await listsFor(d, mac), data: JSON.parse(r.data) }, null, 1);
    const name = `nexotv-${mac.replace(/:/g, '')}-${new Date(r.created_at * 1000).toISOString().slice(0, 10)}.json`;
    return new Response(file, { headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' } });
  }
  return fail('Ação desconhecida.');
}

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const d = await db(env);

  if (!sameOrigin(request)) return fail('Origem não permitida.', 403);

  if (body.action === 'login') {
    if (await adminLocked(env, request)) return fail('Muitas tentativas erradas. Login bloqueado por alguns minutos.', 429);
    if (!adminPasswordOk(env)) return fail('Configure no Cloudflare o segredo ADMIN_PASSWORD com pelo menos 8 caracteres.', 503);
    if (!(await checkAdmin(env, String(body.user ?? '').trim(), String(body.pass ?? '')))) {
      await logAdmin(env, request, false);
      await sleep(900); // atrasa quem tenta adivinhar
      return fail('Usuário ou senha incorretos.', 401);
    }
    await logAdmin(env, request, true);
    return json({ ok: true, user: adminUser(env) }, 200, { 'set-cookie': await createAdminSession(env) });
  }
  if (body.action === 'logout') return json({ ok: true }, 200, { 'set-cookie': await destroyAdminSession(env, request) });

  if (!(await isAdmin(env, request))) return fail('Entre com seu usuário.', 401);

  if (body.action === 'label') {
    const mac = normalizeMac(body.mac);
    if (!mac) return fail('Aparelho inválido.');
    const kind = ['celular', 'pc'].includes(body.kind) ? body.kind : 'tv';
    await d.prepare(`INSERT INTO device_meta (mac, label, kind) VALUES (?, ?, ?) ON CONFLICT(mac) DO UPDATE SET label = excluded.label, kind = excluded.kind`)
      .bind(mac, String(body.label ?? '').slice(0, 60), kind).run();
    await logEvent(env, request, 'aparelho', `Renomeou o aparelho para "${String(body.label ?? '').slice(0, 60)}" (${{ celular: 'celular', pc: 'computador' }[kind] || 'TV'})`, mac);
    return json({ ok: true });
  }

  if (body.action === 'restore') {
    // origem: backup de outro aparelho (fromMac + id opcional) ou arquivo enviado (file)
    const to = normalizeMac(body.toMac);
    if (!to) return fail('Escolha o aparelho de destino.');
    let data, srcLists;
    if (body.file) {
      const f = typeof body.file === 'string' ? safeParse(body.file) : body.file;
      if (!f || typeof f.data !== 'object') return fail('Arquivo de backup inválido.');
      data = f.data; srcLists = Array.isArray(f.lists) ? f.lists : [];
    } else {
      const from = normalizeMac(body.fromMac);
      if (!from) return fail('Escolha a origem.');
      const id = Number(body.id) || 0;
      const r = id
        ? await d.prepare('SELECT data FROM backups WHERE mac = ? AND id = ?').bind(from, id).first()
        : await d.prepare('SELECT data FROM backups WHERE mac = ? ORDER BY id DESC LIMIT 1').bind(from).first();
      if (!r) return fail('Esse aparelho ainda não tem backup.', 404);
      data = JSON.parse(r.data); srcLists = await listsFor(d, from);
    }
    // celular e computador usam o mesmo formato (mesmo app); o da TV é outro: TV só com TV
    const kindTo = (await d.prepare('SELECT kind FROM device_meta WHERE mac = ?').bind(to).first())?.kind || 'tv';
    const ehCelular = data && data.app === 'android';
    const destinoApp = kindTo === 'celular' || kindTo === 'pc';
    if (ehCelular && !destinoApp) return fail('Esse backup é do celular/computador: só dá para restaurar em celular ou computador.');
    if (!ehCelular && destinoApp) return fail('Esse backup é da TV: só dá para restaurar em outra TV.');
    if (body.copyLists && body.fromMac) await copyLists(d, normalizeMac(body.fromMac), to);
    const mapped = ehCelular ? data : remapLists(data, srcLists, await listsFor(d, to)); // o celular casa as listas pelo servidor/usuário
    const txt = JSON.stringify(mapped);
    if (txt.length > BACKUP_MAX) return fail('Backup grande demais.', 413);
    await d.prepare(`INSERT INTO restores (mac, data, created_at) VALUES (?, ?, ?) ON CONFLICT(mac) DO UPDATE SET data = excluded.data, created_at = excluded.created_at`)
      .bind(to, txt, now()).run();
    // guarda também como versão do destino (aparece no histórico)
    await saveBackup(env, to, txt, true);
    await logEvent(env, request, 'backup', body.file ? 'Enviou um arquivo de backup para restaurar' : `Pediu restauração do backup de ${normalizeMac(body.fromMac)}`, to);
    return json({ ok: true });
  }

  if (body.action === 'copylists') {
    const from = normalizeMac(body.fromMac), to = normalizeMac(body.toMac);
    if (!from || !to || from === to) return fail('Escolha origem e destino diferentes.');
    const n = await copyLists(d, from, to);
    await logEvent(env, request, 'lista', `Copiou ${n} lista(s) de ${from}`, to);
    return json({ ok: true, copied: n });
  }

  if (body.action === 'clearlog') {
    // apaga o histórico; só guarda as senhas erradas da última hora (o bloqueio contra tentativas depende delas)
    await d.prepare('DELETE FROM admin_log WHERE ok = 1 OR at <= ?').bind(now() - 3600).run();
    await d.prepare('DELETE FROM events').run();
    if (body.erros) { await d.prepare('DELETE FROM diag').run(); await d.prepare('DELETE FROM term_log').run(); }
    await logEvent(env, request, 'painel', body.erros ? 'Apagou todos os logs (inclusive erros dos aparelhos)' : 'Apagou os logs do painel');
    return json({ ok: true });
  }

  if (body.action === 'clearterm') {
    await d.prepare('DELETE FROM term_log').run();
    await logEvent(env, request, 'painel', 'Limpou o terminal de logs');
    return json({ ok: true });
  }

  if (body.action === 'logoutall') {
    await logEvent(env, request, 'acesso', 'Encerrou o acesso ao painel em todos os aparelhos');
    await destroyAllAdminSessions(env);
    return json({ ok: true }, 200, { 'set-cookie': await destroyAdminSession(env, request) });
  }

  // ---- Listas de um aparelho ----
  if (body.action === 'listsave') {
    const mac = normalizeMac(body.mac);
    if (!mac) return fail('Aparelho inválido.');
    const type = body.type === 'xtream' ? 'xtream' : 'm3u';
    const name = String(body.name ?? '').trim().slice(0, 60);
    if (!name) return fail('Dê um nome para a lista.');
    let url = '', dns = '', user = '', pass = String(body.pass ?? '');
    if (type === 'm3u') {
      url = normalizeUrl(body.url, false);
      if (!isUrl(url)) return fail('Endereço da lista M3U inválido.');
    } else {
      dns = normalizeUrl(body.dns, true); user = String(body.user ?? '').trim();
      if (!isUrl(dns)) return fail('Servidor (DNS) inválido.');
      if (!user) return fail('Informe o usuário.');
    }
    const id = Number(body.id) || 0;
    if (id) {
      const old = await d.prepare('SELECT password FROM playlists WHERE id = ? AND mac = ?').bind(id, mac).first();
      if (!old) return fail('Lista não encontrada.', 404);
      if (type === 'xtream' && pass === '') pass = old.password; // vazio = mantém a senha atual
      await d.prepare('UPDATE playlists SET name = ?, type = ?, url = ?, dns = ?, username = ?, password = ?, updated_at = ? WHERE id = ? AND mac = ?')
        .bind(name, type, url, dns, user, pass, now(), id, mac).run();
      await logEvent(env, request, 'lista', `Editou a lista "${name}"`, mac);
    } else {
      if (type === 'xtream' && !pass) return fail('Informe a senha.');
      const c = await d.prepare('SELECT COUNT(*) AS n FROM playlists WHERE mac = ?').bind(mac).first();
      if ((c?.n ?? 0) >= MAX_PLAYLISTS) return fail(`Máximo de ${MAX_PLAYLISTS} listas por aparelho.`);
      await d.prepare('INSERT INTO playlists (mac, name, type, url, dns, username, password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(mac, name, type, url, dns, user, pass, now(), now()).run();
      await logEvent(env, request, 'lista', `Adicionou a lista "${name}" (${type === 'xtream' ? 'Xtream' : 'M3U'})`, mac);
    }
    return json({ ok: true });
  }
  if (body.action === 'listdel') {
    const mac = normalizeMac(body.mac);
    const old = await d.prepare('SELECT name FROM playlists WHERE id = ? AND mac = ?').bind(Number(body.id) || 0, mac).first();
    await d.prepare('DELETE FROM playlists WHERE id = ? AND mac = ?').bind(Number(body.id) || 0, mac).run();
    if (old) await logEvent(env, request, 'lista', `Removeu a lista "${old.name}"`, mac);
    return json({ ok: true });
  }
  // categoria dos canais com problema (consulta o servidor da lista; guarda 7 dias)
  if (body.action === 'chaninfo') {
    const p = await d.prepare('SELECT * FROM playlists WHERE id = ?').bind(Number(body.pid) || 0).first();
    if (!p) return fail('Lista não encontrada (foi apagada?).', 404);
    const chaves = (Array.isArray(body.chaves) ? body.chaves : []).map(String).slice(0, 60);
    let cats;
    try { cats = await categoriasDosCanais(p, chaves); } catch (e) { return fail('O servidor da lista não respondeu agora.', 502); }
    for (const [k, v] of Object.entries(cats)) {
      await d.prepare('INSERT INTO chan_cat (pid, chave, cat_id, cat, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(pid, chave) DO UPDATE SET cat_id = excluded.cat_id, cat = excluded.cat, at = excluded.at')
        .bind(p.id, k, v.id, v.nome, now()).run();
    }
    return json({ cats });
  }
  if (body.action === 'chantest') {
    const p = await d.prepare('SELECT * FROM playlists WHERE id = ?').bind(Number(body.pid) || 0).first();
    if (!p) return fail('Lista não encontrada (foi apagada?).', 404);
    const chave = String(body.chave || '');
    const r = await testarCanal(p, chave);
    if (r.estado !== 'indisponivel') {
      await d.prepare('INSERT INTO chan_test (pid, stream_id, ok, ms, detalhe, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(pid, stream_id) DO UPDATE SET ok = excluded.ok, ms = excluded.ms, detalhe = excluded.detalhe, at = excluded.at')
        .bind(p.id, chave, r.estado === 'ok' ? 1 : 0, r.ms || 0, r.detalhe || '', now()).run();
    }
    return json(r);
  }
  // testador no computador (PowerShell): cria o aparelho "Este computador" ou gera um código novo
  if (body.action === 'pcnew') {
    const rnd = crypto.getRandomValues(new Uint8Array(9));
    const key = String(100000 + (((rnd[6] << 16) | (rnd[7] << 8) | rnd[8]) % 900000));
    let mac = normalizeMac(body.mac || '');
    if (mac) {
      const dev = await d.prepare("SELECT m.kind FROM devices dv LEFT JOIN device_meta m ON m.mac = dv.mac WHERE dv.mac = ?").bind(mac).first();
      if (!dev || dev.kind !== 'pc') return fail('Computador não encontrado.', 404);
      await d.prepare('UPDATE devices SET key_hash = ? WHERE mac = ?').bind(await hashKey(env, mac, key), mac).run();
      await logEvent(env, request, 'aparelho', 'Gerou um comando novo para o testador do computador', mac);
    } else {
      rnd[0] = (rnd[0] | 0x02) & 0xfe; // endereço local, nunca colide com aparelho real
      mac = [...rnd.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join(':').toUpperCase();
      await d.batch([
        d.prepare('INSERT INTO devices (mac, key_hash, created_at, last_seen) VALUES (?, ?, ?, 0)').bind(mac, await hashKey(env, mac, key), now()),
        d.prepare("INSERT INTO device_meta (mac, label, kind) VALUES (?, 'Este computador', 'pc') ON CONFLICT(mac) DO UPDATE SET kind = 'pc'").bind(mac),
      ]);
      await logEvent(env, request, 'aparelho', 'Criou o testador de canais no computador', mac);
    }
    return json({ ok: true, mac, key });
  }
  // teste de canais pelo celular (o provedor recusa o teste vindo do site)
  if (body.action === 'jobcreate') {
    const mac = normalizeMac(body.mac);
    const dev = mac && await d.prepare("SELECT m.kind FROM devices dv LEFT JOIN device_meta m ON m.mac = dv.mac WHERE dv.mac = ?").bind(mac).first();
    if (!dev) return fail('Aparelho não encontrado.', 404);
    if (dev.kind !== 'celular' && dev.kind !== 'pc') return fail('O teste por aparelho só funciona no celular ou no computador.');
    const p = await d.prepare('SELECT id, name FROM playlists WHERE id = ?').bind(Number(body.pid) || 0).first();
    if (!p) return fail('Lista não encontrada.', 404);
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, 20000);
    if (!ids.length) return fail('Nenhum canal para testar.');
    await d.prepare(`INSERT INTO chan_job (mac, pid, ids, total, feitos, parar, fim, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0, 0, ?, ?)
      ON CONFLICT(mac) DO UPDATE SET pid = excluded.pid, ids = excluded.ids, total = excluded.total, feitos = 0, parar = 0, fim = 0, created_at = excluded.created_at, updated_at = excluded.updated_at`)
      .bind(mac, p.id, JSON.stringify(ids), ids.length, now(), now()).run();
    await logEvent(env, request, 'canais', `Pediu ao ${dev.kind === 'pc' ? 'computador' : 'celular'} para testar ${ids.length} canal(is) da lista "${p.name}"`, mac);
    return json({ ok: true });
  }
  // "Testar telas": os celulares/computadores com esta lista e o app aberto abrem um canal ao mesmo tempo
  if (body.action === 'telascriar') {
    const p = await d.prepare('SELECT * FROM playlists WHERE id = ?').bind(Number(body.pid) || 0).first();
    if (!p) return fail('Lista não encontrada.', 404);
    const sig = assinaturaLista(p);
    const { results: todas } = await d.prepare(`SELECT p.*, COALESCE(m.kind, 'tv') AS kind, COALESCE(m.label, '') AS label, t.at AS visto, COALESCE(t.v, 0) AS v
      FROM playlists p LEFT JOIN device_meta m ON m.mac = p.mac LEFT JOIN tester_seen t ON t.mac = p.mac`).all();
    const daConta = todas.filter((x) => assinaturaLista(x) === sig);
    const nome = nomeAp;
    const abertos = daConta.filter((x) => (x.kind === 'celular' || x.kind === 'pc') && x.v >= 4 && x.visto > now() - 75);
    const fechados = daConta.filter((x) => !abertos.includes(x)).map((x) => ({ nome: nome(x), tv: x.kind === 'tv' }));
    if (!abertos.length) return fail('Nenhum celular ou computador com esta lista está com o NexoTV aberto agora. Abra o app neles (na tela inicial) e tente de novo.');
    const macs = [...new Set(abertos.map((x) => x.mac))];
    const inicio = now() + 30; // os apps perguntam ao site a cada 20 s: todos começam juntos
    const n = Math.max(1, Math.min(4, Number(body.porAparelho) || 1)); // telas abertas em cada aparelho (simula várias no mesmo celular)
    const ins = await d.prepare('INSERT INTO screen_test (pid, sig, inicio, macs, created_at, n) VALUES (?, ?, ?, ?, ?, ?)').bind(p.id, sig, inicio, JSON.stringify(macs), now(), n).run();
    await d.prepare('DELETE FROM screen_test WHERE created_at < ?').bind(now() - 7 * 86400).run();
    await logEvent(env, request, 'canais', `Testou as telas da lista "${p.name}" em ${macs.length} aparelho(s), ${n} por aparelho`);
    return json({ id: ins.meta.last_row_id, inicio, n, agora: now(), aparelhos: abertos.filter((x, i, a) => a.findIndex((y) => y.mac === x.mac) === i).map((x) => ({ mac: x.mac, nome: nome(x) })), fechados });
  }
  if (body.action === 'jobstop') {
    await d.prepare('UPDATE chan_job SET parar = 1 WHERE mac = ?').bind(normalizeMac(body.mac) || '').run();
    return json({ ok: true });
  }
  // oculta/mostra canais da lista em todos os aparelhos que usam essa lista
  if (body.action === 'chanhide') {
    const p = await d.prepare('SELECT * FROM playlists WHERE id = ?').bind(Number(body.pid) || 0).first();
    if (!p && !(body.sig && !body.on)) return fail('Lista não encontrada.', 404);
    const sig = p ? assinaturaLista(p) : String(body.sig);
    const itens = (Array.isArray(body.itens) ? body.itens : []).slice(0, 2000);
    const st = itens.map((x) => body.on
      ? d.prepare('INSERT INTO chan_hide (sig, stream_id, nome, at) VALUES (?, ?, ?, ?) ON CONFLICT(sig, stream_id) DO NOTHING').bind(sig, String(x.id), String(x.n || '').slice(0, 120), now())
      : d.prepare('DELETE FROM chan_hide WHERE sig = ? AND stream_id = ?').bind(sig, String(x.id)));
    for (let i = 0; i < st.length; i += 50) await d.batch(st.slice(i, i + 50));
    await logEvent(env, request, 'canais', `${body.on ? 'Ocultou' : 'Voltou a mostrar'} ${itens.length} canal(is) da lista "${p ? p.name : 'removida'}"`);
    return json({ ok: true });
  }
  // bloqueia/desbloqueia uma categoria de canais da lista (vale para os celulares com essa lista)
  if (body.action === 'catblock') {
    const sig = String(body.sig || ''), cid = String(body.cat_id || '');
    const tipo = ['live', 'vod', 'series'].includes(body.tipo) ? body.tipo : 'live';
    if (!sig || !cid) return fail('Categoria inválida.');
    if (body.on) await d.prepare('INSERT INTO cat_block (sig, tipo, cat_id, cat, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(sig, tipo, cat_id) DO UPDATE SET cat = excluded.cat, at = excluded.at').bind(sig, tipo, cid, String(body.cat || '').slice(0, 120), now()).run();
    else await d.prepare('DELETE FROM cat_block WHERE sig = ? AND tipo = ? AND cat_id = ?').bind(sig, tipo, cid).run();
    const nomeTipo = { live: 'canais', vod: 'filmes', series: 'séries' }[tipo];
    await logEvent(env, request, 'canais', `${body.on ? 'Bloqueou' : 'Desbloqueou'} a categoria de ${nomeTipo} "${String(body.cat || cid).slice(0, 80)}" em todos os aparelhos da lista`);
    return json({ ok: true });
  }
  // Ocultar / mostrar categorias só neste aparelho (canais, filmes ou séries)
  if (body.action === 'devcatblock') {
    const mac = normalizeMac(body.mac);
    const p = mac && await d.prepare('SELECT * FROM playlists WHERE id = ? AND mac = ?').bind(Number(body.pid) || 0, mac).first();
    if (!p) return fail('Lista não encontrada.');
    const tipo = ['live', 'vod', 'series'].includes(body.tipo) ? body.tipo : '';
    const itens = (Array.isArray(body.itens) ? body.itens : []).slice(0, 500).filter((x) => x && String(x.id || '') !== '');
    if (!tipo || !itens.length) return fail('Escolha pelo menos uma categoria.');
    const sig = assinaturaLista(p), t = now();
    await d.batch(itens.map((x) => body.on
      ? d.prepare('INSERT INTO device_cat_block (mac, sig, tipo, cat_id, cat, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(mac, sig, tipo, cat_id) DO UPDATE SET cat = excluded.cat, at = excluded.at').bind(mac, sig, tipo, String(x.id).slice(0, 300), String(x.nome || '').slice(0, 120), t)
      : d.prepare('DELETE FROM device_cat_block WHERE mac = ? AND sig = ? AND tipo = ? AND cat_id = ?').bind(mac, sig, tipo, String(x.id).slice(0, 300))));
    const nomeTipo = { live: 'canais', vod: 'filmes', series: 'séries' }[tipo];
    const qual = itens.length === 1 ? `"${String(itens[0].nome || itens[0].id).slice(0, 60)}"` : `${itens.length} categorias`;
    await logEvent(env, request, 'aparelho', `${body.on ? 'Ocultou' : 'Mostrou'} ${qual} de ${nomeTipo}`, mac);
    return json({ ok: true });
  }
  if (body.action === 'adultblock') {
    const mac = normalizeMac(body.mac);
    if (!mac) return fail('Aparelho inválido.');
    await d.prepare('INSERT INTO device_flags (mac, adult_block) VALUES (?, ?) ON CONFLICT(mac) DO UPDATE SET adult_block = excluded.adult_block').bind(mac, body.on ? 1 : 0).run();
    await logEvent(env, request, 'aparelho', body.on ? 'Bloqueou conteúdo adulto' : 'Liberou conteúdo adulto', mac);
    return json({ ok: true });
  }
  if (body.action === 'devicedel') {
    const mac = normalizeMac(body.mac);
    if (!mac) return fail('Aparelho inválido.');
    await d.batch(['playlists', 'backups', 'restores', 'device_meta', 'device_flags', 'sessions', 'diag', 'term_log', 'device_status', 'watch_log', 'device_cat_block', 'devices']
      .map((t) => d.prepare(`DELETE FROM ${t} WHERE mac = ?`).bind(mac)));
    await logEvent(env, request, 'aparelho', 'Removeu o aparelho (listas e backups apagados)', mac);
    return json({ ok: true });
  }

  // remoção em massa (caixas de seleção na lista de aparelhos)
  if (body.action === 'devicedelmany') {
    const macs = [...new Set((Array.isArray(body.macs) ? body.macs : []).map(normalizeMac).filter(Boolean))].slice(0, 200);
    if (!macs.length) return fail('Nenhum aparelho selecionado.');
    const tabs = ['playlists', 'backups', 'restores', 'device_meta', 'device_flags', 'sessions', 'diag', 'term_log', 'device_status', 'watch_log', 'device_cat_block', 'devices'];
    for (let i = 0; i < macs.length; i += 8) {
      const g = macs.slice(i, i + 8);
      await d.batch(g.flatMap((mac) => tabs.map((t) => d.prepare(`DELETE FROM ${t} WHERE mac = ?`).bind(mac))));
    }
    await logEvent(env, request, 'aparelho', `Removeu ${macs.length} aparelho(s) de uma vez (listas e backups apagados)`, '');
    return json({ ok: true, removed: macs.length });
  }
  if (body.action === 'cancelrestore') {
    const mac = normalizeMac(body.mac);
    await d.prepare('DELETE FROM restores WHERE mac = ?').bind(mac).run();
    await logEvent(env, request, 'backup', 'Cancelou a restauração pendente', mac);
    return json({ ok: true });
  }
  return fail('Ação desconhecida.');
}

function safeParse(s) { try { return JSON.parse(s); } catch { return null; } }

async function listsFor(d, mac) {
  const { results } = await d.prepare('SELECT id, name, type, url, dns, username FROM playlists WHERE mac = ? ORDER BY id').bind(mac).all();
  return results.map((r) => ({ id: r.id, name: r.name, type: r.type, url: r.url, dns: r.dns, user: r.username }));
}
const listSig = (l) => (l.type === 'xtream' ? `x|${String(l.dns).toLowerCase()}|${String(l.user).toLowerCase()}` : `m|${String(l.url).toLowerCase()}`);

// Os dados da TV usam o id da lista nas chaves (fav_<id>_...). Troca pelos ids das mesmas listas no destino.
function remapLists(data, srcLists, dstLists) {
  const dstBySig = new Map(dstLists.map((l) => [listSig(l), l.id]));
  const idMap = new Map();
  for (const l of srcLists) { const t = dstBySig.get(listSig(l)); if (t != null) idMap.set(String(l.id), String(t)); }
  const out = {};
  for (const [k, v] of Object.entries(data || {})) {
    const m = /^fav_(\d+)_(.+)$/.exec(k);
    if (m) { if (idMap.has(m[1])) out[`fav_${idMap.get(m[1])}_${m[2]}`] = v; }
    else out[k] = v;
  }
  return out;
}

async function copyLists(d, from, to) {
  const have = new Set((await listsFor(d, to)).map(listSig));
  const { results } = await d.prepare('SELECT * FROM playlists WHERE mac = ? ORDER BY id').bind(from).all();
  let n = 0;
  for (const p of results) {
    if (have.has(listSig({ type: p.type, url: p.url, dns: p.dns, user: p.username }))) continue;
    await d.prepare('INSERT INTO playlists (mac, name, type, url, dns, username, password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(to, p.name, p.type, p.url, p.dns, p.username, p.password, now(), now()).run();
    n++;
  }
  return n;
}

const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };

// Conta Xtream da lista (Xtream direto ou M3U no formato get.php?username=&password=)
function xtreamAccount(p) {
  if (p.type === 'xtream' && p.dns && p.username) return { base: p.dns.replace(/\/+$/, ''), user: p.username, pass: p.password };
  try {
    const u = new URL(p.url);
    const user = u.searchParams.get('username'), pass = u.searchParams.get('password');
    if (user && pass && /get\.php$/i.test(u.pathname)) return { base: `${u.protocol}//${u.host}${u.pathname.replace(/\/get\.php$/i, '')}`, user, pass };
  } catch { /* não é URL */ }
  return null;
}

async function checkXtream(acc) {
  const url = `${acc.base}/player_api.php?username=${encodeURIComponent(acc.user)}&password=${encodeURIComponent(acc.pass)}`;
  try {
    const r = await fetch(url, { headers: { 'user-agent': 'NexoTV/1.0' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return { ok: 0, exp: 0, status: '', active: 0, max: 0, error: `Servidor respondeu ${r.status}` };
    const j = await r.json();
    const ui = j && j.user_info;
    if (!ui || String(ui.auth) !== '1') return { ok: 0, exp: 0, status: '', active: 0, max: 0, error: 'Usuário ou senha recusados' };
    return { ok: 1, exp: Number(ui.exp_date) || 0, status: String(ui.status || ''), active: Number(ui.active_cons) || 0, max: Number(ui.max_connections) || 0, error: '' };
  } catch (e) {
    return { ok: 0, exp: 0, status: '', active: 0, max: 0, error: e && e.name === 'TimeoutError' ? 'Servidor não respondeu' : 'Não foi possível consultar' };
  }
}
