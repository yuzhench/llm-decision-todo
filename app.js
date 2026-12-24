import { derive, seal, open, merge, id, b64, un64, openBytes } from './vault.js';
const $ = s => document.querySelector(s), el = (t, p = {}, ...c) => { const n = Object.assign(document.createElement(t), p); n.append(...c); return n; };
const STATUS = [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']];
let cfg, key, salt, state, saved = '', me = '', timer, busy = false, again = false, expanded = new Set();

// small per-browser store: the device key (not the password) and unsent edits, still encrypted
const db = () => new Promise((ok, no) => { const r = indexedDB.open('llmdm-todo', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const kv = async (op, k, v) => { const d = await db(); return new Promise((ok, no) => { const s = d.transaction('kv', op === 'get' ? 'readonly' : 'readwrite').objectStore('kv'), r = op === 'get' ? s.get(k) : op === 'put' ? s.put(v, k) : s.delete(k); r.onsuccess = () => { ok(r.result); d.close(); }; r.onerror = () => no(r.error); }); };

const api = () => `${cfg.api}/repos/${cfg.repo}/contents/${cfg.path}`;
const headers = t => ({ Accept: 'application/vnd.github+json', ...(t ? { Authorization: 'Bearer ' + t } : {}) });
async function fetchRemote() {
  if (cfg.repo) {
    let r = await fetch(`${api()}?ref=${cfg.branch}&t=${Date.now()}`, { headers: headers(state?.token), cache: 'no-store' });
    if (r.status === 401 && state?.token) r = await fetch(`${api()}?ref=${cfg.branch}&t=${Date.now()}`, { headers: headers(), cache: 'no-store' });
    if (r.ok) { const j = await r.json(); return { vault: JSON.parse(new TextDecoder().decode(un64(j.content.replace(/\s/g, '')))), sha: j.sha }; }
  }
  const r = await fetch(`${cfg.path}?t=${Date.now()}`, { cache: 'no-store' }); if (!r.ok) throw Error('The list could not be loaded (' + r.status + ').');
  return { vault: await r.json(), sha: null };
}
function status(text, bad) { $('#status').textContent = text; $('#bar').classList.toggle('bad', !!bad); }
const clock = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// read the shared copy, merge it with this page, and write it back if anything here is new
async function sync() {
  if (busy) { again = true; return; } busy = true; clearTimeout(timer);
  try {
    for (let i = 0; ; i++) {
      const { vault, sha } = await fetchRemote();
      if (vault.salt !== salt) { status('The password was changed. Sign out and sign in again.', true); break; }
      const remote = await open(vault, key), before = JSON.stringify(state); state = merge(remote, state);
      if (JSON.stringify(state) !== before) render();
      const now = JSON.stringify(state), changed = now !== JSON.stringify(remote);
      if (!changed) { await kv('delete', 'draft'); status('Saved ' + clock()); break; }
      await kv('put', 'draft', await seal(state, key, salt));
      if (!cfg.repo || !sha || !state.token) { status('Saved in this browser only. Sharing is not set up yet.', true); break; }
      status('Saving…');
      const r = await fetch(api(), { method: 'PUT', headers: { ...headers(state.token), 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Update to-do list', branch: cfg.branch, sha, content: b64(new TextEncoder().encode(JSON.stringify(await seal(state, key, salt)))) }) });
      if (r.ok) { if (JSON.stringify(state) === now) await kv('delete', 'draft'); else again = true; status('Saved ' + clock()); break; }
      if ((r.status === 409 || r.status === 422) && i < 6) { await new Promise(k => setTimeout(k, 300 + Math.random() * 900)); continue; }   // someone else saved first: read again and merge
      status(r.status === 401 || r.status === 403 || r.status === 404 ? 'Not shared: the GitHub token has expired or cannot write. Your changes are kept in this browser.' : 'Not shared yet (' + r.status + '). Will try again.', true); timer = setTimeout(sync, 60000); break;
    }
  } catch (e) { status('Offline. Your changes are kept in this browser.', true); timer = setTimeout(sync, 30000); }
  busy = false; if (again) { again = false; sync(); }
}
async function changed() { status('Saving…'); clearTimeout(timer); timer = setTimeout(sync, 1500); await kv('put', 'draft', await seal(state, key, salt)); }
// every sync replaces `state`, so rows look their task up by id instead of holding on to an old copy
const groups = () => state.parts.flatMap(p => p.groups), cur = i => groups().flatMap(g => g.tasks).find(t => t.id === i);
function set(i, field, value) { const task = cur(i); if (!task || task[field] === value) return; task[field] = value; task.at = { ...task.at, [field]: Date.now() }; changed(); counts(); }
const live = g => g.tasks.filter(t => !t.deleted), tally = p => { const t = p.groups.flatMap(live); return t.filter(x => x.status === 'done').length + '/' + t.length; };
function counts() { for (const p of state.parts) { const n = document.querySelector(`[data-count="${p.id}"]`); if (n) n.textContent = tally(p); for (const g of p.groups) { const m = document.querySelector(`[data-count="${g.id}"]`); if (m) m.textContent = live(g).filter(t => t.status === 'done').length + ' of ' + live(g).length + ' done'; } } }
const grow = a => { a.style.height = 'auto'; a.style.height = a.scrollHeight + 'px'; };

function taskRow(i) {
  const t = cur(i);
  const row = el('div', { className: 'task ' + t.status }), line = el('div', { className: 'line' }); row.dataset.id = t.id;
  const sel = el('select', { ariaLabel: 'Status' }, ...STATUS.map(([v, n]) => el('option', { value: v, textContent: n }))); sel.value = t.status;
  sel.onchange = () => { row.className = 'task ' + sel.value; set(i, 'status', sel.value); };
  const title = el('textarea', { className: 'title', rows: 1, value: t.title, ariaLabel: 'Task' }); title.oninput = () => grow(title); title.onchange = () => { const v = title.value.trim(); if (v) set(i, 'title', v); else title.value = cur(i).title; grow(title); };
  title.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); title.blur(); } };
  const owner = el('input', { className: 'owner', value: t.owner || '', placeholder: 'Assignee', maxLength: 40, ariaLabel: 'Assignee: who is doing this task' }); owner.onchange = () => set(i, 'owner', owner.value.trim());
  const n = (t.notes || []).length, more = el('button', { className: 'more', textContent: n ? '💬 ' + n : '⋯', title: 'Notes', ariaLabel: n ? n + ' notes' : 'Add a note' });
  more.onclick = () => { expanded.has(i) ? expanded.delete(i) : expanded.add(i); row.replaceWith(taskRow(i)); document.querySelectorAll('.title').forEach(grow); };
  line.append(sel, title, owner, more); row.append(line);
  if (expanded.has(t.id)) {
    const box = el('div', { className: 'extra' }); for (const x of t.notes || []) box.append(el('p', { className: 'note' }, el('small', { textContent: x.by + ', ' + new Date(x.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) }), x.text));
    const area = el('textarea', { placeholder: 'Write a note or paste a link', ariaLabel: 'New note' }), add = el('button', { className: 'primary', textContent: 'Add note' }), del = el('button', { className: 'del', textContent: 'Delete task' });
    add.onclick = () => { const v = area.value.trim(); if (!v) return; (cur(i).notes ||= []).push({ id: id(), by: me, at: Date.now(), text: v }); changed(); row.replaceWith(taskRow(i)); document.querySelectorAll('.title').forEach(grow); };
    del.onclick = () => { if (del.dataset.sure) { set(i, 'deleted', true); row.remove(); } else { del.dataset.sure = 1; del.textContent = 'Click again to delete'; } };
    box.append(area, el('div', { className: 'row' }, add, del)); row.append(box);
  }
  return row;
}
// encrypted files in data/: fetched as they are and opened here with the team key
async function download(f, b) {
  const t = b.textContent; b.disabled = true; b.textContent = 'Downloading…';
  try {
    const r = await fetch(f.path + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw Error(r.status);
    const url = URL.createObjectURL(new Blob([await openBytes(new Uint8Array(await r.arrayBuffer()), key)], { type: 'application/zip' }));
    el('a', { href: url, download: f.save }).click(); setTimeout(() => URL.revokeObjectURL(url), 60000); b.textContent = t;
  } catch { b.textContent = 'Download failed. Try again.'; setTimeout(() => { b.textContent = t; }, 4000); }
  b.disabled = false;
}
function render() {
  const a = document.activeElement, keep = a?.closest?.('.task')?.dataset.id, cls = a?.className, typed = a?.value, pos = a?.selectionStart;
  $('#who').textContent = 'Signed in as ' + me;
  $('#nav').replaceChildren(...state.parts.map(p => { const n = el('a', { href: '#' + p.id }, p.title); n.append(el('small', { textContent: tally(p) })); n.querySelector('small').dataset.count = p.id; return n; }));
  $('#links').replaceChildren(...(state.links || []).filter(l => /^https:\/\//.test(l.url)).map(l => el('a', { href: l.url, target: '_blank', rel: 'noopener', textContent: l.name })),
    ...(state.files || []).filter(f => /^data\/[\w.-]+$/.test(f.path)).map(f => { const b = el('button', { className: 'file', textContent: '⬇ ' + f.name, title: f.note || '' }); b.onclick = () => download(f, b); return b; }));
  $('#parts').replaceChildren(...state.parts.map(p => {
    const s = el('section', { className: 'part', id: p.id }, el('h2', {}, p.title + ' ', p.aside ? el('span', { textContent: '(' + p.aside + ')' }) : ''), el('p', { textContent: p.goal }));
    if (p.facts?.length) s.append(el('dl', { className: 'facts' }, ...p.facts.flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])));
    for (const g of p.groups) {
      const c = el('small', { textContent: live(g).filter(t => t.status === 'done').length + ' of ' + live(g).length + ' done' }); c.dataset.count = g.id; s.append(el('h3', {}, g.title, c), ...live(g).map(t => taskRow(t.id)));
      const f = el('form', { className: 'add' }), i = el('input', { placeholder: 'Add a task', maxLength: 300, ariaLabel: 'New task in ' + g.title }); f.append(i, el('button', { textContent: 'Add' }));
      f.onsubmit = e => { e.preventDefault(); const v = i.value.trim(); if (!v) return; const now = Date.now(), t = { id: id(), title: v, status: 'todo', owner: '', notes: [], order: now, at: { title: now, status: now } }; groups().find(x => x.id === g.id).tasks.push(t); f.before(taskRow(t.id)); i.value = ''; counts(); changed(); document.querySelectorAll('.title').forEach(grow); };
      s.append(f);
    }
    return s;
  }));
  document.querySelectorAll('.title').forEach(grow);
  if (keep && cls) { const n = document.querySelector(`[data-id="${CSS.escape(keep)}"]`)?.getElementsByClassName(cls)[0]; if (n) { n.value = typed; n.focus(); try { n.setSelectionRange(pos, pos); } catch { } } }
}
async function enter(k, vault) {
  key = k; salt = vault.salt; state = await open(vault, key);
  const draft = await kv('get', 'draft').catch(() => null); if (draft) { if (draft.salt === salt) state = merge(state, await open(draft, key)); else await kv('delete', 'draft'); }
  $('#login').hidden = true; $('#app').hidden = false; render(); status(''); sync();
  setInterval(() => { if (!document.hidden) sync(); }, 60000); addEventListener('focus', () => sync());
}
$('#login-form').onsubmit = async e => {
  e.preventDefault(); const b = e.submitter || $('#login-form button'); b.disabled = true; $('#login-error').textContent = '';
  try {
    const { vault } = await fetchRemote(), k = await derive($('#password').value, vault.salt);
    try { await open(vault, k); } catch { throw Error('Wrong password.'); }
    me = $('#name').value.trim(); localStorage.setItem('todo-name', me); if ($('#remember').checked) await kv('put', 'key', { key: k, salt: vault.salt }); $('#password').value = ''; await enter(k, vault);
  } catch (x) { $('#login-error').textContent = x.message; } finally { b.disabled = false; }
};
$('#lock').onclick = async () => { await kv('delete', 'key'); location.reload(); };
$('#settings').onclick = () => { $('#sync-text').textContent = !cfg.repo ? 'This copy is not connected to GitHub. Changes stay in this browser.' : state.token ? 'Sharing is on. Changes by anyone with the password are saved for everyone.' : 'Sharing is off. Add a GitHub token once to turn it on.'; $('#token').value = ''; $('#token-error').textContent = ''; $('#dialog').showModal(); };
$('#close').onclick = () => $('#dialog').close();
$('#save-token').onclick = async () => {
  const t = $('#token').value.trim(); if (!t) return; if (!cfg.repo) { $('#token-error').textContent = 'This copy is not connected to GitHub.'; return; }
  const r = await fetch(`${cfg.api}/repos/${cfg.repo}`, { headers: headers(t), cache: 'no-store' }).catch(() => null), j = r?.ok ? await r.json() : null;
  if (!j?.permissions?.push) { $('#token-error').textContent = 'This token cannot write to the repository.'; return; }
  state.token = t; state.tokenAt = Date.now(); $('#dialog').close(); changed();
};
(async () => {
  cfg = await (await fetch('config.json', { cache: 'no-store' })).json(); me = localStorage.getItem('todo-name') || ''; $('#name').value = me;
  const d = await kv('get', 'key').catch(() => null); if (!d || !me) return;
  try { const { vault } = await fetchRemote(); if (vault.salt === d.salt) await enter(d.key, vault); else await kv('delete', 'key'); } catch { }
})();
