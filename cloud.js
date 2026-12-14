'use strict';
/* Synchronizacja ze Supabase: anonimowe konto + wspólny dom z kodem zaproszenia.
   Model: lokalny stan (state z app.js) jest źródłem prawdy dla UI. Po każdej zmianie
   wysyłamy różnicę względem ostatniego znanego stanu chmury (snapshot), potem pobieramy
   stan zdalny. Zmiany zdalne dochodzą przez Realtime, które tylko wyzwala ponowną synchronizację. */
const Cloud = (() => {
  const CFG = window.PO_ROWNO_CONFIG || {};
  const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';
  const META_KEY = Spaces.key('po-rowno-cloud-v1');
  const SNAP_KEY = Spaces.key('po-rowno-snap-v1');
  const LOG_DAYS = 14;   // tyle dni historii trzymamy (starsze kasuje się automatycznie)
  const configured = Boolean(CFG.url && CFG.anonKey);

  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  let wiped = false;   // po usunięciu konta nic już nie zapisujemy na telefonie (synchronizacja w tle nie może odtworzyć danych)
  const write = (k, v) => { if (wiped) return; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* brak miejsca */ } };

  let meta = read(META_KEY, {});            // { householdId, code }
  let snapshot = read(SNAP_KEY, null);      // { members:{id:json}, tasks:{...}, log:{...} }
  let sb = null, channel = null, channel2 = null, timer = null, accessChecked = false;
  let queue = Promise.resolve();

  /* Mapowanie obiektów aplikacji <-> wiersze bazy. */
  const COLS = {
    members: {
      toRow: (o, h, i) => ({ id: o.id, household_id: h, name: o.name, color: o.color, role: o.role || 'parent', simple: Boolean(o.simple), pos: i }),
      fromRow: (r) => ({ id: r.id, name: r.name, color: r.color, role: r.role || 'parent', simple: Boolean(r.simple) }),
    },
    tasks: {
      toRow: (o, h, i) => ({
        id: o.id, household_id: h, title: o.title, weight: o.weight, recurrence: o.repeat,
        task_time: o.time || null, days: o.days && o.days.length ? o.days : null, due_date: o.date || null,
        skip_dates: o.skips && o.skips.length ? o.skips : null,
        status: o.status === 'pending' ? 'pending' : 'active', proposed_by: o.proposedBy || null,
        transfer_of: o.transferOf || null, transfer_day: o.transferDay || null,
        med_id: o.medId || null, end_date: o.endDate || null, created_by: o.createdBy || null,
        assignee: o.assignee || null, pos: i,
        // zadanie na zmianę: kolejka osób (w pętli), tryb 'week' albo 'each' i dzień startu; osobę na dziś wpisuje serwer
        rotation: o.rotation && o.rotation.length > 1 ? o.rotation : null,
        rotate_every: o.rotation && o.rotation.length > 1 ? (o.rotEvery === 'each' ? 'each' : 'week') : null,
        rotate_from: o.rotation && o.rotation.length > 1 ? (o.rotFrom || null) : null,
      }),
      fromRow: (r) => ({
        id: r.id, title: r.title, weight: r.weight, repeat: r.recurrence,
        time: r.task_time || '', days: r.days || [], date: r.due_date || '', assignee: r.assignee || null,
        skips: r.skip_dates || [],
        status: r.status === 'pending' ? 'pending' : 'active', proposedBy: r.proposed_by || '',
        transferOf: r.transfer_of || '', transferDay: r.transfer_day || '',
        medId: r.med_id || '', endDate: r.end_date || '', createdBy: r.created_by || '',
        rotation: r.rotation || [], rotEvery: r.rotate_every === 'each' ? 'each' : 'week', rotFrom: r.rotate_from || '',
        created: r.created_at ? Date.parse(r.created_at) : 0,   // do oznaczania zaległości w planie
      }),
    },
    log: {
      toRow: (o, h) => ({ id: o.id, household_id: h, task_id: o.taskId, title: o.title, member_id: o.memberId, ts: o.ts, points: o.points }),
      fromRow: (r) => ({ id: r.id, taskId: r.task_id, title: r.title, memberId: r.member_id, ts: Number(r.ts), points: r.points }),
    },
    // leki (tylko w domu opieki); zapas zmniejsza baza przy odhaczeniu, więc przyjeżdża też w fromRow
    meds: {
      toRow: (o, h, i) => ({
        id: o.id, household_id: h, name: o.name, dose: o.dose || null, note: o.note || null,
        stock: o.stock == null || o.stock === '' ? null : Number(o.stock),
        per_dose: o.perDose == null ? 1 : Number(o.perDose), low_days: o.lowDays == null ? 5 : Number(o.lowDays), pos: i,
      }),
      fromRow: (r) => ({
        id: r.id, name: r.name, dose: r.dose || '', note: r.note || '',
        stock: r.stock == null ? null : Number(r.stock),
        perDose: r.per_dose == null ? 1 : Number(r.per_dose), lowDays: r.low_days == null ? 5 : Number(r.low_days),
      }),
    },
    // plan lekcji dziecka (id = id dziecka); tabela opcjonalna: bez niej reszta aplikacji działa jak dotąd
    school: {
      table: 'school_plans', optional: true,
      toRow: (o, h) => ({ id: o.id, household_id: h, days: o.days || [], travel: o.travel == null ? 20 : o.travel, free: o.free || [], extra: o.extra || [] }),
      fromRow: (r) => ({
        id: r.id,
        days: (r.days || []).map((d) => ({ on: Boolean(d.on), start: d.start || '', end: d.end || '' })),
        travel: r.travel == null ? 20 : r.travel,
        free: (r.free || []).map((f) => ({ from: f.from || '', to: f.to || '' })),
        // zajęcia dodatkowe: [{id, name, days:[pon=0..nd=6], start, end}]
        extra: (r.extra || []).map((a) => ({ id: a.id || '', name: a.name || '', days: (a.days || []).map(Number), start: a.start || '', end: a.end || '' })),
      }),
    },
    // wspólne listy (np. zakupy); tabele opcjonalne: bez nich reszta aplikacji działa jak dotąd. Lista musi być przed pozycjami (klucz obcy).
    lists: {
      table: 'lists', optional: true,
      // people: pusta = lista dla wszystkich; inaczej tylko dla autora i wskazanych domowników (baza ukrywa ją przed resztą)
      toRow: (o, h, i) => ({ id: o.id, household_id: h, name: o.name, created_by: o.by || null, members: o.people && o.people.length ? o.people : null, pos: i }),
      fromRow: (r) => ({ id: r.id, name: r.name, by: r.created_by || '', people: r.members || [] }),
    },
    listItems: {
      table: 'list_items', optional: true,
      toRow: (o, h, i) => ({
        id: o.id, household_id: h, list_id: o.listId, text: o.text, qty: o.qty || null,
        done: Boolean(o.done), done_by: o.doneBy || null, added_by: o.by || null, pos: o.pos == null ? i : o.pos,   // kolejność na liście (przesuwanie palcem)
      }),
      fromRow: (r) => ({ id: r.id, listId: r.list_id, text: r.text, qty: r.qty || '', done: Boolean(r.done), doneBy: r.done_by || '', by: r.added_by || '', pos: r.pos == null ? 0 : r.pos }),
    },
    // notatki (jedno pole tekstowe, np. wspólne hasła); tabela opcjonalna. people: pusta = dla wszystkich, inaczej tylko autor i wskazani (baza ukrywa przed resztą)
    notes: {
      table: 'notes', optional: true,
      toRow: (o, h, i) => ({ id: o.id, household_id: h, title: o.title, body: o.body || '', created_by: o.by || null, members: o.people && o.people.length ? o.people : null, updated_by: o.editBy || null, ...(o.at ? { updated_at: new Date(o.at).toISOString() } : {}), pos: i }),
      fromRow: (r) => ({ id: r.id, title: r.title, body: r.body || '', by: r.created_by || '', people: r.members || [], editBy: r.updated_by || '', at: r.updated_at ? Date.parse(r.updated_at) : 0 }),
    },
  };
  const emptyState = () => ({ members: [], tasks: [], log: [], school: [], meds: [], lists: [], listItems: [], notes: [] });
  const canon = (c, o) => JSON.stringify(c.fromRow(c.toRow(o, '', 0)));
  const down = new Set();   // opcjonalne tabele, których jeszcze nie ma w bazie (plany lekcji, listy)
  const missingTable = (e, table) => Boolean(e) && (e.message || '').includes(table) && /(schema cache|does not exist|relation|Could not find)/i.test(e.message || '');
  function snapOf(st) {
    const s = {};
    for (const [n, c] of Object.entries(COLS)) { s[n] = {}; for (const o of (st[n] || [])) s[n][o.id] = canon(c, o); }
    return s;
  }
  const snapStr = (s) => JSON.stringify(Object.keys(COLS).map((n) => Object.keys(s[n]).sort().map((id) => [id, s[n][id]])));

  const api = {
    configured,
    status: meta.householdId ? 'syncing' : 'off',
    lastError: '',
    onUpdate() {},
    get connected() { return Boolean(meta.householdId); },
    get wiped() { return wiped; },
    get householdId() { return meta.householdId || ''; },
    get role() { return meta.role || 'parent'; },
    get me() { return meta.memberId || ''; },
    get code() { return meta.code || ''; },              // kod dla rodziców
    get childCode() { return meta.childCode || ''; },    // kod dla dzieci
    get kind() { return meta.kind || Spaces.kind; },     // 'family' albo 'care'
  };
  const isCareHome = () => api.kind === 'care';
  function setStatus(s) {
    if (api.status === s) return;
    api.status = s;
    api.onUpdate(true);
  }

  /* ---------- klient ---------- */
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('sdk: nie udało się pobrać biblioteki'));
      document.head.append(s);
    });
  }
  async function ensureClient() {
    if (sb) return sb;
    if (!configured) throw new Error(T('Synchronizacja nie jest skonfigurowana'));
    if (!window.supabase) await loadScript(SDK);
    const client = window.supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
    const { data } = await client.auth.getSession();
    if (!data.session) {
      const { error } = await client.auth.signInAnonymously();
      if (error) throw error;
    }
    sb = client;
    return sb;
  }
  async function checkAccess() {
    if (accessChecked) return;
    const { data, error } = await sb.from('household_users').select('role, member_id').eq('household_id', meta.householdId);
    if (error) throw error;
    if (!data.length) throw new Error('no-access');
    meta.role = data[0].role;
    meta.memberId = data[0].member_id || '';
    if (!meta.kind) {
      const k = await sb.rpc('household_kind', { hid: meta.householdId });
      meta.kind = !k.error && k.data === 'care' ? 'care' : 'family';
    }
    if (meta.role === 'parent') {   // kody mogły zostać zmienione na innym telefonie rodzica, więc pobieramy je przy każdym uruchomieniu
      const r = await sb.rpc('household_codes', { hid: meta.householdId });
      if (!r.error && r.data) { meta.code = r.data.code; meta.childCode = r.data.child_code; }
    }
    write(META_KEY, meta);
    accessChecked = true;
  }

  /* ---------- wysyłanie i pobieranie ---------- */
  async function push() {
    const hid = meta.householdId;
    let rejected = 0;   // ile lokalnych zmian baza odrzuciła na stałe (ich cel zniknął albo przestał być widoczny)
    for (const [name, c] of Object.entries(COLS)) {
      const isChild = api.role === 'child';
      const table = c.table || name;
      if (isChild && name === 'members') continue;   // dziecko nie zmienia domowników
      if (c.optional && down.has(table)) continue;   // tabeli jeszcze nie ma w bazie
      if (name === 'school' && (!isChild || isCareHome())) continue;   // plan lekcji wysyła tylko dziecko (rodzic ma wgląd)
      if ((name === 'lists' || name === 'listItems') && isCareHome()) continue;   // listy tylko w domu rodzinnym
      if (name === 'notes' && isCareHome()) continue;   // notatki tylko w domu rodzinnym
      if (name === 'meds' && isChild) continue;   // leki zmienia tylko rodzic/opiekun
      const snap = snapshot[name] || {};
      const all = new Map((state[name] || []).map((o, i) => [o.id, { o, i }]));
      // dziecko wysyła tylko własne propozycje zadań (czekające na potwierdzenie) oraz własne odhaczenia
      // własne propozycje oraz własne zadania dla siebie (działają jak przypomnienia, bez potwierdzenia)
      const ownPending = (o) => Boolean(api.me) && o.proposedBy === api.me && (o.status === 'pending' || o.assignee === api.me);
      const snapObj = (id) => { try { return JSON.parse(snap[id]); } catch (e) { return null; } };
      const forMe = (p) => p && p.status === 'pending' && p.assignee && p.assignee === api.me;   // zadanie czekające na moje potwierdzenie
      let cur = all;
      let accepts = [];
      if (isChild && name === 'school') cur = new Map([...all].filter(([id]) => id === api.me));   // tylko własny plan
      // dziecko wysyła tylko to, co samo utworzyło: cudzych list i wpisów historii baza nie pozwala mu zmieniać (ponowne wysłanie takiego wiersza zawiesza całą synchronizację)
      if (isChild && name === 'log') cur = new Map([...all].filter(([, v]) => v.o.memberId === api.me));
      if (isChild && name === 'lists') cur = new Map([...all].filter(([, v]) => v.o.by === api.me));
      if (isChild && name === 'tasks') {
        cur = new Map([...all].filter(([, v]) => ownPending(v.o)));
        // potwierdzone przeze mnie zadania skierowane do mnie (wysyłamy tylko zmianę statusu)
        accepts = [...all].filter(([id, v]) => v.o.assignee === api.me && v.o.status === 'active' && forMe(snapObj(id))).map(([id]) => id);
      }
      const up = [];
      for (const [id, { o, i }] of cur) if (snap[id] !== canon(c, o)) up.push(c.toRow(o, hid, i));
      let del = Object.keys(snap).filter((id) => !all.has(id));
      if (name === 'school') del = [];   // plany lekcji nie są usuwane przez synchronizację
      if (isChild && name === 'tasks') {
        // wolno usuwać tylko własne propozycje i odrzucone zadania skierowane do mnie (po stanie z ostatniej synchronizacji)
        del = del.filter((id) => {
          const p = snapObj(id);
          if (!p) return false;
          const selfTask = p.assignee === api.me && p.proposedBy === api.me;
          return selfTask || (p.status === 'pending' && (p.proposedBy === api.me || p.assignee === api.me));
        });
      }
      if (name === 'notes' && up.length) {
        // notatka znana z ostatniej synchronizacji: wysyłamy tylko zmianę istniejącego wiersza, więc edycja po usunięciu notatki przez kogoś innego jej nie wskrzesza
        // (nowe notatki idą zwykłym zapisem poniżej; zmiana wiersza, którego już nie widać, nic nie zmienia, a po pobraniu zostaje stan z bazy)
        for (const r of up.filter((x) => snap[x.id])) {
          const { id: rid, ...rest } = r;
          const { error } = await sb.from(table).update(rest).eq('id', rid);
          if (error) throw error;
        }
        for (let k = up.length - 1; k >= 0; k--) if (snap[up[k].id]) up.splice(k, 1);
      }
      if (up.length) {
        // wpisy historii nigdy się nie zmieniają: ponowne wysłanie tego samego wpisu (np. po zerwanym połączeniu) ma być pominięte, a nie traktowane jako zmiana (dziecko nie ma prawa zmieniać wierszy historii)
        const upOpts = name === 'log' ? { onConflict: 'id', ignoreDuplicates: true } : undefined;
        let { error } = await sb.from(table).upsert(up, upOpts);
        // baza bez nowych kolumn (jeszcze nie zaktualizowana): zapisz bez nich zamiast psuć synchronizację
        // usuwamy po jednej brakującej kolumnie (z komunikatu błędu), żeby reszta nowych pól nadal się zapisywała
        const optional = ['skip_dates', 'proposed_by', 'status', 'transfer_of', 'transfer_day', 'med_id', 'end_date', 'created_by', 'simple'];   // celowo bez 'members': brak tej kolumny ujawniłby prywatną listę, więc lepiej pokazać błąd
        for (let n = 0; n < optional.length && error && /column/i.test(error.message || ''); n++) {
          const col = optional.find((k) => (error.message || '').includes(k) && up.some((r) => k in r));
          if (!col) break;
          up.forEach((r) => { delete r[col]; });
          ({ error } = await sb.from(table).upsert(up, upOpts));
        }
        if (error && c.optional && missingTable(error, table)) { down.add(table); continue; }   // brak tabeli w bazie (jeszcze bez poprawki SQL)
        // zmiana dotyczy czegoś, co w międzyczasie zniknęło albo przestało być widoczne (lista usunięta przez rodzica, notatka ukryta, propozycja już rozpatrzona):
        // baza odrzuca taki wiersz na stałe (42501 brak uprawnień, 23503 brak listy), więc zamiast blokować całą synchronizację na zawsze odrzucamy tylko te wiersze;
        // po pobraniu zostaje stan z bazy
        const gone = (e) => Boolean(e) && (e.code === '42501' || e.code === '23503');
        if (error && gone(error) && (name === 'lists' || name === 'listItems' || name === 'notes' || (isChild && name === 'tasks'))) {
          const bad = [];
          for (const row of up) {
            const r = await sb.from(table).upsert(row, upOpts);
            if (r.error) { if (gone(r.error)) bad.push(row.id); else throw r.error; }
          }
          if (bad.length) {
            state[name] = (state[name] || []).filter((o) => !bad.includes(o.id));
            if (name === 'lists') state.listItems = (state.listItems || []).filter((o) => !bad.includes(o.listId));
            for (const id of bad) cur.delete(id);
            rejected += bad.length;
            saveLocal();
          }
          error = null;
        }
        if (error) throw error;
      }
      for (const id of accepts) {
        const { error } = await sb.from('tasks').update({ status: 'active' }).eq('id', id);
        if (error) throw error;
      }
      if (del.length) { const { error } = await sb.from(table).delete().in('id', del); if (error) throw error; }
      const next = (isChild && name === 'tasks') ? { ...snap } : {};
      for (const id of del) delete next[id];
      for (const [id, { o }] of cur) next[id] = canon(c, o);
      for (const id of accepts) next[id] = canon(c, all.get(id).o);
      snapshot[name] = next;
    }
    write(SNAP_KEY, snapshot);
    return rejected;
  }
  async function pull() {
    const hid = meta.householdId;
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const since = d0.getTime() - LOG_DAYS * 864e5;
    const [m, t, l] = await Promise.all([
      sb.from('members').select('*').eq('household_id', hid).order('pos').order('id'),
      sb.from('tasks').select('*').eq('household_id', hid).order('pos').order('id'),
      sb.from('log').select('*').eq('household_id', hid).gte('ts', since).order('ts', { ascending: false }).limit(2000),
    ]);
    for (const r of [m, t, l]) if (r.error) throw r.error;
    // plany lekcji: gdy tabeli jeszcze nie ma, zachowaj plany lokalne i nie przerywaj synchronizacji
    let school = (state.school || []).slice();
    if (!isCareHome()) {
      const sc = await sb.from('school_plans').select('*').eq('household_id', hid);
      if (sc.error) { if (missingTable(sc.error, 'school_plans')) down.add('school_plans'); else throw sc.error; }
      else school = sc.data.map(COLS.school.fromRow);
    }
    // listy: gdy tabel jeszcze nie ma, zachowaj lokalne i nie przerywaj synchronizacji
    let lists = (state.lists || []).slice(), listItems = (state.listItems || []).slice();
    if (!isCareHome()) {
      const [la, li] = await Promise.all([
        sb.from('lists').select('*').eq('household_id', hid).order('pos').order('id'),
        sb.from('list_items').select('*').eq('household_id', hid).order('pos').order('id'),
      ]);
      const le = la.error || li.error;
      if (le) {
        if (missingTable(le, 'lists') || missingTable(le, 'list_items')) { down.add('lists'); down.add('list_items'); } else throw le;
      } else { lists = la.data.map(COLS.lists.fromRow); listItems = li.data.map(COLS.listItems.fromRow); }
    }
    // notatki: gdy tabeli jeszcze nie ma, zachowaj lokalne i nie przerywaj synchronizacji
    let notes = (state.notes || []).slice();
    if (!isCareHome()) {
      const nt = await sb.from('notes').select('*').eq('household_id', hid).order('pos').order('id');
      if (nt.error) { if (missingTable(nt.error, 'notes')) down.add('notes'); else throw nt.error; }
      else notes = nt.data.map(COLS.notes.fromRow);
    }
    const md = await sb.from('meds').select('*').eq('household_id', hid).order('pos').order('id');
    if (md.error) throw md.error;
    const meds = md.data.map(COLS.meds.fromRow);
    return {
      members: m.data.map(COLS.members.fromRow),
      tasks: t.data.map(COLS.tasks.fromRow),
      log: l.data.map(COLS.log.fromRow).sort((a, b) => a.ts - b.ts),
      school,
      meds,
      lists,
      listItems,
      notes,
    };
  }

  async function doSync() {
    if (wiped || !meta.householdId) return;
    setStatus(navigator.onLine ? 'syncing' : 'offline');
    down.clear();   // sprawdź ponownie, czy opcjonalne tabele (plany lekcji, listy) już istnieją
    try {
      await ensureClient();
      await checkAccess();
      if (!channel) subscribe();
      if (!snapshot) snapshot = snapOf(emptyState());
      for (const n of Object.keys(COLS)) snapshot[n] = snapshot[n] || {};   // starsze zapisane migawki bez planów lekcji
      const rejectedRows = await push();
      const before = snapStr(snapOf(state));
      const remote = await pull();
      // pusty dom z bazy przy niepustym stanie lokalnym: sprawdź, czy rodzic nie odebrał temu urządzeniu dostępu (wtedy zostawiamy dane lokalne i pokazujemy komunikat)
      if (!remote.members.length && state.members.length) { accessChecked = false; await checkAccess(); }
      if (snapStr(snapOf(state)) !== before) { scheduleSync(50); return; }   // użytkownik coś zmienił w trakcie
      const rs = snapOf(remote);
      const changed = snapStr(rs) !== before;
      if (changed) { state = remote; saveLocal(); }
      snapshot = rs;
      write(SNAP_KEY, snapshot);   // migawka zapisana zaraz po stanie, przed odświeżeniem ekranu: błąd rysowania nie może zostawić migawki w tyle (to powodowało ponowne wysyłanie cudzych wierszy)
      if (changed || rejectedRows) api.onUpdate(false);
      api.lastError = '';
      setStatus('online');
    } catch (e) {
      let msg = (e && e.message) || String(e);
      if (/row-level security/i.test(msg)) {   // odmowa bazy: może to utrata dostępu do domu
        accessChecked = false;
        try { await checkAccess(); } catch (e2) { if (e2 && e2.message === 'no-access') msg = 'no-access'; }
      }
      if (msg === 'no-access') { api.lastError = T('Utracono dostęp do domu. Dołącz ponownie kodem.'); setStatus('noaccess'); }
      else if (!navigator.onLine || /fetch|network|sdk/i.test(msg)) setStatus('offline');
      else { api.lastError = msg; setStatus('error'); }
    }
  }
  const runSync = () => (queue = queue.then(doSync).catch(() => {}));
  function scheduleSync(ms = 400) {
    if (!meta.householdId) return;
    clearTimeout(timer);
    timer = setTimeout(runSync, ms);
  }

  function subscribe() {
    unsubscribe();
    const ch = sb.channel('po-rowno');
    for (const [key, c] of Object.entries(COLS)) {
      if (c.optional) continue;   // opcjonalne tabele w osobnym kanale: ich brak nie psuje reszty
      ch.on('postgres_changes', { event: '*', schema: 'public', table: c.table || key }, () => scheduleSync(250));
    }
    ch.subscribe();
    channel = ch;
    try {
      const sch = sb.channel('po-rowno-optional');
      for (const c of Object.values(COLS)) {
        if (c.optional) sch.on('postgres_changes', { event: '*', schema: 'public', table: c.table }, () => scheduleSync(250));
      }
      sch.subscribe();
      channel2 = sch;
    } catch (e) { channel2 = null; }
  }
  function unsubscribe() {
    if (channel && sb) sb.removeChannel(channel);
    if (channel2 && sb) sb.removeChannel(channel2);
    channel = null; channel2 = null;
  }

  /* ---------- API dla UI ---------- */
  api.changed = () => scheduleSync(400);

  api.create = async () => {
    await ensureClient();
    const kind = Spaces.kind;
    const { data, error } = await sb.rpc('create_household', { p_kind: kind });
    if (error) throw error;
    meta = { householdId: data.id, role: 'parent', code: data.code, childCode: data.child_code, memberId: '', kind: data.kind || kind }; write(META_KEY, meta);
    snapshot = snapOf(emptyState());                 // cały lokalny stan trafi do chmury
    accessChecked = false;
    await runSync();
  };

  api.join = async (rawCode) => {
    await ensureClient();
    const code = String(rawCode).trim().toUpperCase();
    const { data, error } = await sb.rpc('join_household', { p_code: code });
    if (error) throw error;
    state = emptyState(); saveLocal();               // dane domu zastąpią lokalne
    meta = { householdId: data.id, role: data.role, code: data.role === 'parent' ? code : '', childCode: '', memberId: '', kind: data.kind || 'family' };
    write(META_KEY, meta);
    snapshot = snapOf(emptyState());
    accessChecked = false;
    unsubscribe();
    await runSync();
    api.onUpdate(false);
  };

  /* Wywołanie funkcji bazy (np. zapis subskrypcji push). */
  api.rpc = async (fn, args) => {
    await ensureClient();
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw error;
    return data;
  };

  /* Przypisuje to urządzenie do profilu domownika (kim jestem). */
  api.claim = async (memberId) => {
    await ensureClient();
    const { error } = await sb.rpc('claim_member', { p_member_id: memberId });
    if (error) throw error;
    meta.memberId = memberId; write(META_KEY, meta);
    api.onUpdate(false);
  };

  api.leave = async () => {
    unsubscribe();
    try {
      if (sb) {
        const { data } = await sb.auth.getSession();
        if (data.session) await sb.from('household_users').delete().eq('household_id', meta.householdId).eq('user_id', data.session.user.id);
      }
    } catch (e) { /* offline: i tak odłączamy lokalnie */ }
    meta = {}; snapshot = null; accessChecked = false;
    try { localStorage.removeItem(META_KEY); localStorage.removeItem(SNAP_KEY); } catch (e) { /* nic */ }
    api.lastError = '';
    setStatus('off');
    api.onUpdate(false);
  };

  /* ---------- konto z e-mailem: logowanie kodem z wiadomości ---------- */
  /* Konto anonimowe zamienia się w stałe z tym samym user_id, więc dom, zadania i historia zostają na miejscu. */
  api.account = async () => {
    try {
      await ensureClient();
      const { data } = await sb.auth.getSession();
      const u = data && data.session && data.session.user;
      return u ? { email: u.email || '', anonymous: Boolean(u.is_anonymous) || !u.email } : null;
    } catch (e) { return null; }
  };
  /* mode 'link' = zabezpiecz to konto adresem e-mail; 'login' = zaloguj się na istniejące konto (np. na nowym telefonie) */
  api.emailStart = async (email, mode) => {
    await ensureClient();
    const addr = String(email || '').trim().toLowerCase();
    const r = mode === 'login'
      ? await sb.auth.signInWithOtp({ email: addr, options: { shouldCreateUser: false } })
      : await sb.auth.updateUser({ email: addr });
    if (r.error) throw r.error;
  };
  api.emailVerify = async (email, token, mode) => {
    await ensureClient();
    const { error } = await sb.auth.verifyOtp({ email: String(email || '').trim().toLowerCase(), token: String(token || '').replace(/\s+/g, ''), type: mode === 'login' ? 'email' : 'email_change' });
    if (error) throw error;
    accessChecked = false;
  };
  /* Domy przypisane do zalogowanego konta (z tego, co baza pozwala odczytać): [{householdId, role, memberId, kind, code, childCode}] */
  api.restoreHomes = async () => {
    await ensureClient();
    const { data: rows, error } = await sb.from('household_users').select('household_id, role, member_id');
    if (error) throw error;
    const out = [];
    for (const r of rows || []) {
      const k = await sb.rpc('household_kind', { hid: r.household_id });
      let codes = {};
      if (r.role === 'parent') { const c = await sb.rpc('household_codes', { hid: r.household_id }); if (!c.error && c.data) codes = c.data; }
      out.push({ householdId: r.household_id, role: r.role, memberId: r.member_id || '', kind: !k.error && k.data === 'care' ? 'care' : 'family', code: codes.code || '', childCode: codes.child_code || '' });
    }
    return out;
  };
  /* Przypisuje odzyskane domy do przestrzeni tego telefonu (pusta przestrzeń tego samego rodzaju albo nowa); zwraca, ile domów dodano. Strona musi zostać potem przeładowana. */
  api.attachHomes = (homes) => {
    let added = 0, firstId = '';
    const attached = new Set(Spaces.list.map((s) => (metaOf(s.id) || {}).householdId).filter(Boolean));
    for (const h of homes) {
      if (attached.has(h.householdId)) continue;
      let sp = Spaces.list.find((s) => s.kind === h.kind && !(metaOf(s.id) || {}).householdId);
      const id = sp ? sp.id : Spaces.addQuiet(h.kind);
      write(Spaces.key('po-rowno-cloud-v1', id), { householdId: h.householdId, role: h.role, code: h.code, childCode: h.childCode, memberId: h.memberId, kind: h.kind });
      try { localStorage.removeItem(Spaces.key('po-rowno-snap-v1', id)); localStorage.removeItem(Spaces.key('po-rowno-v1', id)); } catch (e) { /* nic */ }
      attached.add(h.householdId); added++;
      if (!firstId) firstId = id;
    }
    if (firstId) { const fam = Spaces.list.find((s) => s.kind === 'family' && (metaOf(s.id) || {}).householdId); Spaces.activateQuiet(fam ? fam.id : firstId); }
    return added;
  };

  /* ---------- dostęp do domu (tylko rodzic) ---------- */
  /* Lista urządzeń (kont) przypisanych do domu: [{id, role, memberId, memberName, mail (zamaskowany), me, joined}] */
  api.people = async () => {
    await ensureClient();
    const { data, error } = await sb.rpc('household_people', { hid: meta.householdId });
    if (error) throw error;
    return (data || []).map((r) => ({ id: r.uid, role: r.urole, memberId: r.mid || '', memberName: r.mname || '', mail: r.mail || '', me: Boolean(r.me), joined: r.joined || '' }));
  };
  api.removeUser = async (userId) => {
    await ensureClient();
    const { error } = await sb.rpc('remove_household_user', { hid: meta.householdId, target: userId });
    if (error) throw error;
  };
  /* which: 'parent' albo 'child'. Stary kod przestaje działać dla nowych osób; osoby już w domu zostają. */
  api.regenCode = async (which) => {
    await ensureClient();
    const { data, error } = await sb.rpc('regenerate_household_code', { hid: meta.householdId, which });
    if (error) throw error;
    meta.code = data.code; meta.childCode = data.child_code; write(META_KEY, meta);
    api.onUpdate(false);
  };

  /* ---------- usuwanie domu i konta (wymóg sklepów) ---------- */
  api.deleteHome = async () => {
    await ensureClient();
    const { error } = await sb.rpc('delete_household', { hid: meta.householdId });
    if (error) throw error;
  };
  /* Usuwa konto i lokalne dane tego telefonu (zostaje tylko wybrany język i wygląd). deleteHomes: usuń też domy, w których jesteś jedynym rodzicem. */
  api.deleteAccount = async (deleteHomes) => {
    await ensureClient();
    const { error } = await sb.rpc('delete_my_account', { delete_homes: Boolean(deleteHomes) });
    if (error) throw error;
    wiped = true;   // od teraz żadne zapisy ani synchronizacje
    clearTimeout(timer);
    unsubscribe();
    try { await sb.auth.signOut({ scope: 'local' }); } catch (e) { /* konto już nie istnieje */ }
    try {
      Object.keys(localStorage).filter((k) => /^(po-rowno|sb-|misja-dom-acc|misja-dom-health)/.test(k) && k !== 'po-rowno-lang').forEach((k) => localStorage.removeItem(k));
    } catch (e) { /* nic */ }
    meta = {}; snapshot = null; accessChecked = false;
  };

  api.init = () => {
    window.addEventListener('online', () => scheduleSync(0));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleSync(0); });
    if (configured && meta.householdId) runSync();
  };
  api.retry = () => runSync();
  /* Dom i dane połączenia innej przestrzeni z tego urządzenia (np. osoby spoza domu). */
  const metaOf = (spaceId) => read(Spaces.key('po-rowno-cloud-v1', spaceId), {}) || {};
  api.householdOf = (spaceId) => metaOf(spaceId).householdId || '';
  api.childCodeOf = (spaceId) => metaOf(spaceId).childCode || '';
  /* Identyfikatory wszystkich domów z tego urządzenia (do zapisu subskrypcji push w każdym z nich). */
  api.allHouseholdIds = () => Spaces.list.map((s) => metaOf(s.id).householdId).filter(Boolean);
  /* Podgląd innego domu (tylko odczyt): ostatnie dwa dni, leki i zadania. Nie zmienia stanu aplikacji. */
  api.peek = async (hid) => {
    await ensureClient();
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const since = d0.getTime() - 2 * 864e5;
    const [m, t, l, md] = await Promise.all([
      sb.from('members').select('*').eq('household_id', hid).order('pos').order('id'),
      sb.from('tasks').select('*').eq('household_id', hid).order('pos').order('id'),
      sb.from('log').select('*').eq('household_id', hid).gte('ts', since).order('ts', { ascending: false }).limit(500),
      sb.from('meds').select('*').eq('household_id', hid).order('pos').order('id'),
    ]);
    for (const r of [m, t, l, md]) if (r.error) throw r.error;
    return {
      members: m.data.map(COLS.members.fromRow), tasks: t.data.map(COLS.tasks.fromRow),
      log: l.data.map(COLS.log.fromRow).sort((a, b) => a.ts - b.ts), meds: md.data.map(COLS.meds.fromRow), school: [],
    };
  };
  api.memberOf = (spaceId) => metaOf(spaceId).memberId || '';
  /* Zapis leków i ich godzin (zadań) do domu osoby spoza domu, bez przełączania się do jej przestrzeni. */
  api.writeRemote = async (hid, { meds = [], tasks = [], delTasks = [], delMeds = [] }) => {
    await ensureClient();
    if (meds.length) { const { error } = await sb.from('meds').upsert(meds.map((m, i) => COLS.meds.toRow(m, hid, i))); if (error) throw error; }
    if (tasks.length) { const { error } = await sb.from('tasks').upsert(tasks.map((t, i) => COLS.tasks.toRow(t, hid, i))); if (error) throw error; }
    if (delTasks.length) { const { error } = await sb.from('tasks').delete().eq('household_id', hid).in('id', delTasks); if (error) throw error; }
    if (delMeds.length) { const { error } = await sb.from('meds').delete().eq('household_id', hid).in('id', delMeds); if (error) throw error; }
  };
  /* Opiekun odhacza lek osoby z innego domu ("Wzięte"). */
  api.logTaken = async (hid, entry) => {
    await ensureClient();
    const { error } = await sb.from('log').insert(COLS.log.toRow(entry, hid));
    if (error) throw error;
  };

  return api;
})();
