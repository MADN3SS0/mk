'use strict';
const CFG = window.MK_CONFIG;
const root = document.getElementById('root'), dlg = document.getElementById('dlg');
const REDIRECT = location.origin + location.pathname;
const EMOJIS = '😀 😂 🤣 😊 😍 😘 😎 🤔 😅 😭 😡 😱 🥳 😴 🤯 🙄 😏 🥲 😇 🤓 👍 👎 👏 🙏 💪 🤝 👀 🔥 ✨ 🎉 ❤️ 💔 💯 ✅ ❌ ⚽ 🎮 🎵 🍕 🍔 ☕ 📚 ✏️ 🧠 💀 🤡 🐶 🐱'.split(' ');
const AVATARS = Array.from({length:12}, (_,i) => `avatars/${String(i+1).padStart(2,'0')}.svg`);

let sb, me = null, settings = {}, convs = [], cur = null, msgs = [], channel = null, started = false, recovering = false;
let loadingOld = false, noMore = false, readTimer = null, lastReadSent = {}, lastTyping = 0, typers = {};
const signed = new Map();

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
    [/not_friends/,'Só podes falar com amigos aceites.'],[/not_allowed|not_member/,'Não tens permissão para isso.']];
  return (map.find(([r]) => r.test(m)) || [0, 'Algo correu mal. Tenta outra vez.'])[1];
}
async function rpc(name, args) { const {data, error} = await sb.rpc(name, args); if (error) throw error; return data; }
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast(errText(e)); } };
function modal(title, ...body) {
  dlg.replaceChildren(h('div', {class:'line'}, h('h2', {class:'grow'}, title), h('button', {onclick:() => dlg.close(), 'aria-label':'Fechar'}, '✕')), ...body);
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
}
function onMessage(m) {
  const c = convs.find(x => x.id === m.conversation_id);
  if (!c) return refresh();
  c.last = m; c.sort = m.created_at;
  delete typers[m.sender_id];
  if (m.sender_id !== me.id && (cur !== c.id || !isVisibleAtBottom())) c.unread++;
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
const preview = m => !m ? 'Sem mensagens' : m.kind === 'gif' ? 'GIF' : m.kind === 'image' ? '📷 Foto' : m.content;

function shell() {
  root.replaceChildren(h('div', {class:'app', id:'app'},
    h('aside', {class:'side'},
      h('div', {class:'bar'}, h('button', {onclick: profileDialog, 'aria-label':'O meu perfil', id:'mybtn'}, avatar(me.avatar_url)),
        h('strong', {class:'grow'}, 'MK'),
        h('button', {onclick: guard(friendsDialog), title:'Amigos'}, '👥'),
        h('button', {onclick: guard(groupDialog), title:'Novo grupo'}, '➕'),
        me.role === 'admin' && h('button', {onclick: guard(adminDialog), title:'Administração'}, '⚙️')),
      h('nav', {class:'list', id:'list'})),
    h('main', {class:'main', id:'main'}, h('div', {class:'center mut'}, 'Escolhe uma conversa ou adiciona amigos em 👥.'))));
}
function renderList() {
  const list = $('#list'); if (!list) return;
  list.replaceChildren(...convs.map(c => h('button', {class:'item' + (c.id === cur ? ' on' : ''), onclick: guard(() => openChat(c.id))},
    avatar(picture(c)), h('div', {class:'grow'}, h('div', {class:'ell'}, title(c)), h('div', {class:'mut ell'}, preview(c.last))),
    h('div', {class:'mut'}, c.last ? hhmm(c.last.created_at) : '', c.unread ? h('div', {class:'badge'}, c.unread > 99 ? '99+' : c.unread) : null))));
  if (!convs.length) list.append(h('p', {class:'center mut'}, 'Ainda não tens conversas.'));
}
function closeChat() { cur = null; msgs = []; $('#app')?.classList.remove('open'); $('#main')?.replaceChildren(h('div', {class:'center mut'}, 'Escolhe uma conversa.')); }
async function openChat(id) {
  cur = id; msgs = []; noMore = false; typers = {};
  const box = h('div', {class:'msgs', id:'msgs', onscroll: () => { if (box.scrollTop < 60) loadOlder(); if (atBottom()) { $('#down').classList.add('hide'); scheduleRead(); } }});
  const input = h('textarea', {id:'input', rows:1, placeholder:'Mensagem', maxLength:4000, 'aria-label':'Mensagem',
    onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendText(); } },
    oninput: () => { if (input.value && Date.now() - lastTyping > 3000) { lastTyping = Date.now(); sb.rpc('send_typing', {p_conv: cur}).then(() => {}); } }});
  const file = h('input', {type:'file', accept:'image/*', class:'hide', onchange: guard(async () => { const f = file.files[0]; file.value = ''; if (f) await sendImage(f); })});
  $('#main').replaceChildren(h('div', {class:'bar', id:'head'}), box,
    h('button', {class:'down hide', id:'down', onclick: toBottom}, '⬇ Nova mensagem'),
    h('div', {class:'warn hide', id:'warn', role:'alert'}), h('div', {class:'pop hide', id:'pop'}),
    h('div', {class:'typing', id:'typing'}),
    h('div', {class:'compose'},
      h('button', {onclick: emojiPicker, 'aria-label':'Emojis'}, '😊'),
      CFG.KLIPY_KEY && h('button', {id:'gifbtn', onclick: gifPicker}, 'GIF'),
      h('button', {onclick:() => file.click(), 'aria-label':'Enviar foto'}, '📎'), file, input,
      h('button', {class:'btn', id:'send', onclick: sendText, 'aria-label':'Enviar'}, '➤')));
  $('#app').classList.add('open'); renderHead(); renderList();
  const {data, error} = await sb.from('messages').select('*').eq('conversation_id', id).order('id', {ascending:false}).limit(40);
  if (error) throw error;
  if (cur !== id) return;
  msgs = data.reverse(); noMore = data.length < 40;
  renderMsgs(); toBottom(); scheduleRead();
}
function renderHead() {
  const c = conv(), head = $('#head'); if (!c || !head) return;
  head.replaceChildren(h('button', {class:'back', onclick:() => { closeChat(); renderList(); }, 'aria-label':'Voltar'}, '←'), avatar(picture(c)),
    h('div', {class:'grow'}, h('div', {class:'ell'}, title(c)), h('div', {class:'mut ell'}, c.type === 'group' ? c.members.map(m => m.display_name).join(', ') : '@' + (other(c)?.username || ''))),
    h('button', {onclick: guard(() => c.type === 'group' ? groupInfo(c.id) : friendMenu(other(c))), 'aria-label':'Opções'}, '⋮'));
}
const atBottom = () => { const b = $('#msgs'); return !b || b.scrollHeight - b.scrollTop - b.clientHeight < 80; };
const isVisibleAtBottom = () => document.visibilityState === 'visible' && atBottom();
function toBottom() { const b = $('#msgs'); if (b) b.scrollTop = b.scrollHeight; $('#down')?.classList.add('hide'); }
function addMessage(m) {
  if (msgs.some(x => x.id === m.id)) return;
  const stick = atBottom() || m.sender_id === me.id;
  msgs.push(m); msgs.sort((a, b) => a.id - b.id);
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
    msgs = data.reverse().concat(msgs); renderMsgs(); b.scrollTop = b.scrollHeight - from;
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
  else signedUrl(m.media_url).then(u => { img.src = u; img.onclick = () => open(u, '_blank', 'noopener'); });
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
      h('div', {class:'bubble'},
        grp && first && h('div', {class:'who'}, u?.display_name || 'Saiu do grupo'),
        m.kind === 'gif' || m.kind === 'image' ? media(m) : m.content,
        h('span', {class:'meta'}, hhmm(m.created_at), mine && c.type === 'direct' &&
          h('span', {class:'tick' + (seen ? ' seen' : ''), title: seen ? 'Vista' : 'Enviada', 'aria-label': seen ? 'Vista' : 'Enviada'}, seen ? '✓✓' : '✓')))));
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
    if (await send(emoji ? 'emoji' : 'text', text, null)) { if (input.value.trim() === text) input.value = ''; }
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
  p.replaceChildren(h('div', {class:'emojis'}, EMOJIS.map(e => h('button', {onclick:() => { const i = $('#input'); i.setRangeText(e, i.selectionStart, i.selectionEnd, 'end'); i.focus(); }}, e))));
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
      h('button', {class:'ghost', onclick: () => friendMenu(u)}, '⋮'))),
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
      h('button', {class:'ghost', title:'Redefinir palavra-passe', onclick: guard(async () => {
        const p = prompt('Nova palavra-passe para @' + u.username + ' (mín. 8):'); if (!p) return;
        await rpc('admin_reset_password', {p_user: u.id, p_password: p}); toast('Palavra-passe redefinida.'); })}, '🔑')])));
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
