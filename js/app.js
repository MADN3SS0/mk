'use strict';
const CFG = window.MK_CONFIG;
const root = document.getElementById('root'), dlg = document.getElementById('dlg');
const REDIRECT = location.origin + location.pathname;
const EMOJIS = '😀 😂 🤣 😊 😍 😘 😎 🤔 😅 😭 😡 😱 🥳 😴 🤯 🙄 😏 🥲 😇 🤓 👍 👎 👏 🙏 💪 🤝 👀 🔥 ✨ 🎉 ❤️ 💔 💯 ✅ ❌ ⚽ 🎮 🎵 🍕 🍔 ☕ 📚 ✏️ 🧠 💀 🤡 🐶 🐱'.split(' ');
const AVATARS = [...Array.from({length:12}, (_,i) => `avatars/${String(i+1).padStart(2,'0')}.svg`), 'avatars/99.svg'];

let sb, me = null, settings = {}, convs = [], cur = null, msgs = [], channel = null, started = false, recovering = false;
let loadingOld = false, noMore = false, readTimer = null, lastReadSent = {}, lastTyping = 0, typers = {};
const signed = new Map();
const REACTIONS = ['👍','❤️','😂','😮','😢','🔥'];
let reacts = {}, polls = {}, reminders = [], rec = null;
const players = new Map();
const ICONS = {
  users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  group:'M12 5v14M5 12h14', plus:'M12 5v14M5 12h14',
  gear:'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  smile:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
  send:'M22 2 11 13M22 2l-7 20-4-9-9-4z', back:'M19 12H5M12 19l-7-7 7-7', more:'M12 5h.01M12 12h.01M12 19h.01',
  close:'M18 6 6 18M6 6l12 12', down:'M12 5v14M19 12l-7 7-7-7',
  search:'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16M21 21l-4.35-4.35',
  mic:'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3M19 10v2a7 7 0 0 1-14 0v-2M12 19v3',
  play:'M6 4l14 8-14 8z', pause:'M7 4v16M17 4v16', trash:'M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6',
  image:'M3 3h18v18H3zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3M21 15l-5-5L5 21',
  chart:'M6 20v-7M12 20V4M18 20V9', pin:'M12 17v5M8 3h8l-1 6 3 3v2H6v-2l3-3z',
  bellOff:'M13.73 21a2 2 0 0 1-3.46 0M18.6 13A17 17 0 0 1 18 8M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14M18 8a6 6 0 0 0-9.33-5M1 1l22 22',
  bell:'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0',
  key:'M7.5 21a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11M11.4 11.6 21 2M16 7l3 3'
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'ic'); svg.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', ICONS[name]); svg.append(p); return svg;
}
const ib = (name, label, onclick, props = {}) => h('button', {type:'button', class:'ib', title:label, 'aria-label':label, onclick, ...props}, icon(name));

// ---------- utilitários (todo o texto entra por textContent: sem HTML de utilizadores) ----------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter(x => x != null && x !== false));
  return el;
}
const $ = s => document.querySelector(s);
const avatar = (url, cls = '') => h('img', {class:'av ' + cls, src: url || AVATARS[0], alt: ''});
let toastTimer;
function toast(t) { $('#toast').textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').textContent = '', 3500); }
function errText(e) {
  const m = (e && (e.message || e.code)) || '';
  const map = [[/invalid login/i,'Email ou palavra-passe errados.'],[/not confirmed/i,'Confirma primeiro o teu email.'],
    [/already registered/i,'Esse email já está registado.'],[/database error saving/i,'Esse username já está a ser usado.'],
    [/password/i,'Palavra-passe fraca: usa pelo menos 8 caracteres.'],[/rate limit|security purposes|too many/i,'Demasiadas tentativas. Espera um pouco.'],
    [/expired|invalid.*link/i,'O link expirou. Pede um novo.'],[/not authorized/i,'O envio de email ainda não está configurado (ver README).'],
    [/slow_down/,'Calma, mais devagar.'],[/poll_closed/,'A enquete já fechou.'],[/invalid_poll/,'Escreve uma pergunta e 2 a 6 opções.'],
    [/invalid_date/,'Essa data não é válida.'],[/too_many/,'Este grupo já tem demasiados lembretes.'],
    [/not_friends/,'Só podes falar com amigos aceites.'],[/not_allowed|not_member/,'Não tens permissão para isso.']];
  return (map.find(([r]) => r.test(m)) || [0, 'Algo correu mal. Tenta outra vez.'])[1];
}
async function rpc(name, args) { const {data, error} = await sb.rpc(name, args); if (error) throw error; return data; }
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast(errText(e)); } };
function modal(title, ...body) {
  const kids = body.flat().filter(x => x != null && x !== false);
  dlg.replaceChildren(h('div', {class:'line'}, h('h2', {class:'grow'}, title), ib('close', 'Fechar', () => dlg.close())), ...kids);
  if (!dlg.open) dlg.showModal();
}
async function compress(file, side, maxBytes) {
  const bmp = await createImageBitmap(file);
  let scale = Math.min(1, side / Math.max(bmp.width, bmp.height)), q = .82, blob;
  for (let i = 0; i < 6; i++) {
    const c = h('canvas', {width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale)});
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
    if (blob.size <= maxBytes) break;
    q -= .1; scale *= .85;
  }
  return blob;
}

// ---------- autenticação ----------
function authScreen(mode = 'login', note = '') {
  let pick = AVATARS[0];
  const err = h('p', {class:'err', role:'alert'}, note);
  const email = h('input', {type:'email', placeholder:'Email', required:true, autocomplete:'email'});
  const pass = h('input', {type:'password', placeholder:'Palavra-passe (mín. 8)', required:true, minLength:8, autocomplete: mode === 'login' ? 'current-password' : 'new-password'});
  const user = h('input', {placeholder:'Username (a-z, 0-9, . _)', required:true, pattern:'[a-z0-9._]{3,20}', autocapitalize:'none'});
  const picks = h('div', {class:'picks'}, AVATARS.map((a, i) => h('button', {type:'button', class: i ? '' : 'on', 'aria-label':'Avatar ' + (i+1),
    onclick: ev => { pick = a; picks.querySelectorAll('button').forEach(b => b.classList.remove('on')); ev.currentTarget.classList.add('on'); }}, avatar(a))));
  const submit = async ev => {
    ev.preventDefault(); err.textContent = '';
    const btn = ev.target.querySelector('.btn'); btn.disabled = true;
    try {
      if (mode === 'login') {
        const {error} = await sb.auth.signInWithPassword({email: email.value, password: pass.value});
        if (error) { if (/not confirmed/i.test(error.message)) return confirmScreen(email.value); throw error; }
      } else if (mode === 'signup') {
        if (!await rpc('username_available', {p: user.value})) { err.textContent = 'Esse username já está a ser usado.'; return; }
        const {data, error} = await sb.auth.signUp({email: email.value, password: pass.value,
          options: {emailRedirectTo: REDIRECT, data: {username: user.value, avatar: pick}}});
        if (error) throw error;
        if (data.user && data.user.identities && !data.user.identities.length) { err.textContent = 'Esse email já está registado.'; return; }
        if (!data.session) confirmScreen(email.value);
      } else {
        const {error} = await sb.auth.resetPasswordForEmail(email.value, {redirectTo: REDIRECT});
        if (error) throw error;
        authScreen('login', 'Se o email existir, vais receber um link.');
      }
    } catch (e) { err.textContent = errText(e); }
    finally { btn.disabled = false; }
  };
  const link = (text, to) => h('button', {type:'button', onclick:() => authScreen(to)}, text);
  root.replaceChildren(h('div', {class:'auth'}, h('form', {class:'card', onsubmit:submit},
    h('div', {class:'logo'}, 'MK'),
    mode === 'signup' && [user, h('p', {class:'mut'}, 'Escolhe um avatar (depois podes carregar uma foto):'), picks],
    email, mode !== 'forgot' && pass, err,
    h('button', {class:'btn'}, mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Criar conta' : 'Enviar link'),
    mode === 'login' ? [link('Criar conta', 'signup'), link('Esqueci-me da palavra-passe', 'forgot')] : link('Voltar ao início', 'login'))));
}
function confirmScreen(email) {
  root.replaceChildren(h('div', {class:'center'}, h('h1', {}, 'Confirma o teu email'),
    h('p', {}, 'Enviámos um link para ' + email + '. Vê também o spam.'),
    h('button', {class:'btn', onclick: guard(async () => {
      const {error} = await sb.auth.resend({type:'signup', email, options:{emailRedirectTo: REDIRECT}});
      if (error) throw error; toast('Email reenviado.'); })}, 'Reenviar email'),
    h('button', {onclick:() => authScreen()}, 'Voltar')));
}
function newPasswordScreen() {
  const p = h('input', {type:'password', minLength:8, required:true, placeholder:'Nova palavra-passe', autocomplete:'new-password'});
  root.replaceChildren(h('div', {class:'auth'}, h('form', {class:'card', onsubmit: guard(async ev => {
    ev.preventDefault();
    const {error} = await sb.auth.updateUser({password: p.value});
    if (error) throw error;
    recovering = false; toast('Palavra-passe alterada.'); start();
  })}, h('h1', {}, 'Nova palavra-passe'), p, h('button', {class:'btn'}, 'Guardar'))));
}
function blockedScreen(title, text) {
  root.replaceChildren(h('div', {class:'center'}, h('h1', {}, title), h('p', {}, text),
    h('button', {class:'btn', onclick:() => location.reload()}, 'Atualizar'), h('button', {onclick: logout}, 'Sair')));
}
const logout = async () => { await sb.auth.signOut(); location.reload(); };

// ---------- arranque e tempo real ----------
async function start() {
  const {data:{user}} = await sb.auth.getUser();
  if (!user) return authScreen();
  const {data, error} = await sb.from('profiles').select('*').eq('id', user.id).single();
  if (error) return blockedScreen('Sem ligação', 'Não foi possível carregar o teu perfil.');
  me = data;
  if (me.status === 'banned') return blockedScreen('Conta bloqueada', 'O administrador bloqueou esta conta.');
  await connect();
  if (me.status === 'pending') return blockedScreen('À espera de aprovação', 'O administrador ainda não aprovou a tua conta.');
  const s = await sb.from('app_settings').select('*');
  settings = Object.fromEntries((s.data || []).map(r => [r.key, r.value]));
  shell(); await refresh(); started = true;
}
async function connect() {
  if (channel || me.status !== 'active') return;
  await sb.realtime.setAuth();
  let first = true;
  channel = sb.channel('user:' + me.id, {config:{private:true}})
    .on('broadcast', {event:'message'}, ({payload}) => onMessage(payload))
    .on('broadcast', {event:'read'}, ({payload}) => onRead(payload))
    .on('broadcast', {event:'typing'}, ({payload}) => onTyping(payload))
    .on('broadcast', {event:'reaction'}, ({payload}) => { if (payload.conversation_id === cur) { reacts[payload.message_id] = payload.list; renderMsgs(); } })
    .on('broadcast', {event:'poll'}, ({payload}) => { if (payload.conversation_id === cur) loadPolls([payload.message_id]); })
    .on('broadcast', {event:'reminder'}, ({payload}) => { if (payload.conversation_id === cur) loadReminders(); })
    .on('broadcast', {event:'refresh'}, async () => {
      const {data} = await sb.from('profiles').select('status').eq('id', me.id).single();
      if (data && data.status !== me.status) return location.reload();
      refresh();
    })
    .subscribe(status => { if (status === 'SUBSCRIBED') { if (!first) catchUp(); first = false; } });
}
async function refresh() {
  convs = await rpc('my_conversations');
  if (cur && !convs.some(c => c.id === cur)) closeChat();
  renderList(); if (cur) { renderHead(); renderMsgs(); }
}
async function catchUp() {
  if (!started) return;
  await refresh();
  if (!cur) return;
  const {data} = await sb.from('messages').select('*').eq('conversation_id', cur).gt('id', msgs.at(-1)?.id || 0).order('id').limit(200);
  (data || []).forEach(m => addMessage(m));
  await loadExtras(msgs); loadReminders();
}
function onMessage(m) {
  const c = convs.find(x => x.id === m.conversation_id);
  if (!c) return refresh();
  c.last = m; c.sort = m.created_at;
  delete typers[m.sender_id];
  if (m.sender_id !== me.id && (cur !== c.id || !isVisibleAtBottom())) { c.unread++; if (!c.muted) beep(); }
  convs.sort((a, b) => b.sort.localeCompare(a.sort));
  if (cur === c.id) addMessage(m);
  renderList();
}
function onRead(p) {
  const member = convs.find(c => c.id === p.conversation_id)?.members.find(x => x.id === p.user_id);
  if (!member) return;
  member.read = p.last_read_message_id;
  if (p.user_id === me.id) { convs.find(c => c.id === p.conversation_id).unread = 0; renderList(); }
  if (cur === p.conversation_id) renderMsgs();
}
function onTyping(p) {
  if (p.user_id === me.id || p.conversation_id !== cur) return;
  clearTimeout(typers[p.user_id]);
  typers[p.user_id] = setTimeout(() => { delete typers[p.user_id]; showTyping(); }, 4000);
  showTyping();
}

// ---------- ecrã principal ----------
const conv = () => convs.find(c => c.id === cur);
const other = c => c.members.find(m => m.id !== me.id);
const title = c => c.type === 'group' ? c.name : other(c)?.display_name || 'Conversa';
const picture = c => c.type === 'group' ? c.avatar_url || AVATARS[7] : other(c)?.avatar_url;
const hhmm = d => new Date(d).toLocaleTimeString('pt-PT', {hour:'2-digit', minute:'2-digit'});
const preview = m => !m ? 'Sem mensagens' : ({gif:'GIF', image:'Foto', audio:'Nota de voz', poll:'Enquete: ' + m.content})[m.kind] || m.content;

function shell() {
  root.replaceChildren(h('div', {class:'app', id:'app'},
    h('aside', {class:'side'},
      h('div', {class:'bar'}, h('button', {onclick: profileDialog, 'aria-label':'O meu perfil', id:'mybtn'}, avatar(me.avatar_url)),
        h('strong', {class:'grow'}, 'MK'),
        ib('users', 'Amigos', guard(friendsDialog)),
        ib('plus', 'Novo grupo', guard(groupDialog)),
        me.role === 'admin' && ib('gear', 'Administração', guard(adminDialog))),
      h('nav', {class:'list', id:'list'})),
    h('main', {class:'main', id:'main'}, h('div', {class:'center mut'}, 'Escolhe uma conversa ou adiciona amigos.'))));
}
function renderList() {
  const list = $('#list'); if (!list) return;
  list.replaceChildren(...convs.map(c => h('button', {class:'item' + (c.id === cur ? ' on' : ''), onclick: guard(() => openChat(c.id))},
    avatar(picture(c)), h('div', {class:'grow'}, h('div', {class:'ell name'}, title(c), c.muted && icon('bellOff')), h('div', {class:'mut ell'}, preview(c.last))),
    h('div', {class:'mut'}, c.last ? hhmm(c.last.created_at) : '', c.unread ? h('div', {class:'badge' + (c.muted ? ' quiet' : '')}, c.unread > 99 ? '99+' : c.unread) : null))));
  const n = convs.reduce((a, c) => a + (c.muted ? 0 : c.unread), 0);
  document.title = n ? `(${n > 99 ? '99+' : n}) MK` : 'MK';
  if (!convs.length) list.append(h('p', {class:'center mut'}, 'Ainda não tens conversas.'));
}
function closeChat() { stopRec(true); stopAudio(); cur = null; msgs = []; $('#app')?.classList.remove('open'); $('#main')?.replaceChildren(h('div', {class:'center mut'}, 'Escolhe uma conversa.')); }
async function openChat(id) {
  stopRec(true); stopAudio(); cur = id; msgs = []; noMore = false; typers = {}; reacts = {}; polls = {}; reminders = [];
  const box = h('div', {class:'msgs', id:'msgs', onscroll: () => { if (box.scrollTop < 60) loadOlder(); if (atBottom()) { $('#down').classList.add('hide'); scheduleRead(); } }});
  const input = h('textarea', {id:'input', rows:1, placeholder:'Mensagem', maxLength:4000, 'aria-label':'Mensagem',
    onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendText(); } },
    oninput: () => { composerMode(); if (input.value && Date.now() - lastTyping > 3000) { lastTyping = Date.now(); sb.rpc('send_typing', {p_conv: cur}).then(() => {}); } }});
  const file = h('input', {type:'file', accept:'image/*', class:'hide', onchange: guard(async () => { const f = file.files[0]; file.value = ''; if (f) await sendImage(f); })});
  $('#main').replaceChildren(h('div', {class:'bar', id:'head'}), h('div', {id:'pins'}), box,
    h('button', {class:'down hide', id:'down', onclick: toBottom}, icon('down'), 'Nova mensagem'),
    h('div', {class:'warn hide', id:'warn', role:'alert'}), h('div', {class:'pop hide', id:'pop'}),
    h('div', {class:'typing', id:'typing'}),
    h('div', {class:'compose', id:'compose'},
      ib('plus', 'Anexar', attachMenu), ib('smile', 'Emojis', emojiPicker),
      CFG.KLIPY_KEY && h('button', {type:'button', class:'ib gif', id:'gifbtn', onclick: gifPicker, 'aria-label':'GIF'}, 'GIF'),
      file, input,
      ib('mic', 'Gravar nota de voz', guard(startRec), {id:'micbtn'}),
      ib('send', 'Enviar', sendText, {id:'send', class:'ib primary hide'})),
    h('div', {class:'compose hide', id:'recbar'}));
  $('#app').classList.add('open'); renderHead(); renderList();
  const {data, error} = await sb.from('messages').select('*').eq('conversation_id', id).order('id', {ascending:false}).limit(40);
  if (error) throw error;
  if (cur !== id) return;
  msgs = data.reverse(); noMore = data.length < 40;
  renderMsgs(); toBottom(); scheduleRead();
  loadReminders(); await loadExtras(msgs); if (cur === id) toBottom();
}
function renderHead() {
  const c = conv(), head = $('#head'); if (!c || !head) return;
  head.replaceChildren(ib('back', 'Voltar', () => { closeChat(); renderList(); }, {class:'ib back'}), avatar(picture(c)),
    h('div', {class:'grow'}, h('div', {class:'ell'}, title(c)), h('div', {class:'mut ell'}, c.type === 'group' ? c.members.map(m => m.display_name).join(', ') : '@' + (other(c)?.username || ''))),
    ib('search', 'Pesquisar', searchDialog), ib('more', 'Opções', chatMenu));
}
const atBottom = () => { const b = $('#msgs'); return !b || b.scrollHeight - b.scrollTop - b.clientHeight < 80; };
const isVisibleAtBottom = () => document.visibilityState === 'visible' && atBottom();
function toBottom() { const b = $('#msgs'); if (b) b.scrollTop = b.scrollHeight; $('#down')?.classList.add('hide'); }
function addMessage(m) {
  if (msgs.some(x => x.id === m.id)) return;
  const stick = atBottom() || m.sender_id === me.id;
  msgs.push(m); msgs.sort((a, b) => a.id - b.id);
  if (m.kind === 'poll') loadPolls([m.id]);
  renderMsgs(m.id);
  if (stick) { toBottom(); scheduleRead(); } else $('#down').classList.remove('hide');
  showTyping();
}
async function loadOlder() {
  if (loadingOld || noMore || !msgs.length) return;
  loadingOld = true;
  const id = cur, {data} = await sb.from('messages').select('*').eq('conversation_id', id).lt('id', msgs[0].id).order('id', {ascending:false}).limit(40);
  if (cur === id && data) {
    noMore = data.length < 40; const b = $('#msgs'), from = b.scrollHeight - b.scrollTop;
    msgs = data.reverse().concat(msgs); await loadExtras(data); renderMsgs(); b.scrollTop = b.scrollHeight - from;
  }
  loadingOld = false;
}
function dayLabel(d) {
  const x = new Date(d).toDateString(), now = new Date(), y = new Date(now - 864e5);
  return x === now.toDateString() ? 'Hoje' : x === y.toDateString() ? 'Ontem' : new Date(d).toLocaleDateString('pt-PT', {day:'numeric', month:'long', year:'numeric'});
}
async function signedUrl(path) {
  if (!signed.has(path)) signed.set(path, sb.storage.from('media').createSignedUrl(path, 86400).then(r => r.data?.signedUrl || ''));
  return signed.get(path);
}
function media(m) {
  const img = h('img', {class:'pic', alt: m.kind === 'gif' ? 'GIF' : 'Foto', onload: () => { if (m.fresh) toBottom(); }});
  if (m.kind === 'gif') img.src = m.media_url;
  else signedUrl(m.media_url).then(u => { img.src = u; });
  return img;
}
function renderMsgs(freshId) {
  const box = $('#msgs'), c = conv(); if (!box || !c) return;
  const keep = box.scrollTop, out = [], who = Object.fromEntries(c.members.map(m => [m.id, m]));
  // em grupos: cada leitor aparece só debaixo da última mensagem que viu
  const viewers = {};
  if (c.type === 'group') for (const u of c.members) if (u.id !== me.id) {
    const seen = msgs.filter(m => m.id <= u.read && m.sender_id === me.id).at(-1);
    if (seen) (viewers[seen.id] ||= []).push(u);
  }
  msgs.forEach((m, i) => {
    const prev = msgs[i-1], next = msgs[i+1], day = dayLabel(m.created_at), mine = m.sender_id === me.id;
    if (!prev || dayLabel(prev.created_at) !== day) out.push(h('div', {class:'day'}, day));
    const first = !prev || prev.sender_id !== m.sender_id || dayLabel(prev.created_at) !== day;
    const last = !next || next.sender_id !== m.sender_id || dayLabel(next.created_at) !== day;
    const u = who[m.sender_id], grp = c.type === 'group' && !mine;
    const emo = m.kind === 'emoji'; m.fresh = m.id === freshId;
    const seen = c.type === 'direct' && (other(c)?.read || 0) >= m.id;
    out.push(h('div', {class:['row', mine && 'mine', first && 'first', last && !emo && 'tail', emo && 'emo', m.fresh && 'new'].filter(Boolean).join(' ')},
      grp && (first ? avatar(u?.avatar_url, 's') : h('span', {class:'av s'})),
      h('div', {class:'bubble', tabindex:0, 'data-mid': m.id,
          onclick: ev => { if (!ev.target.closest('button,input,a')) messageSheet(m); },
          onkeydown: ev => { if (ev.key === 'Enter' && ev.target === ev.currentTarget) messageSheet(m); }},
        grp && first && h('div', {class:'who'}, u?.display_name || 'Saiu do grupo'),
        m.kind === 'gif' || m.kind === 'image' ? media(m) : m.kind === 'audio' ? voice(m) : m.kind === 'poll' ? pollView(m) : m.content,
        h('span', {class:'meta'}, hhmm(m.created_at), mine && c.type === 'direct' &&
          h('span', {class:'tick' + (seen ? ' seen' : ''), title: seen ? 'Vista' : 'Enviada', 'aria-label': seen ? 'Vista' : 'Enviada'}, seen ? '✓✓' : '✓')),
        reactionChips(m))));
    const v = viewers[m.id];
    if (v) out.push(h('div', {class:'viewers', title:'Visto por ' + v.map(x => x.display_name).join(', ')},
      'Vista', v.slice(0, 6).map(x => avatar(x.avatar_url, 'xs')), v.length > 6 ? '+' + (v.length - 6) : null));
  });
  box.replaceChildren(...out); box.scrollTop = keep;
}
function scheduleRead() {
  if (readTimer) return;
  const wait = Math.max(300, 5000 - (Date.now() - (lastReadSent[cur] || 0)));   // no máximo 1 vez por 5 s e por conversa
  const id = cur;
  readTimer = setTimeout(async () => {
    readTimer = null;
    if (cur !== id) return scheduleRead();
    const last = msgs.at(-1), c = conv();
    if (!last || !c || !isVisibleAtBottom()) return;
    c.unread = 0; renderList();
    if ((c.members.find(m => m.id === me.id)?.read || 0) >= last.id) return;
    lastReadSent[id] = Date.now();
    await sb.rpc('mark_read', {p_conv: id, p_msg: last.id});
  }, wait);
}
function showTyping() {
  const el = $('#typing'); if (!el) return;
  const names = Object.keys(typers).map(id => conv()?.members.find(m => m.id === id)?.display_name).filter(Boolean);
  el.textContent = names.length ? names.join(', ') + (names.length > 1 ? ' estão a escrever…' : ' está a escrever…') : '';
}

// ---------- envio e anti-spam (o servidor decide; aqui só mostramos o aviso) ----------
const blockedUntil = {send: 0, gif: 0};
function limited(res, kind) {
  const what = res.reason === 'gif' ? 'gif' : res.reason === 'repeat' ? null : 'send';
  const w = $('#warn'), ms = Math.max(1, res.retry_after) * 1000;
  w.textContent = kind === 'gif' ? 'Calma, manda mais devagar.' : 'Calma, escreve mais devagar.';
  w.classList.remove('hide'); clearTimeout(w.t); w.t = setTimeout(() => w.classList.add('hide'), ms);
  if (what) { blockedUntil[what] = Date.now() + ms; lockButtons(); setTimeout(lockButtons, ms + 20); }
}
function lockButtons() {
  const s = $('#send'), g = $('#gifbtn');
  if (s) s.disabled = Date.now() < blockedUntil.send;
  if (g) g.disabled = Date.now() < Math.max(blockedUntil.gif, blockedUntil.send);
}
async function send(kind, content, mediaUrl) {
  if (Date.now() < blockedUntil.send || (kind === 'gif' && Date.now() < blockedUntil.gif)) return false;
  const res = await rpc('send_message', {p_conv: cur, p_kind: kind, p_content: content, p_media: mediaUrl});
  if (!res.ok) { limited(res, kind); return false; }
  if (res.message.conversation_id === cur) addMessage(res.message);
  return true;
}
let sending = false;
const sendText = guard(async () => {
  const input = $('#input'), text = input.value.trim();
  if (!text || sending) return;
  sending = true;
  try {
    const emoji = /^(\p{Extended_Pictographic}|\uFE0F|\u200D|\s){1,12}$/u.test(text);
    if (await send(emoji ? 'emoji' : 'text', text, null)) { if (input.value.trim() === text) input.value = ''; composerMode(); }
  } finally { sending = false; input.focus(); }
});
async function sendImage(f) {
  const id = cur, blob = await compress(f, 1280, 200000), path = `${id}/${me.id}/${crypto.randomUUID()}.jpg`;
  const {error} = await sb.storage.from('media').upload(path, blob, {contentType:'image/jpeg'});
  if (error) throw error;
  if (cur === id) await send('image', null, path);
}
function emojiPicker() {
  const p = $('#pop');
  if (p.dataset.kind === 'emoji' && !p.classList.contains('hide')) return p.classList.add('hide');
  p.dataset.kind = 'emoji'; p.classList.remove('hide');
  p.replaceChildren(h('div', {class:'emojis'}, EMOJIS.map(e => h('button', {onclick:() => { const i = $('#input'); i.setRangeText(e, i.selectionStart, i.selectionEnd, 'end'); composerMode(); i.focus(); }}, e))));
}
// procura o primeiro URL de imagem KLIPY dentro do tamanho pedido
function gifUrl(item, sizes) {
  for (const s of sizes) for (const f of ['gif', 'webp']) { const u = item?.file?.[s]?.[f]?.url; if (u) return u; }
  return null;
}
function gifPicker() {
  const p = $('#pop');
  if (p.dataset.kind === 'gif' && !p.classList.contains('hide')) return p.classList.add('hide');
  p.dataset.kind = 'gif'; p.classList.remove('hide');
  let t, seq = 0;
  const grid = h('div', {class:'gifs'});
  const load = guard(async q => {
    const n = ++seq, params = new URLSearchParams({per_page: 24, page: 1, customer_id: me.id, content_filter: 'high', locale: 'pt_PT', ...(q && {q})});
    const res = await fetch(`https://api.klipy.com/api/v1/${encodeURIComponent(CFG.KLIPY_KEY)}/gifs/${q ? 'search' : 'trending'}?${params}`);
    if (!res.ok) throw new Error('klipy ' + res.status);
    const json = await res.json(); if (n !== seq) return;
    grid.replaceChildren(...(json.data?.data || []).map(it => {
      const full = gifUrl(it, ['md', 'sm', 'hd']), small = gifUrl(it, ['sm', 'xs', 'md']);
      return full && h('button', {onclick: guard(async () => { if (await send('gif', null, full)) p.classList.add('hide'); })}, h('img', {src: small, alt: it.title || 'GIF', loading:'lazy'}));
    }).filter(Boolean));
  });
  const q = h('input', {placeholder:'Search KLIPY', oninput:() => { clearTimeout(t); t = setTimeout(() => load(q.value.trim()), 400); }});
  p.replaceChildren(q, grid, h('p', {class:'mut'}, 'Powered by KLIPY'));
  load('');
}

// ---------- 1.3: reações, voz, enquetes, lembretes, silêncio, pesquisa ----------
async function loadExtras(list) {
  if (!list.length) return;
  const id = cur, ids = list.map(m => m.id);
  const {data} = await sb.from('reactions').select('message_id,user_id,emoji').in('message_id', ids);
  if (cur !== id) return;
  ids.forEach(i => reacts[i] = []);
  (data || []).forEach(r => (reacts[r.message_id] ||= []).push(r));
  await loadPolls(list.filter(m => m.kind === 'poll').map(m => m.id));
  renderMsgs();
}
async function loadPolls(ids) {
  if (!ids.length) return;
  const id = cur, {data} = await sb.rpc('poll_info', {p_ids: ids});
  if (cur !== id) return;
  const stick = atBottom();
  (data || []).forEach(p => polls[p.message_id] = p);
  renderMsgs(); if (stick) toBottom();
}
const memberName = uid => conv()?.members.find(x => x.id === uid)?.display_name || 'Saiu do grupo';
function reactionChips(m) {
  const list = reacts[m.id] || [];
  if (!list.length) return null;
  const by = {};
  list.forEach(r => (by[r.emoji] ||= []).push(r.user_id));
  return h('div', {class:'chips'}, Object.entries(by).map(([e, users]) => h('button', {type:'button', class:'chip' + (users.includes(me.id) ? ' on' : ''),
    'aria-label': e + ' ' + users.map(memberName).join(', '), onclick: () => messageSheet(m)}, e, ' ', users.length)));
}
function messageSheet(m) {
  const list = reacts[m.id] || [], mine = list.find(r => r.user_id === me.id)?.emoji;
  modal('Reagir',
    h('div', {class:'reactrow'}, REACTIONS.map(e => h('button', {class: e === mine ? 'on' : '', 'aria-label':'Reagir ' + e,
      onclick: guard(async () => { dlg.close(); await rpc('react', {p_msg: m.id, p_emoji: e === mine ? null : e}); })}, e))),
    list.length ? h('h3', {}, 'Quem reagiu') : null,
    ...list.map(r => h('div', {class:'line'}, h('span', {}, r.emoji), memberName(r.user_id))),
    m.kind === 'image' || m.kind === 'gif' ? h('button', {class:'btn', onclick: guard(async () => open(m.kind === 'gif' ? m.media_url : await signedUrl(m.media_url), '_blank', 'noopener'))}, 'Abrir imagem') : null);
}

function stopAudio() { players.forEach(a => a.pause()); players.clear(); }
function voice(m) {
  const secs = Number(m.content) || 1, a = players.get(m.id);
  const playing = a && !a.paused;
  return h('span', {class:'voice'},
    ib(playing ? 'pause' : 'play', playing ? 'Pausar' : 'Ouvir nota de voz', guard(async () => {
      let p = players.get(m.id);
      if (!p) { p = new Audio(await signedUrl(m.media_url)); p.onplay = p.onpause = p.onended = () => renderMsgs(); players.set(m.id, p); }
      if (p.paused) { players.forEach(x => x !== p && x.pause()); await p.play(); } else p.pause();
    })),
    h('span', {class:'wave', 'aria-hidden':'true'}, Array.from({length:18}, (_, i) => h('i', {style:`height:${6 + ((m.id * 7 + i * 13) % 16)}px`}))),
    h('span', {class:'mut'}, `0:${String(secs).padStart(2, '0')}`));
}
async function startRec() {
  if (rec) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Este navegador não grava áudio.');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({audio:true}); } catch { return toast('Permite o acesso ao microfone.'); }
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t));
  const mr = new MediaRecorder(stream, {...(type && {mimeType:type}), audioBitsPerSecond: 32000}), chunks = [];
  const r = rec = {mr, stream, chunks, conv: cur, start: Date.now(), secs: 0, stopped: null};
  r.stopped = new Promise(res => mr.onstop = res);
  mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  const time = h('span', {class:'grow'}, 'A gravar 0:00');
  const bar = $('#recbar');
  bar.replaceChildren(ib('trash', 'Cancelar gravação', () => stopRec(true)), h('span', {class:'dot'}), time,
    ib('send', 'Enviar nota de voz', guard(sendRec), {class:'ib primary'}));
  bar.classList.remove('hide'); $('#compose').classList.add('hide'); $('#pop').classList.add('hide');
  mr.start();
  r.timer = setInterval(() => {
    r.secs = Math.min(15, Math.round((Date.now() - r.start) / 1000));
    time.textContent = `A gravar 0:${String(r.secs).padStart(2, '0')}`;
    if (Date.now() - r.start >= 15000) { finishRec(r); time.textContent = 'Pronta a enviar 0:15'; }
  }, 250);
}
function finishRec(r) {
  clearInterval(r.timer);
  if (r.mr.state !== 'inactive') { r.secs = Math.min(15, Math.max(1, Math.round((Date.now() - r.start) / 1000))); r.mr.stop(); }
  r.stream.getTracks().forEach(t => t.stop());
}
function stopRec(discard) {
  if (!rec) return;
  finishRec(rec);
  if (discard) rec = null;
  $('#recbar')?.classList.add('hide'); $('#compose')?.classList.remove('hide');
}
async function sendRec() {
  const r = rec;
  if (!r || r.sending) return;
  r.sending = true;
  try {
    finishRec(r); await r.stopped;
    const mp4 = r.mr.mimeType.includes('mp4'), blob = new Blob(r.chunks, {type: mp4 ? 'audio/mp4' : 'audio/webm'});
    if (!r.path) {
      const path = `${r.conv}/${me.id}/${crypto.randomUUID()}.${mp4 ? 'm4a' : 'webm'}`;
      const {error} = await sb.storage.from('media').upload(path, blob, {contentType: blob.type});
      if (error) throw error;
      r.path = path;
    }
    if (cur === r.conv && await send('audio', String(Math.max(1, r.secs)), r.path)) stopRec(true);
  } finally { r.sending = false; }
}
function composerMode() {
  const typed = !!$('#input')?.value.trim();
  $('#send')?.classList.toggle('hide', !typed); $('#micbtn')?.classList.toggle('hide', typed);
}
let audioCtx;
function beep() {
  try {
    audioCtx ||= new AudioContext();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = 660; g.gain.value = .04; o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + .09);
  } catch {}
}

const menuItem = (name, label, onclick) => h('button', {class:'item', onclick}, icon(name), label);
function attachMenu() {
  const c = conv();
  modal('Anexar',
    menuItem('image', 'Foto', () => { dlg.close(); $('#compose input[type=file]').click(); }),
    c.type === 'group' ? menuItem('chart', 'Enquete', pollDialog) : null,
    c.type === 'group' ? menuItem('pin', 'Lembrete', reminderDialog) : null);
}
function chatMenu() {
  const c = conv();
  modal(title(c),
    menuItem(c.muted ? 'bell' : 'bellOff', c.muted ? 'Ativar som' : 'Silenciar conversa', guard(async () => {
      await rpc('set_mute', {p_conv: c.id, p_mute: !c.muted}); c.muted = !c.muted; dlg.close(); renderList(); toast(c.muted ? 'Conversa silenciada.' : 'Som ativado.'); })),
    c.type === 'group' ? menuItem('pin', 'Lembretes', reminderDialog) : null,
    menuItem('users', c.type === 'group' ? 'Membros do grupo' : 'Opções do contacto', guard(() => c.type === 'group' ? groupInfo(c.id) : friendMenu(other(c)))));
}

function pollView(m) {
  const p = polls[m.id];
  if (!p) return m.content;
  const total = p.counts.reduce((a, b) => a + b, 0);
  const boss = conv()?.members.find(x => x.id === me.id)?.role !== 'member';
  return h('div', {class:'poll'}, h('strong', {}, m.content),
    h('div', {class:'mut'}, (p.anonymous ? 'Votos anónimos' : 'Votos identificados') + (p.closed ? ' · fechada' : '')),
    p.options.map((o, i) => h('button', {type:'button', class:'opt' + (p.mine === i ? ' on' : ''), disabled: p.closed,
      onclick: guard(() => rpc('vote_poll', {p_msg: m.id, p_option: i}))},
      h('span', {class:'fill', style:`width:${total ? p.counts[i] / total * 100 : 0}%`}),
      h('span', {class:'lbl'}, h('span', {}, o), h('span', {}, p.counts[i])),
      p.voters && p.voters.some(v => v.option === i) ? h('small', {}, p.voters.filter(v => v.option === i).map(v => memberName(v.user_id)).join(', ')) : null)),
    !p.closed && (m.sender_id === me.id || boss) ? h('button', {type:'button', class:'link', onclick: guard(async () => { if (confirm('Fechar a enquete?')) await rpc('close_poll', {p_msg: m.id}); })}, 'Fechar enquete') : null);
}
function pollDialog() {
  const q = h('input', {placeholder:'Pergunta', maxLength:200});
  const opts = [1, 2, 3, 4, 5, 6].map(n => h('input', {placeholder:`Opção ${n}${n > 2 ? ' (opcional)' : ''}`, maxLength:80, class: n > 3 ? 'hide' : ''}));
  const anon = h('input', {type:'checkbox'});
  modal('Nova enquete', h('div', {class:'form'}, q, opts,
    h('button', {type:'button', class:'link', onclick: ev => { opts.forEach(o => o.classList.remove('hide')); ev.target.remove(); }}, 'Mais opções'),
    h('label', {class:'chk'}, anon, 'Votos anónimos'),
    h('button', {class:'btn', onclick: guard(async () => {
      const id = cur, res = await rpc('create_poll', {p_conv: id, p_question: q.value, p_options: opts.map(o => o.value), p_anonymous: anon.checked});
      if (!res.ok) return toast('Calma, escreve mais devagar.');
      dlg.close(); if (cur === id) { addMessage(res.message); await loadPolls([res.message.id]); toBottom(); }
    })}, 'Criar enquete')));
}

const when = d => new Date(d).toLocaleString('pt-PT', {weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});
async function loadReminders() {
  const id = cur;
  if (!id || conv()?.type !== 'group') return;
  const {data} = await sb.from('reminders').select('*').eq('conversation_id', id).gt('due_at', new Date(Date.now() - 864e5).toISOString()).order('due_at').limit(20);
  if (cur !== id) return;
  reminders = data || [];
  const next = reminders.find(r => new Date(r.due_at) > new Date()) || reminders[0];
  $('#pins')?.replaceChildren(...(next ? [h('button', {class:'pin', onclick: reminderDialog}, icon('pin'),
    h('span', {class:'grow ell'}, next.body), h('span', {class:'mut'}, when(next.due_at)), reminders.length > 1 ? h('span', {class:'badge'}, '+' + (reminders.length - 1)) : null)] : []));
}
async function reminderDialog() {
  await loadReminders();
  const body = h('input', {placeholder:'Ex.: Teste de Matemática', maxLength:200});
  const due = h('input', {type:'datetime-local'});
  const boss = conv().members.find(x => x.id === me.id)?.role !== 'member';
  modal('Lembretes',
    ...reminders.map(r => h('div', {class:'line'}, h('div', {class:'grow'}, r.body, h('div', {class:'mut'}, when(r.due_at))),
      (r.created_by === me.id || boss) && ib('trash', 'Apagar lembrete', guard(async () => { await rpc('delete_reminder', {p_id: r.id}); await reminderDialog(); })))),
    reminders.length ? null : h('p', {class:'mut'}, 'Ainda não há lembretes.'),
    h('h3', {}, 'Novo lembrete'), h('div', {class:'form'}, body, due,
      h('button', {class:'btn', onclick: guard(async () => {
        if (!body.value.trim() || !due.value) return toast('Escreve o lembrete e escolhe a data.');
        await rpc('add_reminder', {p_conv: cur, p_body: body.value, p_due: new Date(due.value).toISOString()});
        await reminderDialog();
      })}, 'Fixar no grupo')));
}

function searchDialog() {
  const q = h('input', {type:'search', placeholder:'Texto a procurar'});
  const from = h('input', {type:'date'}), to = h('input', {type:'date'}), out = h('div');
  let timer, seq = 0;
  const run = guard(async () => {
    const n = ++seq;
    if (!q.value.trim() && !from.value && !to.value) return out.replaceChildren();
    const end = to.value ? new Date(to.value + 'T00:00') : null;
    end?.setDate(end.getDate() + 1);
    const res = await rpc('search_messages', {p_conv: cur, p_q: q.value, p_from: from.value ? new Date(from.value + 'T00:00').toISOString() : null, p_to: end ? end.toISOString() : null});
    if (n !== seq) return;
    out.replaceChildren(...res.map(m => h('button', {class:'item', onclick: guard(() => jumpTo(m.id))},
      h('div', {class:'grow'}, h('div', {class:'mut'}, memberName(m.sender_id) + ' · ' + when(m.created_at)), h('div', {class:'ell'}, preview(m))))));
    if (!res.length) out.append(h('p', {class:'mut'}, 'Sem resultados.'));
  });
  const later = () => { clearTimeout(timer); timer = setTimeout(run, 350); };
  q.oninput = from.onchange = to.onchange = later;
  modal('Pesquisar', h('div', {class:'form'}, q, h('div', {class:'dates'}, h('label', {}, 'De', from), h('label', {}, 'Até', to))), out);
}
// carrega da mensagem encontrada até à mais antiga já visível, sem deixar buracos no histórico
async function jumpTo(id) {
  dlg.close();
  const chat = cur;
  while (cur === chat && msgs.length && msgs[0].id > id) {
    const {data, error} = await sb.from('messages').select('*').eq('conversation_id', chat).lt('id', msgs[0].id).gte('id', id).order('id', {ascending:false}).limit(200);
    if (error) throw error;
    if (cur !== chat || !data.length) break;
    msgs = data.reverse().concat(msgs);
    await loadExtras(data);
  }
  if (cur !== chat) return;
  renderMsgs();
  const el = document.querySelector(`[data-mid="${id}"]`);
  el?.scrollIntoView({block:'center'}); el?.classList.add('found'); setTimeout(() => el?.classList.remove('found'), 2000);
}

// ---------- perfil, amigos, grupos ----------
function profileDialog() {
  const name = h('input', {value: me.display_name, maxLength:40});
  const save = guard(async (patch) => {
    await rpc('update_profile', patch);
    Object.assign(me, patch.p_name ? {display_name: patch.p_name} : {}, patch.p_avatar ? {avatar_url: patch.p_avatar} : {});
    $('#mybtn').replaceChildren(avatar(me.avatar_url)); toast('Guardado.'); await refresh();
  });
  const file = h('input', {type:'file', accept:'image/*', onchange: guard(async () => {
    if (!file.files[0]) return;
    const blob = await compress(file.files[0], 400, 100000), path = `${me.id}/${crypto.randomUUID()}.jpg`;
    const {error} = await sb.storage.from('avatars').upload(path, blob, {contentType:'image/jpeg'});
    if (error) throw error;
    await save({p_avatar: sb.storage.from('avatars').getPublicUrl(path).data.publicUrl});
  })});
  modal('O meu perfil', h('p', {class:'mut'}, '@' + me.username), h('div', {class:'line'}, h('div', {class:'grow'}, name), h('button', {class:'btn', onclick:() => save({p_name: name.value.trim()})}, 'Guardar')),
    h('h3', {}, 'Foto'), file, h('div', {class:'picks'}, AVATARS.map(a => h('button', {onclick:() => save({p_avatar: a})}, avatar(a)))),
    h('h3', {}, ''), h('button', {class:'ghost', onclick: logout}, 'Terminar sessão'));
}
const userLine = (u, ...actions) => h('div', {class:'line'}, avatar(u.avatar_url, 's'), h('div', {class:'grow'}, u.display_name, h('div', {class:'mut'}, '@' + u.username)), ...actions);
async function people(ids) {
  if (!ids.length) return {};
  const {data, error} = await sb.from('profiles').select('id,username,display_name,avatar_url').in('id', ids);
  if (error) throw error;
  return Object.fromEntries(data.map(p => [p.id, p]));
}
async function friendData() {
  const [f, b] = await Promise.all([sb.from('friendships').select('*'), sb.from('blocks').select('*')]);
  const rows = f.data || [], blocks = (b.data || []).map(x => x.blocked_id);
  const map = await people([...new Set([...rows.flatMap(r => [r.requester_id, r.addressee_id]), ...blocks])]);
  const peer = r => map[r.requester_id === me.id ? r.addressee_id : r.requester_id];
  return {friends: rows.filter(r => r.status === 'accepted').map(peer).filter(Boolean),
    incoming: rows.filter(r => r.status === 'pending' && r.addressee_id === me.id),
    blocked: blocks.map(id => map[id]).filter(Boolean), map};
}
async function friendsDialog() {
  const {friends, incoming, blocked, map} = await friendData();
  const results = h('div');
  let t;
  const q = h('input', {placeholder:'Procurar por username (2+ letras)', autocapitalize:'none', oninput:() => { clearTimeout(t); t = setTimeout(guard(async () => {
    const found = await rpc('search_users', {q: q.value.trim()});
    results.replaceChildren(...found.map(u => userLine(u, friends.some(f => f.id === u.id) ? h('span', {class:'mut'}, 'Amigo') :
      h('button', {class:'btn', onclick: guard(async ev => { const b = ev.currentTarget; await rpc('request_friend', {p_user: u.id}); b.textContent = 'Pedido enviado'; b.disabled = true; })}, 'Adicionar'))));
  }), 350); }});
  const answer = (r, ok) => guard(async () => { await rpc('respond_friend', {p_id: r.id, p_accept: ok}); await friendsDialog(); });
  modal('Amigos', q, results,
    incoming.length ? h('h3', {}, 'Pedidos') : null,
    ...incoming.map(r => userLine(map[r.requester_id], h('button', {class:'btn', onclick: answer(r, true)}, 'Aceitar'), h('button', {class:'ghost', onclick: answer(r, false)}, 'Recusar'))),
    h('h3', {}, 'Os teus amigos'),
    ...friends.map(u => userLine(u, h('button', {class:'btn', onclick: guard(async () => { const id = await rpc('create_direct', {p_user: u.id}); dlg.close(); await refresh(); await openChat(id); })}, 'Conversar'),
      ib('more', 'Opções', () => friendMenu(u)))),
    !friends.length ? h('p', {class:'mut'}, 'Ainda não tens amigos aqui.') : null,
    blocked.length ? h('h3', {}, 'Bloqueados') : null,
    ...blocked.map(u => userLine(u, h('button', {class:'ghost', onclick: guard(async () => { await rpc('set_block', {p_user: u.id, p_block: false}); await friendsDialog(); })}, 'Desbloquear'))));
}
function friendMenu(u) {
  if (!u) return;
  const act = (fn, args, q) => guard(async () => { if (!confirm(q)) return; await rpc(fn, args); dlg.close(); toast('Feito.'); await refresh(); });
  modal(u.display_name, userLine(u), h('div', {class:'line'},
    h('button', {class:'ghost', onclick: act('remove_friend', {p_user: u.id}, 'Remover amizade?')}, 'Remover amizade'),
    h('button', {class:'ghost', onclick: act('set_block', {p_user: u.id, p_block: true}, 'Bloquear este utilizador?')}, 'Bloquear')));
}
async function groupDialog() {
  const {friends} = await friendData();
  const name = h('input', {placeholder:'Nome do grupo', maxLength:50});
  const boxes = friends.map(u => ({u, box: h('input', {type:'checkbox'})}));
  modal('Novo grupo', name, h('h3', {}, 'Membros'),
    ...boxes.map(({u, box}) => h('label', {class:'chk line'}, box, avatar(u.avatar_url, 's'), u.display_name)),
    !friends.length ? h('p', {class:'mut'}, 'Primeiro adiciona amigos.') : null,
    h('button', {class:'btn', onclick: guard(async () => {
      if (!name.value.trim()) return toast('Dá um nome ao grupo.');
      const id = await rpc('create_group', {p_name: name.value, p_members: boxes.filter(x => x.box.checked).map(x => x.u.id)});
      dlg.close(); await refresh(); await openChat(id);
    })}, 'Criar grupo'));
}
async function groupInfo(id) {
  const c = convs.find(x => x.id === id), mine = c.members.find(m => m.id === me.id).role, boss = mine !== 'member';
  const {friends} = await friendData();
  const after = fn => guard(async () => { await fn(); await refresh(); if (cur === id) await groupInfo(id); });
  const name = h('input', {value: c.name, maxLength:50});
  modal('Grupo',
    boss && h('div', {class:'line'}, h('div', {class:'grow'}, name), h('button', {class:'btn', onclick: after(() => rpc('update_group', {p_conv: id, p_name: name.value}))}, 'Renomear')),
    boss && h('div', {class:'picks'}, AVATARS.map(a => h('button', {onclick: after(() => rpc('update_group', {p_conv: id, p_avatar: a}))}, avatar(a, 's')))),
    h('h3', {}, `Membros (${c.members.length})`),
    ...c.members.map(m => userLine(m, h('span', {class:'mut'}, m.role === 'owner' ? 'Dono' : m.role === 'admin' ? 'Admin' : ''),
      mine === 'owner' && m.id !== me.id && h('button', {class:'ghost', onclick: after(() => rpc('set_member_role', {p_conv: id, p_user: m.id, p_admin: m.role !== 'admin'}))}, m.role === 'admin' ? 'Tirar admin' : 'Tornar admin'),
      boss && m.id !== me.id && m.role !== 'owner' && !(mine === 'admin' && m.role === 'admin') && h('button', {class:'ghost', onclick: after(async () => { if (confirm('Remover ' + m.display_name + '?')) await rpc('remove_member', {p_conv: id, p_user: m.id}); })}, 'Remover'))),
    boss && h('h3', {}, 'Adicionar amigos'),
    boss && friends.filter(f => !c.members.some(m => m.id === f.id)).map(f => userLine(f, h('button', {class:'btn', onclick: after(() => rpc('add_member', {p_conv: id, p_user: f.id}))}, 'Adicionar'))),
    h('h3', {}, ''), h('button', {class:'ghost', onclick: guard(async () => { if (!confirm('Sair do grupo?')) return; await rpc('leave_group', {p_conv: id}); dlg.close(); await refresh(); })}, 'Sair do grupo'));
}

// ---------- administração ----------
async function adminDialog() {
  const d = await rpc('admin_overview');
  const list = h('div'), month = d.month || {messages:0, deliveries:0};
  const act = fn => guard(async () => { await fn(); await adminDialog(); });
  const setStatus = (u, s) => act(() => rpc('admin_set_status', {p_user: u.id, p_status: s}));
  const draw = q => list.replaceChildren(...d.users.filter(u => u.username.includes(q)).map(u => h('div', {class:'line'},
    h('div', {class:'grow'}, '@' + u.username, h('div', {class:'mut'}, `${{active:'ativo', pending:'pendente', banned:'bloqueado'}[u.status]} · ${new Date(u.created_at).toLocaleDateString('pt-PT')}`)),
    u.id !== me.id && [
      u.status === 'pending' && h('button', {class:'btn', onclick: setStatus(u, 'active')}, 'Aprovar'),
      u.status === 'banned' ? h('button', {class:'ghost', onclick: setStatus(u, 'active')}, 'Desbloquear') : h('button', {class:'ghost', onclick: setStatus(u, 'banned')}, u.status === 'pending' ? 'Recusar' : 'Bloquear'),
      h('button', {class:'ghost', title:'Redefinir palavra-passe', 'aria-label':'Redefinir palavra-passe', onclick: guard(async () => {
        const p = prompt('Nova palavra-passe para @' + u.username + ' (mín. 8):'); if (!p) return;
        await rpc('admin_reset_password', {p_user: u.id, p_password: p}); toast('Palavra-passe redefinida.'); })}, icon('key'))])));
  const approval = h('input', {type:'checkbox', checked: d.require_approval === true, onchange: act(() => rpc('admin_set_setting', {p_key:'require_approval', p_value: approval.checked}))});
  const labels = {msg_capacity:'Mensagens seguidas', msg_refill_s:'Segundos por nova mensagem', gif_capacity:'GIFs seguidos', gif_refill_s:'Segundos por novo GIF', repeat_max:'Repetições permitidas', repeat_block_s:'Segundos de bloqueio'};
  const inputs = Object.entries(labels).map(([k, t]) => ({k, t, i: h('input', {type:'number', min:1, value: d.limits[k]})}));
  modal('Administração',
    h('p', {class:'mut'}, `${d.users.length} utilizadores · ${d.conversations} conversas`),
    h('p', {class:'mut'}, `Este mês: ${month.messages} mensagens · ${month.deliveries} entregas em tempo real (limite grátis: 2 000 000)`),
    h('label', {class:'chk line'}, approval, 'Aprovar novas contas manualmente'),
    h('h3', {}, 'Utilizadores'), h('input', {placeholder:'Procurar', oninput: e => draw(e.target.value.toLowerCase())}), list,
    h('h3', {}, 'Limites anti-spam'), ...inputs.map(x => h('label', {class:'line'}, h('span', {class:'grow'}, x.t), h('div', {style:'width:80px'}, x.i))),
    h('button', {class:'btn', onclick: act(() => rpc('admin_set_setting', {p_key:'limits', p_value: Object.fromEntries(inputs.map(x => [x.k, Number(x.i.value)]))}))}, 'Guardar limites'),
    h('h3', {}, 'Mais bloqueados este mês'), ...d.blocked.map(b => h('div', {}, `@${b.username}: ${b.n}`)));
  draw('');
}

// ---------- início ----------
(function init() {
  if (!window.supabase || CFG.SUPABASE_URL.includes('O-TEU-PROJETO'))
    return root.replaceChildren(h('div', {class:'center'}, h('h1', {}, 'MK'), h('p', {}, window.supabase ? 'Falta preencher o ficheiro config.js (ver README).' : 'Não foi possível carregar a biblioteca. Verifica a ligação.')));
  const linkError = new URLSearchParams(location.hash.slice(1)).get('error_description');
  sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  sb.auth.onAuthStateChange((event) => setTimeout(() => {
    if (event === 'PASSWORD_RECOVERY') { recovering = true; newPasswordScreen(); }
    else if (event === 'INITIAL_SESSION') { if (!recovering) start().then(() => { if (linkError) toast('O link expirou. Pede um novo.'); }); }
    else if (event === 'SIGNED_IN' && !me && !recovering) start();
  }, 0));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && cur) { catchUp(); scheduleRead(); } });
})();
