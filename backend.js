/* Web backend for Sprint tracker: sign-in + data in Supabase.
   It provides the same small API the page uses inside Claude (claude.use('db' | 'downloads' | 'user')). */
(() => {
  'use strict';
  const C = window.APP_CONFIG || {}, L = window.supabase, doc = document;
  const h = (t, a = {}, ...k) => {
    const e = doc.createElement(t);
    for (const [x, v] of Object.entries(a)) {
      if (x === 'class') e.className = v;
      else if (x.startsWith('on')) e.addEventListener(x.slice(2), v);
      else e.setAttribute(x, v);
    }
    e.append(...k); return e;
  };
  const st = doc.createElement('style');
  st.textContent = `claude-people,claude-comment,claude-share{display:none}
#login{position:fixed;inset:0;z-index:50;background:var(--bg);display:grid;place-items:center;padding:20px;overflow:auto}
#login .box{width:min(380px,100%);display:grid;gap:12px}
#login h1{font-size:28px;line-height:1.3;margin:0}#login p{margin:0;color:var(--mut)}
#login .b,#login .f{width:100%}#login .msg{color:var(--ink)}`;
  doc.head.append(st);
  const ui = h('div', { id: 'login' }); ui.hidden = true; doc.body.append(ui);
  const view = (...k) => { ui.replaceChildren(h('div', { class: 'box' }, ...k)); ui.hidden = false; };
  const fail = (title, msg, retry) => view(h('h1', {}, title), h('p', {}, msg), ...(retry ? [h('button', { class: 'b', type: 'button', onclick: () => location.reload() }, 'ลองใหม่')] : []));

  const err = (code, message) => Object.assign(new Error(message), { code, message });
  /* ---- downloads ---- */
  const downloads = { save: async ({ filename, data }) => {
    const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
    const a = h('a', { href: u, download: filename }); doc.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 4000); return { status: 'saved' };
  } };

  const TEST = /[?&]test(=|&|$)/.test(location.search), T = TEST ? 'docs_test' : 'docs', MERGE = TEST ? 'merge_doc_test' : 'merge_doc';
  let role = null, sb = null, readyFn; const ready = new Promise(r => { readyFn = r; });
  window.claude = { use: async n => n === 'downloads' ? downloads
    : n === 'user' ? (await ready, { can: async k => k === 'data.write' ? role !== 'viewer' : null })
    : n === 'db' ? (await ready, db) : null };

  /* ---- demo mode (?demo): no sign-in, data only in this browser, nothing sent to Supabase ---- */
  function demoMode() {
    const KEY = 'st.demo.docs'; let store = {};
    try { store = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { store = {}; }
    const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* memory only */ } };
    const subs = new Set(), notify = () => subs.forEach(f => f());
    const rowsOf = (col, filters) => Object.entries(store).filter(([k, v]) => k.startsWith(col + '/') && filters.every(([f, x]) => String(v[f]) === x))
      .map(([k, v]) => ({ id: k.slice(col.length + 1), data: v }));
    const snap = r => { const meta = { fromCache: false, hasPendingWrites: false }; const docs = r.map(x => ({ id: x.id, exists: true, data: () => x.data, metadata: meta })); return { docs, size: docs.length, empty: !docs.length, metadata: meta }; };
    const ref = path => ({ id: path.split('/')[1], path,
      async set(d) { store[path] = JSON.parse(JSON.stringify(d)); persist(); notify(); },
      async update(p) { if (!store[path]) throw err('invalid_argument', 'document does not exist'); store[path] = { ...store[path], ...JSON.parse(JSON.stringify(p)) }; persist(); notify(); },
      async delete() { delete store[path]; persist(); notify(); } });
    const q = (col, filters = [], lim = 1000) => ({
      where(f, op, v) { return q(col, [...filters, [f, String(v)]], lim); }, limit(n) { return q(col, filters, n); },
      async get() { return snap(rowsOf(col, filters).slice(0, lim)); },
      onSnapshot(next) { const f = () => next(snap(rowsOf(col, filters).slice(0, lim))); subs.add(f); setTimeout(f); return () => subs.delete(f); } });
    const ddb = { doc: ref, collection: c => Object.assign(q(c), { doc: id => ref(c + '/' + id) }) };
    window.claude = { use: async n => n === 'downloads' ? downloads : n === 'user' ? { can: async () => true } : n === 'db' ? ddb : null };
    const bar = h('div', { style: 'position:fixed;left:12px;bottom:12px;z-index:40;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:8px 12px;font-size:13px;box-shadow:0 5px 10px #0f0f0f1a,0 15px 40px #0f0f0f33;max-width:calc(100vw - 24px)' },
      'โหมดทดลอง · ข้อมูลอยู่ในเบราว์เซอร์นี้เท่านั้น ไม่บันทึกที่ Supabase ', h('a', { href: location.pathname, style: 'color:var(--ring);font-weight:600' }, 'ออก'));
    doc.body.append(bar); readyFn();
  }
  if (/[?&]demo(=|&|$)/.test(location.search)) { demoMode(); return; }

  if (!L || !C.url || !C.anonKey || /YOUR-/.test(C.url + C.anonKey)) {
    fail('ยังไม่ได้ตั้งค่า', 'ใส่ url และ anonKey ของ Supabase ในไฟล์ config.js ก่อน'); return;
  }
  sb = L.createClient(C.url, C.anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const back = location.origin + location.pathname;

  /* ---- sign-in screens ---- */
  let recovering = false;
  function loginScreen() {
    const email = h('input', { class: 'f', type: 'email', placeholder: 'อีเมลของคุณ', autocomplete: 'username', 'aria-label': 'อีเมล' });
    const pw = h('input', { class: 'f', type: 'password', placeholder: 'รหัสผ่าน', autocomplete: 'current-password', 'aria-label': 'รหัสผ่าน' });
    const note = h('p', { class: 'msg', role: 'status' });
    const go = h('button', { class: 'b p', type: 'submit' }, 'เข้าสู่ระบบ');
    const form = h('form', { style: 'display:grid;gap:12px', onsubmit: async e => {
      e.preventDefault(); const v = email.value.trim(); if (!v || !pw.value) { note.textContent = 'กรอกอีเมลและรหัสผ่าน'; return; } go.disabled = true;
      const { error } = await sb.auth.signInWithPassword({ email: v, password: pw.value });
      go.disabled = false; if (error) note.textContent = 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'; else check();
    } }, email, pw, go);
    const link = h('button', { class: 'b', type: 'button', onclick: async () => {
      const v = email.value.trim(); if (!v) { note.textContent = 'กรอกอีเมลก่อน แล้วกดปุ่มนี้'; return; } link.disabled = true;
      const { error } = await sb.auth.signInWithOtp({ email: v, options: { emailRedirectTo: back } });
      link.disabled = false; note.textContent = error ? 'ส่งลิงก์ไม่สำเร็จ: ' + error.message : 'ส่งลิงก์ไปที่ ' + v + ' แล้ว เปิดอีเมลแล้วกดลิงก์ จากนั้นกด "ตั้งรหัสผ่าน" มุมขวาบนเพื่อใช้รหัสผ่านครั้งต่อไป';
    } }, 'ครั้งแรก หรือลืมรหัสผ่าน: ส่งลิงก์ทางอีเมล');
    const names = { google: 'Google', azure: 'Microsoft' };
    const prov = (C.providers || []).map(p => h('button', { class: 'b', type: 'button',
      onclick: () => sb.auth.signInWithOAuth({ provider: p, options: { redirectTo: back } }) }, 'เข้าสู่ระบบด้วย ' + (names[p] || p)));
    view(h('h1', {}, 'Sprint tracker'), h('p', {}, 'เข้าสู่ระบบเพื่อดูงานของทีม'), ...prov, form, link, note);
  }
  function passwordScreen(first) {
    const a = h('input', { class: 'f', type: 'password', placeholder: 'รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)', autocomplete: 'new-password', 'aria-label': 'รหัสผ่านใหม่' });
    const b = h('input', { class: 'f', type: 'password', placeholder: 'ยืนยันรหัสผ่านใหม่', autocomplete: 'new-password', 'aria-label': 'ยืนยันรหัสผ่านใหม่' });
    const note = h('p', { class: 'msg', role: 'status' });
    const go = h('button', { class: 'b p', type: 'submit' }, 'บันทึกรหัสผ่าน');
    const done = () => { recovering = false; ui.hidden = true; };
    const form = h('form', { style: 'display:grid;gap:12px', onsubmit: async e => {
      e.preventDefault();
      if (a.value.length < 8) { note.textContent = 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว'; return; }
      if (a.value !== b.value) { note.textContent = 'รหัสผ่านสองช่องไม่ตรงกัน'; return; }
      go.disabled = true; const { error } = await sb.auth.updateUser({ password: a.value }); go.disabled = false;
      if (error) { note.textContent = 'บันทึกไม่สำเร็จ: ' + error.message; return; }
      note.textContent = 'บันทึกรหัสผ่านแล้ว ครั้งต่อไปเข้าสู่ระบบด้วยอีเมลและรหัสผ่านนี้ได้เลย'; setTimeout(done, 1500);
    } }, a, b, go);
    view(h('h1', {}, 'ตั้งรหัสผ่าน'), h('p', {}, 'ใช้เข้าสู่ระบบครั้งต่อไปแทนการรอลิงก์ทางอีเมล'), form,
      ...(first ? [] : [h('button', { class: 'b', type: 'button', onclick: done }, 'ยกเลิก')]), note);
  }
  function noAccess(mail) {
    view(h('h1', {}, 'ยังไม่มีสิทธิ์ใช้งาน'), h('p', {}, 'บัญชี ' + mail + ' ยังไม่อยู่ในรายชื่อทีม ขอให้ผู้ดูแลเพิ่มอีเมลนี้'),
      h('button', { class: 'b', type: 'button', onclick: () => sb.auth.signOut() }, 'ออกจากระบบ'));
  }
  function logoutButton(mail) {
    const hd = doc.querySelector('header'); if (!hd || doc.getElementById('logout')) return;
    const b = h('button', { class: 'b', id: 'logout', type: 'button', title: mail, onclick: () => sb.auth.signOut() }, 'ออกจากระบบ');
    const pwb = h('button', { class: 'b', id: 'setpw', type: 'button', onclick: () => passwordScreen(false) }, 'ตั้งรหัสผ่าน');
    hd.insertBefore(pwb, doc.getElementById('cfg')); hd.insertBefore(b, doc.getElementById('cfg'));
  }

  let checking = false;
  async function check() {
    if (TEST) {
      role = 'editor'; ui.hidden = true; readyFn();
      doc.body.append(h('div', { style: 'position:fixed;left:12px;bottom:12px;z-index:40;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:8px 12px;font-size:13px;box-shadow:0 5px 10px #0f0f0f1a,0 15px 40px #0f0f0f33;max-width:calc(100vw - 24px)' },
        'โหมดทดสอบ · ไม่ต้องล็อกอิน เก็บที่ Supabase ตารางทดสอบ ใครมีลิงก์ก็เห็นได้ ห้ามใส่งานจริง ', h('a', { href: location.pathname, style: 'color:var(--ring);font-weight:600' }, 'ออก')));
      return;
    }
    if (checking) return; checking = true;
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) { loginScreen(); return; }
      const { data, error } = await sb.rpc('my_role');
      if (error) { fail('เชื่อมต่อไม่ได้', error.message, true); return; }
      if (!data) { noAccess(session.user.email); return; }
      role = data; if (!recovering) ui.hidden = true; logoutButton(session.user.email); readyFn();
    } finally { checking = false; }
  }
  sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') { recovering = true; passwordScreen(true); } else if (ev === 'SIGNED_OUT') location.reload(); else if (ev === 'SIGNED_IN' && !role) setTimeout(check); });
  check();

  /* ---- database ---- */
    const map = e => {
    const m = String(e?.message || ''), c = String(e?.code || '');
    if (c === '42501' || /row-level security/i.test(m)) return err('invalid_argument', m);
    if (/PGRST30[1-3]|JWT/i.test(c + m)) { sb.auth.signOut(); return err('revoked', m); }
    return err('unavailable', m);
  };
  const subs = new Set();
  async function rows(col, filters, lim) {
    let q = sb.from(T).select('id,data').eq('col', col);
    for (const [f, v] of filters) q = q.eq('data->>' + f, v);
    const { data, error } = await q.limit(lim); if (error) throw map(error); return data;
  }
  const snap = r => { const meta = { fromCache: false, hasPendingWrites: false }; const docs = r.map(x => ({ id: x.id, exists: true, data: () => x.data, metadata: meta })); return { docs, size: docs.length, empty: !docs.length, metadata: meta }; };
  const docRef = path => {
    const [c, id, ...rest] = path.split('/');
    if (!c || !id || rest.length) throw new TypeError('bad path ' + path);
    return {
      id, path,
      async set(data) { const { error } = await sb.from(T).upsert({ col: c, id, data, updated_at: new Date().toISOString() }, { onConflict: 'col,id' }); if (error) throw map(error); },
      async update(patch) { const { data, error } = await sb.rpc(MERGE, { p_col: c, p_id: id, p_patch: patch }); if (error) throw map(error); if (data === false) throw err('invalid_argument', 'document does not exist'); },
      async delete() { const { error } = await sb.from(T).delete().eq('col', c).eq('id', id); if (error) throw map(error); },
    };
  };
  const query = (col, filters = [], lim = 1000) => ({
    where(f, op, v) { if (op !== '==') throw new TypeError('only == is supported'); return query(col, [...filters, [f, v]], lim); },
    limit(n) { return query(col, filters, n); },
    async get() { return snap(await rows(col, filters, lim)); },
    onSnapshot(next, error) {
      let alive = true, busy = false, again = false, last = null, timer = 0;
      const sub = { col, run() { clearTimeout(timer); timer = setTimeout(go, 120); } };
      async function go() {
        if (!alive) return; if (busy) { again = true; return; } busy = true;
        try {
          const r = await rows(col, filters, lim), j = JSON.stringify(r);
          if (alive && j !== last) { last = j; next(snap(r)); }
        } catch (e) {
          if (alive && e.code === 'revoked') { error?.(e); }
          else if (alive && last === null) setTimeout(() => alive && go(), 5000);
        } finally { busy = false; if (again) { again = false; go(); } }
      }
      subs.add(sub); go();
      return () => { alive = false; clearTimeout(timer); subs.delete(sub); };
    },
  });
  const db = { doc: docRef, collection: c => Object.assign(query(c), { doc: id => docRef(c + '/' + id) }) };

  /* live updates, with a slow poll as a safety net */
  try {
    sb.channel('docs-changes').on('postgres_changes', { event: '*', schema: 'public', table: T }, p => {
      const c = p.new?.col || p.old?.col; subs.forEach(s => { if (!c || s.col === c) s.run(); });
    }).subscribe();
  } catch { /* polling still works */ }
  setInterval(() => { if (!doc.hidden) subs.forEach(s => s.run()); }, 30000);
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) subs.forEach(s => s.run()); });
})();
