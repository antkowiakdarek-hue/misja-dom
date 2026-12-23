'use strict';
/* Misja: Dom: plan dnia domu. Rodzic układa zadania z godzinami, dziecko widzi swoje i je odhacza.
   Teksty: T('polski tekst', {zmienne}) zwraca tekst w wybranym języku (słownik w i18n.js, po polsku to ten sam tekst). */

const KEY = Spaces.key('po-rowno-v1');
const CARE = Spaces.kind === 'care';   // przestrzeń "Leki" (opiekun i podopieczny) zamiast rodziny
const FR = I18N.lang === 'fr';
const LOCALE = I18N.locale;
const COLORS = ['#e4572e', '#17a2a0', '#e0a800', '#6aa335', '#8d5cf6', '#e0568f'];
const WEIGHTS = { 1: T('Lekkie'), 2: T('Średnie'), 3: T('Ciężkie') };
const REPEATS = { daily: T('Codziennie'), days: T('Wybrane dni tygodnia'), weekly: T('Raz w tygodniu (dowolny dzień)'), none: T('Jednorazowo') };
const ROLES = CARE ? { parent: T('Opiekun'), child: T('Podopieczny') } : { parent: T('Rodzic'), child: T('Dziecko') };
/* Wybór roli przy dodawaniu osoby: rodzic (pełne prawa), dziecko (widzi swoje zadania) albo senior (jak dziecko, ale z dużym ekranem z lekami). */
const ROLE_OPTS = CARE ? [['parent', ROLES.parent], ['child', ROLES.child]] : [['parent', ROLES.parent], ['child', ROLES.child], ['senior', T('Senior')]];
const roleLabel = (m) => (m.simple && !CARE ? T('Senior') : ROLES[m.role]);
const roleOf = (v) => (v === 'senior' ? { role: 'child', simple: true } : { role: v, simple: CARE && v === 'child' });
const roleValue = (m) => (m.simple && !CARE ? 'senior' : m.role);
const DAY_SHORT = FR ? ['Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa', 'Di'] : ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const SAMPLE_TASKS = [
  // tytuł, ciężar, powtarzanie, godzina, dni
  ['Odkurzyć i umyć podłogi', 3, 'daily', '12:00'],
  ['Opróżnić zmywarkę', 2, 'daily', '14:00'],
  ['Nakarmić koty', 1, 'daily', '18:00'],
  ['Wynieść śmieci', 1, 'days', '19:00', [0, 3]],
  ['Zrobić pranie', 2, 'weekly', ''],
  ['Zakupy na tydzień', 3, 'weekly', ''],
];

/* ---------- stan ---------- */
let state = load();
let tab = 'tasks';
let range = 'week';
let filterMember = null;
let planMode = 'week';                 // 'week' | 'month'
let planAnchor = new Date(new Date().setHours(0, 0, 0, 0));   // pierwszy dzień oglądanego okna (7 lub 30 dni)
let planDay = new Date(new Date().setHours(0, 0, 0, 0));      // wybrany dzień w widoku 30 dni
let draftPeople = [];
let draftSample = true;
const savedMode = (() => { try { return localStorage.getItem('po-rowno-mode'); } catch (e) { return ''; } })();
let medsMode = savedMode === 'meds';    // zakładka u góry "Leki: bliska osoba"
let listsMode = savedMode === 'lists';  // zakładka u góry "Listy" (wspólne listy, np. zakupy)
let notesMode = savedMode === 'notes';  // zakładka u góry / na dolnej listwie: Notatki (jedno pole tekstowe, np. wspólne hasła)
let openListId = null;                  // otwarta lista (null = przegląd list)
let openNoteId = null;                  // otwarta notatka (null = przegląd notatek)

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.members) && Array.isArray(s.tasks) && Array.isArray(s.log)) {
      s.members.forEach((m) => { if (!m.role) m.role = 'parent'; });
      s.tasks.forEach((t) => {
        if (!REPEATS[t.repeat]) t.repeat = 'none';
        t.time = t.time || ''; t.days = Array.isArray(t.days) ? t.days : []; t.date = t.date || '';
        t.status = t.status === 'pending' ? 'pending' : 'active'; t.proposedBy = t.proposedBy || '';
        t.transferOf = t.transferOf || ''; t.transferDay = t.transferDay || '';
        t.createdBy = t.createdBy || ''; t.medId = t.medId || ''; t.endDate = t.endDate || '';
        t.rotation = Array.isArray(t.rotation) ? t.rotation : []; t.rotEvery = t.rotEvery === 'each' ? 'each' : 'week'; t.rotFrom = t.rotFrom || '';
      });
      s.school = Array.isArray(s.school) ? s.school : [];
      s.meds = Array.isArray(s.meds) ? s.meds : [];
      s.lists = Array.isArray(s.lists) ? s.lists : [];
      s.listItems = Array.isArray(s.listItems) ? s.listItems : [];
      s.listItems.forEach((it, i) => { if (typeof it.pos !== 'number') it.pos = i; });
      s.notes = Array.isArray(s.notes) ? s.notes : [];
      return s;
    }
  } catch (e) { /* brak danych lub brak dostępu do localStorage */ }
  return { members: [], tasks: [], log: [], school: [], meds: [], lists: [], listItems: [], notes: [] };
}
function saveLocal() {
  if (Cloud.wiped) return;   // konto usunięte: nie odtwarzamy danych na telefonie
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* tryb prywatny */ }
}
function save() {
  saveLocal();
  Cloud.changed();
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- role ---------- */
const isParent = () => !Cloud.connected || Cloud.role === 'parent';
const meId = () => (Cloud.connected ? Cloud.me : '');

/* ---------- pomocnicze ---------- */
function h(tag, props, ...kids) {
  const svg = tag === 'svg' || tag === 'circle' || tag === 'path' || tag === 'rect';   // pierścień postępu i ikony
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class' && !svg) el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const weekdayIdx = (d) => (d.getDay() + 6) % 7;   // pon = 0
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const startOfWeek = (d) => { const s = startOfDay(d); s.setDate(s.getDate() - weekdayIdx(s)); return s; };
const startOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const MONTHS_SHORT = FR
  ? ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
  : ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const MONTHS_GEN = FR
  ? ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
  : ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const sameDay = (a, b) => dayKey(a) === dayKey(b);
const toMin = (hhmm) => { const [a, b] = hhmm.split(':').map(Number); return a * 60 + b; };
const member = (id) => state.members.find((m) => m.id === id);
const fmtTime = (ts) => {
  const d = new Date(ts), now = new Date();
  const hm = d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  if (startOfDay(d).getTime() === startOfDay(now).getTime()) return T('dziś') + ' ' + hm;
  return d.toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + hm;
};
function who(m) {
  return h('span', { class: 'who' }, h('i', { class: 'dot', style: `--c:${m.color}` }), m.name);
}
function dots(w) { return h('span', { class: 'dots', 'aria-label': WEIGHTS[w] }, '●'.repeat(w) + '○'.repeat(3 - w)); }
/* "pon. 30 lis" / "lun. 30 nov." */
const dayShortText = (d) => `${DAY_SHORT[weekdayIdx(d)]} ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;

/* ---------- zatwierdzanie zadań ---------- */
/* Zadanie 'pending' czeka na potwierdzenie. Potwierdza ZAWSZE osoba, która dostaje zadanie (rodzic lub dziecko),
   a gdy zadanie jest dla autora albo wspólne (propozycja dziecka), którykolwiek rodzic. Autor sam nie potwierdza. */
function isPending(t) { return t.status === 'pending'; }
function memberRole(id) { return (member(id) || {}).role; }
/* Czy zadanie jest skierowane do konkretnej innej osoby (to ona decyduje)? */
function directRecipient(assigneeId, proposerId) {
  return assigneeId && assigneeId !== proposerId && member(assigneeId) ? member(assigneeId) : null;
}
function canApprove(t) {
  if (!isPending(t) || !Cloud.connected) return false;
  const me = meId();
  if (me && me === t.proposedBy) return false;
  if (directRecipient(t.assignee, t.proposedBy)) return Boolean(me) && me === t.assignee;
  return isParent();
}
function isAuthor(t) { return isPending(t) && Cloud.connected && Boolean(meId()) && t.proposedBy === meId(); }
/* Czy to, co teraz dodam dla tej osoby, będzie wymagało potwierdzenia? */
function needsApproval(assigneeId) {
  if (!Cloud.connected || !meId()) return false;
  if (!isParent()) return assigneeId !== meId();                  // dziecko: dla siebie bez potwierdzenia, dla innych proponuje
  return memberRole(assigneeId) === 'parent' && assigneeId !== meId();   // rodzic tylko wobec innego rodzica
}
/* Własne zadanie dziecka dla siebie (jak przypomnienie): dziecko może je zmieniać i usuwać. */
function isOwnSelf(t) {
  return !isParent() && Cloud.connected && Boolean(meId()) && !isPending(t) && t.assignee === meId() && t.proposedBy === meId();
}
/* Kto potwierdzi zadanie, które autor (ja) kieruje do tej osoby. */
function approverText(assigneeId) {
  const m = directRecipient(assigneeId, meId());
  return m ? m.name : T('rodzic');
}
function approverOf(t) {
  const m = directRecipient(t.assignee, t.proposedBy);
  return m ? m.name : T('rodzic');
}
/* Kto może dodawać zadania: rodzic zawsze, dziecko (jako propozycje) tylko w podłączonym domu z wybranym profilem. */
function canAdd() { return isParent() || (Cloud.connected && Boolean(meId())); }
/* Podopieczny w przestrzeni "Leki" widzi tylko duży ekran z lekiem do wzięcia. */
const isSimpleMe = () => { const m = member(meId()); return Boolean(m && m.simple); };   // senior z uproszczonym ekranem
const isPatientView = () => Cloud.connected && !isParent() && (CARE || isSimpleMe());

/* ---------- leki ---------- */
const medOf = (t) => (state.meds || []).find((m) => m.id === t.medId) || null;
const medTasks = (m) => state.tasks.filter((t) => t.medId === m.id);
const fmtNum = (n) => String(Math.round(n * 100) / 100).replace('.', FR ? ',' : '.');
function dosesPerDay(m) {
  return medTasks(m).reduce((s, t) => s + (t.repeat === 'daily' ? 1 : t.repeat === 'days' ? t.days.length / 7 : 0), 0);
}
/* Na ile dni starczy zapasu (null, gdy zapas nie jest liczony). */
function stockDays(m) {
  if (m.stock == null) return null;
  const per = dosesPerDay(m) * (m.perDose || 1);
  return per > 0 ? m.stock / per : null;
}
function medDetail(m) {
  return [T('porcji: {n}', { n: fmtNum(m.perDose || 1) }), m.note].filter(Boolean).join(' · ');
}

/* ---------- plan lekcji ---------- */
/* Plan dziecka: godziny w szkole dla każdego dnia tygodnia (pon..nd), droga do domu w minutach i dni wolne (zakresy dat).
   Wpisuje go dziecko, rodzic ma wgląd. Służy do ostrzegania, gdy zadanie wypada w czasie lekcji. */
function minToHHMM(m) { const x = Math.max(0, Math.min(m, 23 * 60 + 59)); return `${pad(Math.floor(x / 60))}:${pad(x % 60)}`; }
function newSchoolDays() { return ALL_DAYS.map((i) => ({ on: i < 5, start: '08:00', end: '14:30' })); }
function planRowOf(memberId) { return (state.school || []).find((p) => p.id === memberId) || null; }   // wiersz planu (lekcje + zajęcia dodatkowe)
function schoolPlan(memberId) { const p = planRowOf(memberId); return p && (p.days || []).length ? p : null; }   // plan lekcji (bez niego mogą być same zajęcia)
/* ---------- zajęcia dodatkowe (treningi, basen, języki): stałe dni tygodnia i godziny, wpisuje dziecko jak plan lekcji ---------- */
const activitiesOf = (memberId) => ((planRowOf(memberId) || {}).extra || []);
const byStart = (a, b) => toMin(a.start) - toMin(b.start);
function activitiesOn(memberId, d) { const wd = weekdayIdx(d); return activitiesOf(memberId).filter((a) => a.days.includes(wd)).sort(byStart); }
function activityHits(memberId, wd, time) {
  const t = toMin(time);
  return activitiesOf(memberId).filter((a) => a.days.includes(wd) && t >= toMin(a.start) && t <= toMin(a.end));
}
const activityLabel = (a) => `${a.name} ${a.start}–${a.end}`;
function activityDaysText(a) { return [...a.days].sort().map((i) => DAY_SHORT[i]).join(' '); }
/* Plan na dzień tygodnia (bez dni wolnych): kiedy dziecko wychodzi, kiedy kończy i kiedy jest w domu. */
function schoolDay(memberId, wd) {
  const p = schoolPlan(memberId);
  const d = p && (p.days || [])[wd];
  if (!d || !d.on || !d.start || !d.end) return null;
  const homeMin = toMin(d.end) + (p.travel || 0);
  return { start: d.start, end: d.end, startMin: toMin(d.start), homeMin, home: minToHHMM(homeMin) };
}
/* Plan na konkretną datę (z uwzględnieniem dni wolnych od szkoły). */
function schoolOn(memberId, date) {
  const p = schoolPlan(memberId);
  if (!p) return null;
  const dk = dayKey(date);
  if ((p.free || []).some((f) => f.from && f.to && dk >= f.from && dk <= f.to)) return null;
  return schoolDay(memberId, weekdayIdx(date));
}
/* Czy w tym czasie dziecko jest w szkole albo wraca do domu? */
function inSchool(s, time) {
  if (!s || !time) return false;
  const m = toMin(time);
  return m >= s.startMin && m <= s.homeMin;
}
/* Ostrzeżenie o zadaniu w czasie lekcji (przed wysłaniem). Zwraca tekst albo ''. */
function schoolConflictText(memberId, repeat, daysSet, dateStr, time) {
  return lessonConflictText(memberId, repeat, daysSet, dateStr, time) || activityConflictText(memberId, repeat, daysSet, dateStr, time);
}
/* Ostrzeżenie o zadaniu w czasie zajęć dodatkowych. */
function activityConflictText(memberId, repeat, daysSet, dateStr, time) {
  const m = member(memberId);
  if (!m || m.role !== 'child' || !time || !activitiesOf(memberId).length) return '';
  let wds = [];
  if (repeat === 'none') { if (!dateStr) return ''; wds = [weekdayIdx(new Date(dateStr + 'T00:00'))]; }
  else if (repeat === 'daily' || repeat === 'days') wds = repeat === 'daily' ? ALL_DAYS : [...daysSet].sort();
  const hits = [];
  for (const wd of wds) for (const a of activityHits(memberId, wd, time)) hits.push(`${a.name} (${DAY_SHORT[wd]} ${a.start}–${a.end})`);
  if (!hits.length) return '';
  return T('{name} ma wtedy zajęcia: {list}. Zmień godzinę albo wyślij mimo to.', { name: m.name, list: hits.join(', ') });
}
function lessonConflictText(memberId, repeat, daysSet, dateStr, time) {
  const m = member(memberId);
  if (!m || m.role !== 'child' || !time || !schoolPlan(memberId)) return '';
  let hits = [];
  if (repeat === 'none') {
    if (!dateStr) return '';
    const s = schoolOn(memberId, new Date(dateStr + 'T00:00'));
    if (inSchool(s, time)) hits = [{ s }];
  } else if (repeat === 'daily' || repeat === 'days') {
    const wds = repeat === 'daily' ? ALL_DAYS : [...daysSet].sort();
    hits = wds.map((wd) => ({ wd, s: schoolDay(memberId, wd) })).filter((x) => inSchool(x.s, time));
  }
  if (!hits.length) return '';
  const s = hits[0].s;
  const dni = hits.length > 1 || hits[0].wd !== undefined ? T(' (w dniach: {days})', { days: hits.map((x) => DAY_SHORT[x.wd]).join(' ') }) : '';
  return T('{name} jest wtedy w szkole{days}: lekcje {start}–{end}, w domu ok. {home}. Zmień godzinę albo wyślij mimo to.',
    { name: m.name, days: dni, start: s.start, end: s.end, home: s.home });
}
function canEditSchool(memberId) {
  return Cloud.connected ? (!isParent() && meId() === memberId) : true;   // w podłączonym domu plan wpisuje dziecko, rodzic ma wgląd
}
/* Dzieci, których plan pokazujemy (dziecko: siebie, rodzic: wszystkie albo wybrane). */
function schoolKids() {
  let kids = state.members.filter((m) => m.role === 'child' && !m.simple);
  if (!isParent()) kids = kids.filter((m) => m.id === meId());
  else if (filterMember) kids = kids.filter((m) => m.id === filterMember);
  return kids;
}
function schoolSummary(memberId) {
  const p = schoolPlan(memberId);
  if (!p) return T('nie wpisano planu');
  const on = (p.days || []).map((d, i) => ({ d, i })).filter((x) => x.d.on);
  if (!on.length) return T('bez lekcji');
  const same = on.every((x) => x.d.start === on[0].d.start && x.d.end === on[0].d.end);
  const days = on.map((x) => DAY_SHORT[x.i]).join(' ');
  return `${days}${same ? ` ${on[0].d.start}–${on[0].d.end}` : T(' (różne godziny)')} · ${T('droga {n} min', { n: p.travel || 0 })}`;
}
/* Pasek z planem nad listą zadań w "Dziś" (dla oglądanego dnia). */
function schoolBanner(viewDay) {
  if (CARE) return null;
  const lines = [];
  for (const m of schoolKids()) {
    if (schoolPlan(m.id)) {
      const s = schoolOn(m.id, viewDay);
      lines.push(h('div', { class: 'school-line' }, '🎒 ', h('strong', {}, m.name),
        s ? T(': szkoła {start}–{end}, w domu ok. {home}', { start: s.start, end: s.end, home: s.home }) : T(': bez lekcji')));
    }
    const acts = activitiesOn(m.id, viewDay);
    if (acts.length) lines.push(h('div', { class: 'school-line' }, '🏅 ', h('strong', {}, m.name), ': ' + acts.map(activityLabel).join(', ')));
  }
  if (lines.length) return h('div', { class: 'school-bar' }, lines);
  const me = meId();
  if (!isParent() && Cloud.connected && me && !schoolPlan(me)) {
    return h('div', { class: 'school-bar' }, h('span', {}, '🎒 ' + T('Dodaj swój plan lekcji, żeby aplikacja ostrzegała, gdy zadanie wypada w szkole.') + ' '),
      h('button', { class: 'btn ghost small', onclick: () => { tab = 'home'; render(); } }, T('Dodaj')));
  }
  return null;
}
/* Mała notatka przy dniu w widoku Plan. */
function schoolNote(d) {
  if (CARE) return null;
  const parts = [];
  for (const m of schoolKids()) {
    const s = schoolOn(m.id, d);
    if (s) parts.push(`🎒 ${m.name} ${s.start}–${s.end}`);
    for (const a of activitiesOn(m.id, d)) parts.push(`🏅 ${m.name}: ${activityLabel(a)}`);
  }
  return parts.length ? h('div', { class: 'school-note' }, parts.join(' · ')) : null;
}
function schoolView(memberId) {
  const m = member(memberId), p = schoolPlan(memberId);
  if (!m || !p) return;
  const rows = ALL_DAYS.map((i) => {
    const s = schoolDay(memberId, i);
    return h('li', {}, h('strong', {}, DAY_SHORT[i]), s ? T(' {start}–{end}, w domu ok. {home}', { start: s.start, end: s.end, home: s.home }) : T(' bez lekcji'));
  });
  const free = (p.free || []).map((f) => `${f.from.slice(8, 10)}.${f.from.slice(5, 7)}–${f.to.slice(8, 10)}.${f.to.slice(5, 7)}`).join(', ');
  const acts = [...activitiesOf(memberId)].sort(byStart);
  openDialog(T('Plan lekcji: {name}', { name: m.name }), h('ul', { class: 'log' }, rows),
    acts.length > 0 && h('h3', {}, T('Zajęcia dodatkowe')),
    acts.length > 0 && h('ul', { class: 'log' }, acts.map((a) => h('li', {}, h('strong', {}, a.name), ` ${activityDaysText(a)} · ${a.start}–${a.end}`))),
    h('p', { class: 'sub' }, T('Droga do domu: {n} min.', { n: p.travel || 0 }), free ? ' ' + T('Dni wolne: {list}.', { list: free }) : ''),
    h('div', { class: 'actions' }, cancelBtn(T('Zamknij'))));
}
function schoolEditor(memberId) {
  const m = member(memberId);
  if (!m) return;
  const cur = planRowOf(memberId);   // razem z zajęciami dodatkowymi (zostają bez zmian)
  const draft = cur ? JSON.parse(JSON.stringify(cur)) : { id: memberId, days: newSchoolDays(), travel: 20, free: [], extra: [] };
  if (!draft.days || !draft.days.length) draft.days = newSchoolDays();
  while (draft.days.length < 7) draft.days.push({ on: false, start: '08:00', end: '14:30' });
  draft.free = draft.free || [];
  const travel = h('input', { type: 'number', id: 'sc-travel', min: 0, max: 180, inputmode: 'numeric', value: draft.travel });
  const rows = h('div', { class: 'school-rows' });
  const freeBox = h('div', { class: 'chips' });
  const fFrom = h('input', { type: 'date', id: 'sc-from', 'aria-label': T('Wolne od') });
  const fTo = h('input', { type: 'date', id: 'sc-to', 'aria-label': T('Wolne do') });
  const err = h('p', { class: 'sub hint warn', hidden: true });
  function draw() {
    rows.replaceChildren(...ALL_DAYS.map((i) => {
      const d = draft.days[i];
      const on = h('input', { type: 'checkbox', checked: d.on, 'aria-label': T('Lekcje w dniu {day}', { day: DAY_SHORT[i] }), onchange: (e) => { d.on = e.target.checked; draw(); } });
      const st = h('input', { type: 'time', value: d.start, disabled: !d.on, 'aria-label': T('Początek {day}', { day: DAY_SHORT[i] }), oninput: (e) => { d.start = e.target.value; } });
      const en = h('input', { type: 'time', value: d.end, disabled: !d.on, 'aria-label': T('Koniec {day}', { day: DAY_SHORT[i] }), oninput: (e) => { d.end = e.target.value; } });
      return h('div', { class: 'school-row' }, h('label', { class: 'school-day' }, on, ' ', DAY_SHORT[i]), st, h('span', {}, '–'), en);
    }));
    freeBox.replaceChildren(...draft.free.map((f, idx) => h('button', { type: 'button', class: 'chip small', onclick: () => { draft.free.splice(idx, 1); draw(); } },
      `${f.from.slice(8, 10)}.${f.from.slice(5, 7)} – ${f.to.slice(8, 10)}.${f.to.slice(5, 7)} ✕`)));
  }
  draw();
  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      for (let i = 0; i < 7; i++) {
        const d = draft.days[i];
        if (d.on && (!d.start || !d.end || d.start >= d.end)) {
          err.textContent = T('{day}: godzina końca musi być późniejsza niż początku.', { day: DAY_SHORT[i] }); err.hidden = false; return;
        }
      }
      draft.travel = Math.max(0, Math.min(180, parseInt(travel.value, 10) || 0));
      const idx = state.school.findIndex((p) => p.id === memberId);
      if (idx >= 0) state.school[idx] = draft; else state.school.push(draft);
      save(); closeDialog(); render();
    },
  },
    h('p', { class: 'sub' }, T('Zaznacz dni z lekcjami i wpisz, od której do której jesteś w szkole.')),
    rows,
    h('button', { type: 'button', class: 'btn ghost small', onclick: () => { for (let i = 1; i < 5; i++) draft.days[i] = { ...draft.days[0] }; draw(); } }, T('Kopiuj poniedziałek na Wt–Pt')),
    h('label', { for: 'sc-travel' }, T('Ile minut zajmuje droga do domu?')), travel,
    h('label', {}, T('Dni wolne od szkoły (ferie, święta)')), freeBox,
    h('div', { class: 'row wrap school-free' }, fFrom, fTo,
      h('button', { type: 'button', class: 'btn ghost small', onclick: () => {
        if (!fFrom.value || !fTo.value || fFrom.value > fTo.value) { err.textContent = T('Wybierz poprawny zakres dat (od ≤ do).'); err.hidden = false; return; }
        err.hidden = true; draft.free.push({ from: fFrom.value, to: fTo.value }); fFrom.value = ''; fTo.value = ''; draw();
      } }, T('Dodaj'))),
    err,
    h('div', { class: 'actions' }, cancelBtn(), h('button', { type: 'submit', class: 'btn' }, T('Zapisz'))));
  openDialog(T('Plan lekcji: {name}', { name: m.name }), form);
}
function schoolSection() {
  const kids = state.members.filter((mm) => mm.role === 'child' && !mm.simple && (isParent() || mm.id === meId()));   // senior nie ma planu lekcji
  if (!kids.length) return null;
  const out = [h('h2', {}, T('Plan lekcji i zajęcia')),
    h('p', { class: 'sub' }, isParent() && Cloud.connected ? T('Plan i zajęcia wpisuje dziecko, Ty masz wgląd.') : T('Godziny w szkole, droga do domu i zajęcia dodatkowe (np. treningi). Aplikacja ostrzeże, gdy zadanie na nie wypada.'))];
  for (const m of kids) {
    const p = schoolPlan(m.id);
    const edit = canEditSchool(m.id);
    out.push(h('div', { class: 'card' },
      h('div', { class: 'body' }, h('div', { class: 'title' }, who(m)), h('div', { class: 'meta' }, schoolSummary(m.id))),
      p && h('button', { class: 'btn ghost small', onclick: () => schoolView(m.id) }, T('Pokaż')),
      edit && h('button', { class: 'btn ghost small', onclick: () => schoolEditor(m.id) }, p ? T('Edytuj') : T('Dodaj'))));
    for (const a of [...activitiesOf(m.id)].sort(byStart)) {
      out.push(h('div', { class: 'card act-card' },
        h('button', { class: 'body', disabled: !edit, onclick: () => activityForm(m.id, a), 'aria-label': edit ? T('Edytuj: {title}', { title: a.name }) : a.name },
          h('div', { class: 'title' }, '🏅 ', a.name), h('div', { class: 'meta' }, `${activityDaysText(a)} · ${a.start}–${a.end}`))));
    }
    if (edit) out.push(h('button', { class: 'btn ghost small act-add', onclick: () => activityForm(m.id, null) }, T('+ Zajęcia dodatkowe ({name})', { name: m.name })));
  }
  return out;
}
/* Formularz zajęć dodatkowych: nazwa, dni tygodnia, od-do. Zapis do wiersza planu dziecka (tworzy go, jeśli nie ma). */
function activityForm(memberId, act) {
  const m = member(memberId);
  if (!m) return;
  const isNew = !act;
  const a = act || { name: '', days: [], start: '17:00', end: '18:00' };
  const days = new Set(a.days);
  const name = h('input', { type: 'text', id: 'ac-name', value: a.name, maxlength: 40, required: true, placeholder: T('np. Trening piłki') });
  const start = h('input', { type: 'time', id: 'ac-start', value: a.start, required: true });
  const end = h('input', { type: 'time', id: 'ac-end', value: a.end, required: true });
  const dayBox = h('div', { class: 'chips', role: 'group', 'aria-label': T('Dni tygodnia') });
  const err = h('p', { class: 'sub hint warn', hidden: true });
  function draw() {
    dayBox.replaceChildren(...ALL_DAYS.map((d) => h('button', { type: 'button', class: 'chip small', 'aria-pressed': String(days.has(d)),
      onclick: () => { if (days.has(d)) days.delete(d); else days.add(d); draw(); } }, DAY_SHORT[d])));
  }
  draw();
  function store(list) {
    let row = planRowOf(memberId);
    if (!row) { row = { id: memberId, days: [], travel: 20, free: [], extra: [] }; state.school.push(row); }
    row.extra = list;
    save(); closeDialog(); render();
  }
  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      const n = name.value.trim();
      if (!n) return;
      if (!days.size) { err.textContent = T('Zaznacz przynajmniej jeden dzień tygodnia.'); err.hidden = false; return; }
      if (!start.value || !end.value || start.value >= end.value) { err.textContent = T('Godzina końca musi być późniejsza niż początku.'); err.hidden = false; return; }
      const item = { id: isNew ? uid() : a.id, name: n, days: [...days].sort(), start: start.value, end: end.value };
      const list = activitiesOf(memberId).filter((x) => x.id !== item.id);
      list.push(item);
      store(list);
    },
  },
    h('label', { for: 'ac-name' }, T('Jakie zajęcia?')), name,
    h('label', {}, T('W które dni?')), dayBox,
    h('div', { class: 'row' }, h('div', {}, h('label', { for: 'ac-start' }, T('Od')), start), h('div', {}, h('label', { for: 'ac-end' }, T('Do')), end)),
    err,
    h('div', { class: 'actions' },
      !isNew && h('button', { type: 'button', class: 'btn danger', onclick: () => confirmDelete(T('Usunąć zajęcia „{name}”?', { name: a.name }), () => store(activitiesOf(memberId).filter((x) => x.id !== a.id))) }, T('Usuń')),
      h('span', { class: 'spacer' }), cancelBtn(), h('button', { type: 'submit', class: 'btn' }, T('Zapisz'))));
  openDialog(isNew ? T('Zajęcia dodatkowe: {name}', { name: m.name }) : T('Edytuj zajęcia'), form);
  name.focus();
}

/* ---------- przekazywanie zadań ---------- */
/* Przekazać można zadanie z godziną, które się ma, jeśli do terminu zostało co najmniej 30 minut.
   Dotyczy jednego dnia. Prośba to oczekujące zadanie jednorazowe dla adresata; do czasu przejęcia zadanie zostaje u nadawcy. */
const TRANSFER_MIN = 30;
function hhmmOf(d) { return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function dueAt(dateKey, time) {
  const [y, mo, d] = dateKey.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, mo - 1, d, hh, mm, 0);
}
function transferCutoff(dateKey, time) { return new Date(dueAt(dateKey, time).getTime() - TRANSFER_MIN * 60000); }
function isTransfer(t) { return Boolean(t.transferOf); }
function pendingTransferOf(t, dateKey) {
  return state.tasks.find((x) => isPending(x) && x.transferOf === t.id && x.transferDay === dateKey) || null;
}
function canTransfer(t, day) {
  if (CARE || t.medId) return false;   // leków się nie przekazuje
  if (!Cloud.connected || !meId() || isPending(t) || t.deleted) return false;
  if (t.assignee !== meId() || !isTimed(t) || !occursOn(t, day)) return false;
  const dk = dayKey(day);
  if (doneOn(t, day) || pendingTransferOf(t, dk)) return false;
  return new Date() < transferCutoff(dk, t.time);
}
function dayWordFor(day) {
  const diff = Math.round((startOfDay(day) - startOfDay(new Date())) / 864e5);
  return diff === 0 ? T('dzisiaj') : diff === 1 ? T('jutro') : dayShortText(day);
}
function sendTransfer(t, dk, recipientId) {
  if (new Date() >= transferCutoff(dk, t.time)) return notice(T('Za późno'), T('Do terminu zostało mniej niż {n} minut, więc zadanie zostaje u Ciebie.', { n: TRANSFER_MIN }));
  state.tasks.push({
    id: uid(), title: t.title, weight: t.weight, repeat: 'none', time: t.time, days: [], date: dk, assignee: recipientId, skips: [],
    created: Date.now(), status: 'pending', proposedBy: meId(), createdBy: meId(), transferOf: t.id, transferDay: dk,
  });
  save(); render();
}
function transferDialog(t, day) {
  const dk = dayKey(day);
  const others = state.members.filter((m) => m.id !== meId());
  if (!others.length) return notice(T('Brak adresata'), T('W domu nie ma nikogo innego, komu można przekazać zadanie.'));
  const cutoff = transferCutoff(dk, t.time);
  const chips = others.map((m) => h('button', { type: 'button', class: 'chip', onclick: () => {
    // ostrzeżenie, gdy adresat (dziecko) jest o tej porze w szkole
    const s = m.role === 'child' ? schoolOn(m.id, day) : null;
    if (inSchool(s, t.time)) {
      openDialog(T('Uwaga: szkoła'),
        h('p', {}, T('{name} jest wtedy w szkole: lekcje {start}–{end}, w domu ok. {home}. Prośba i tak może zostać wysłana, ale {name} może nie zdążyć odpowiedzieć.',
          { name: m.name, start: s.start, end: s.end, home: s.home })),
        h('div', { class: 'actions stack' },
          h('button', { type: 'button', class: 'btn', onclick: () => { closeDialog(); sendTransfer(t, dk, m.id); } }, T('Wyślij mimo to')),
          h('button', { type: 'button', class: 'btn ghost', onclick: () => transferDialog(t, day) }, T('Wybierz kogoś innego')),
          cancelBtn()));
      return;
    }
    closeDialog(); sendTransfer(t, dk, m.id);
  } }, who(m), ' · ', roleLabel(m)));
  openDialog(T('Przekaż zadanie'),
    h('p', {}, T('„{title}” ({time}, {day}). Wybierz, kto ma je przejąć.', { title: t.title, time: t.time, day: dayWordFor(day) })),
    h('div', { class: 'chips' }, chips),
    h('p', { class: 'sub hint' }, T('Zadanie zostaje u Ciebie, dopóki ktoś go nie przejmie. Adresat może odpowiedzieć do {time}; bez odpowiedzi albo po odrzuceniu zadanie zostaje u Ciebie. Przekazanie dotyczy tylko tego dnia.', { time: hhmmOf(cutoff) })),
    h('div', { class: 'actions' }, cancelBtn()));
}

/* ---------- harmonogram ---------- */
function periodStart(task) {
  const now = new Date();
  if (task.repeat === 'daily' || task.repeat === 'days') return startOfDay(now).getTime();
  if (task.repeat === 'weekly') return startOfWeek(now).getTime();
  return 0;
}
function lastDone(task) {
  const from = periodStart(task);
  let best = null;
  for (const l of state.log) if (l.taskId === task.id && l.ts >= from && (!best || l.ts > best.ts)) best = l;
  return best;
}
/* ---------- zadania na zmianę (rotacja) ---------- */
/* Zadanie cykliczne może przechodzić po kolei na kilka osób, w pętli (1, 2, 3, 1, 2, 3...): co tydzień albo przy każdym kolejnym dniu z zadaniem.
   Kto ma zadanie w danym dniu, wynika tylko z listy osób, trybu i dnia startu (rotFrom), więc telefon i serwer liczą to tak samo.
   W podłączonym domu serwer co minutę wpisuje bieżącą osobę do assignee (przypomnienia, prawa dziecka); bez chmury robi to telefon. */
const ROT_EVERY = { week: T('Co tydzień'), each: T('Za każdym razem (kolejny dzień z zadaniem)') };
const isRotating = (t) => Boolean(t && t.rotation && t.rotation.length > 1 && t.repeat !== 'none' && !t.medId && !isTransfer(t));
const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / 86400000);
function rotationStep(t, d) {
  const from = t.rotFrom ? new Date(t.rotFrom + 'T00:00') : startOfDay(new Date());
  const ds = startOfDay(d);
  if (ds < from) return 0;
  if (t.rotEvery !== 'each' || t.repeat === 'weekly') return Math.floor(daysBetween(startOfWeek(from), ds) / 7);
  const n = daysBetween(from, ds);
  if (t.repeat !== 'days') return n;   // codziennie: każdy dzień to kolejna osoba
  const set = new Set(t.days);         // wybrane dni: liczymy tylko dni z zadaniem przed tym dniem
  const full = Math.floor(n / 7);
  let c = full * set.size;
  for (let i = full * 7; i < n; i++) if (set.has(weekdayIdx(addDays(from, i)))) c++;
  return c;
}
/* Kto ma zadanie w danym dniu (dla zwykłych zadań po prostu assignee). */
function assigneeOn(t, d) {
  if (!isRotating(t)) return t.assignee;
  return t.rotation[rotationStep(t, d) % t.rotation.length] || null;
}
const whoOf = (i) => (i.who !== undefined ? i.who : i.t.assignee);
function rotationText(t) {
  const names = t.rotation.map((id) => (member(id) || { name: '?' }).name).join(' → ');
  return T('na zmianę: {names}', { names });
}
/* Bez chmury telefon sam przestawia osobę na dziś (w podłączonym domu robi to serwer, bo rodzic nie może sam przekazać zadania drugiemu rodzicowi). */
function syncRotations() {
  if (Cloud.connected) return false;
  let changed = false;
  const now = new Date();
  for (const t of state.tasks) {
    if (!isRotating(t)) continue;
    const a = assigneeOn(t, now);
    if (a !== t.assignee) { t.assignee = a; changed = true; }
  }
  return changed;
}
const isTimed = (t) => Boolean(t.time) && (t.repeat === 'daily' || t.repeat === 'days' || (t.repeat === 'none' && t.date));
function scheduleText(t) {
  if (isRotating(t)) return scheduleBase(t) + ' · ' + rotationText(t);
  return scheduleBase(t);
}
function scheduleBase(t) {
  if (t.repeat === 'daily') return T('Codziennie');
  if (t.repeat === 'weekly') return T('Raz w tygodniu');
  if (t.repeat === 'days') {
    const d = [...t.days].sort();
    if (d.length === 7) return T('Codziennie');
    if (d.join() === '0,1,2,3,4') return T('Pn–Pt');
    return d.map((i) => DAY_SHORT[i]).join(' ');
  }
  return t.date ? T('Jednorazowo') + ', ' + new Date(t.date + 'T00:00').toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }) : T('Jednorazowo');
}
/* Zadania, które dotyczą dzisiaj, z ich stanem. */
function todayItems(now) {
  const dk = dayKey(now), wd = weekdayIdx(now), nowMin = now.getHours() * 60 + now.getMinutes();
  const items = [];
  for (const t of state.tasks) {
    if (isPending(t)) continue;                      // niepotwierdzone pokazujemy osobno
    if (t.skips && t.skips.includes(dk)) continue;   // dzisiaj pominięte
    let show = false, late = false;
    if (t.repeat === 'daily' || t.repeat === 'weekly') show = true;
    else if (t.repeat === 'days') show = t.days.includes(wd);
    else if (!t.date) show = true;
    else if (t.date <= dk) { show = true; late = t.date < dk; }
    if (!show) continue;
    const done = lastDone(t);
    // 12.23 d: na Dziś tylko zadania zrobione dzisiaj; wcześniej zrobione (jednorazowe, raz w tygodniu) są w historii pod dniem wykonania
    if (done && done.ts < startOfDay(now).getTime()) continue;
    let status = 'upcoming';
    if (!done) {
      if (late) status = 'late';
      else if (isTimed(t)) {
        const diff = toMin(t.time) - nowMin;
        if (diff < 0) status = 'overdue'; else if (diff <= 30) status = 'soon';
      }
    }
    items.push({ t, done, status, who: assigneeOn(t, now) });
  }
  const key = (i) => (i.status === 'late' ? -1 : isTimed(i.t) ? toMin(i.t.time) : 24 * 60 + 1);
  return items.sort((a, b) => key(a) - key(b));
}

/* ---------- plan: zadania w wybranym dniu ---------- */
/* Czy zadanie wypada w danym dniu? "Raz w tygodniu" i "bez daty" pokazujemy osobno (blok tygodnia). */
function occursOn(t, d) {
  if (t.skips && t.skips.includes(dayKey(d))) return false;   // dzień pominięty przez rodzica
  if (t.repeat === 'daily') return true;
  if (t.repeat === 'days') return t.days.includes(weekdayIdx(d));
  if (t.repeat === 'none') return Boolean(t.date) && t.date === dayKey(d);
  return false;
}
function doneOn(t, d) {
  const a = startOfDay(d).getTime(), b = startOfDay(addDays(d, 1)).getTime();
  return state.log.find((l) => l.taskId === t.id && l.ts >= a && l.ts < b) || null;
}
function doneInWeek(t, d) {
  const a = startOfWeek(d).getTime(), b = addDays(startOfWeek(d), 7).getTime();
  return state.log.find((l) => l.taskId === t.id && l.ts >= a && l.ts < b) || null;
}
function visibleToMe(t, d) {
  const a = d && !isPending(t) ? assigneeOn(t, d) : t.assignee;   // zadanie na zmianę: osoba z tego dnia
  if (isParent()) return !filterMember || a === filterMember;
  const me = meId();
  if (isPending(t)) return Boolean(me) && (t.proposedBy === me || t.assignee === me);   // własne propozycje i skierowane do mnie
  return !a || a === me;
}
function itemsOn(d, includePending = false) {
  const now = new Date(), today = startOfDay(now), ds = startOfDay(d);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const out = [];
  for (const t of state.tasks) {
    if (!visibleToMe(t, ds) || !occursOn(t, ds)) continue;
    if (isPending(t)) {
      if (includePending && ds >= today) out.push({ t, done: null, status: 'pending' });
      continue;
    }
    const done = doneOn(t, ds);
    let status = 'upcoming';
    if (done) status = 'done';
    else if (ds < today) {
      // "zaległe" tylko gdy zadanie istniało już tego dnia
      if (!t.created || t.created > addDays(ds, 1).getTime()) continue;
      // jednorazowe zrobione później: widać je pod dniem wykonania, nie jako niezrobione
      if (t.repeat === 'none' && lastDone(t)) continue;
      status = 'missed';
    } else if (sameDay(ds, today) && isTimed(t) && toMin(t.time) < nowMin) status = 'overdue';
    out.push({ t, done, status, who: assigneeOn(t, ds) });
  }
  const key = (i) => (isTimed(i.t) ? toMin(i.t.time) : 24 * 60 + 1);
  return out.sort((a, b) => key(a) - key(b));
}
/* Zadania na tydzień bez konkretnego dnia: "raz w tygodniu" i (dla bieżącego tygodnia) bez daty. */
function weekFloating(weekStart) {
  const today = startOfDay(new Date());
  const isCurrent = sameDay(startOfWeek(today), weekStart);
  return state.tasks
    .filter((t) => visibleToMe(t, weekStart) && (t.repeat === 'weekly' || (isCurrent && t.repeat === 'none' && !t.date)))
    .map((t) => ({ t, done: isPending(t) ? null : (t.repeat === 'weekly' ? doneInWeek(t, weekStart) : lastDone(t)) }))
    .map((i) => ({ ...i, who: assigneeOn(i.t, weekStart), status: isPending(i.t) ? 'pending' : (i.done ? 'done' : 'upcoming') }));
}

/* Zadania dnia do oglądania w "Dziś" (dni minione i jutro). Dla dni minionych dokładamy też wpisy
   zadań, które nie wypadają cyklicznie tego dnia (np. "raz w tygodniu") i zadań już usuniętych. */
function itemsFor(d) {
  const ds = startOfDay(d), today = startOfDay(new Date());
  const base = itemsOn(ds);
  if (ds > today) return base;
  const seen = new Set(base.map((i) => i.t.id));
  const a = ds.getTime(), b = addDays(ds, 1).getTime();
  const extra = [];
  for (const l of state.log) {
    if (l.ts < a || l.ts >= b) continue;
    let t = state.tasks.find((x) => x.id === l.taskId);
    if (t) {
      if (seen.has(t.id) || !visibleToMe(t, ds)) continue;
    } else {
      t = { id: l.taskId, title: l.title, weight: l.points, repeat: 'none', time: '', days: [], date: '', assignee: l.memberId, deleted: true };
      if (seen.has(t.id)) continue;
      if (!isParent() && t.assignee !== meId()) continue;
      if (isParent() && filterMember && t.assignee !== filterMember) continue;
    }
    seen.add(t.id);
    extra.push({ t, done: l, status: 'done' });
  }
  const key = (i) => (isTimed(i.t) ? toMin(i.t.time) : 24 * 60 + 1);
  return base.concat(extra).sort((x, y) => key(x) - key(y));
}

/* Automatyczne czyszczenie: historia starsza niż 14 dni oraz jednorazowe zadania z datą sprzed 14 dni. */
function pruneOld() {
  const base = addDays(startOfDay(new Date()), -14);
  const cutoff = base.getTime(), cutKey = dayKey(base);
  const before = state.log.length + state.tasks.length;
  state.log = state.log.filter((l) => l.ts >= cutoff);
  state.tasks = state.tasks.filter((t) => !(t.repeat === 'none' && t.date && t.date < cutKey));
  let skipsChanged = false;
  for (const t of state.tasks) {
    if (t.skips && t.skips.some((k) => k < cutKey)) { t.skips = t.skips.filter((k) => k >= cutKey); skipsChanged = true; }
  }
  return skipsChanged || state.log.length + state.tasks.length !== before;
}

/* ---------- okna ---------- */
const dlg = document.getElementById('dlg');
function openDialog(title, ...body) {
  dlg.replaceChildren(h('h2', {}, title), ...body);
  if (!dlg.open) dlg.showModal();
}
const closeDialog = () => { if (dlg.open) dlg.close(); };
const cancelBtn = (label = T('Anuluj')) => h('button', { type: 'button', class: 'btn ghost', onclick: closeDialog }, label);
function notice(title, text) {
  openDialog(title, h('p', {}, text), h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: closeDialog }, 'OK')));
}
function confirmDelete(question, onYes, yesLabel = T('Tak, usuń')) {
  openDialog(T('Na pewno?'), h('p', {}, question),
    h('div', { class: 'actions' }, cancelBtn(),
      h('button', { type: 'button', class: 'btn', onclick: () => { closeDialog(); onYes(); } }, yesLabel)));
}

/* ---------- akcje ---------- */
function complete(task, memberId) {
  state.log.push({ id: uid(), taskId: task.id, title: task.title, memberId, ts: Date.now(), points: task.weight });
  save(); render();
}
function undo(entry) {
  if (!isParent() && entry.memberId !== meId()) return;
  state.log = state.log.filter((l) => l.id !== entry.id);
  save(); render();
}
function onDone(task) {
  if (!isParent()) {
    const me = meId();
    if (me) return complete(task, me);
    return notice(T('Kim jesteś?'), T('Wybierz swój profil w Ustawieniach, żeby odhaczać zadania.'));
  }
  const a = assigneeOn(task, new Date());
  if (a && member(a)) return complete(task, a);
  askWho(task);
}
function askWho(task) {
  if (state.members.length === 1) return complete(task, state.members[0].id);
  const chips = state.members.map((m) =>
    h('button', { type: 'button', class: 'chip', onclick: () => { closeDialog(); complete(task, m.id); } }, who(m)));
  openDialog(T('Kto to zrobił?'), h('p', { class: 'sub' }, task.title), h('div', { class: 'chips' }, chips),
    h('div', { class: 'actions' }, cancelBtn()));
}

function taskForm(task, preset) {
  if ((CARE && !task) || (task && task.medId)) return medForm(task ? medOf(task) : null);   // lek ma własny formularz (w przestrzeni "Leki" każde nowe zadanie to lek)
  const isNew = !task;
  const p = preset || {};
  const t = task || { title: '', weight: 2, repeat: p.date ? 'none' : 'daily', time: '', days: [], date: p.date || '', assignee: p.assignee || (!isParent() ? (meId() || null) : null) };
  let weight = t.weight, repeat = t.repeat;
  const days = new Set(t.days.length ? t.days : ALL_DAYS);
  const skips = new Set(t.skips || []);

  const title = h('input', { type: 'text', id: 'f-title', value: t.title, maxlength: 60, required: true, placeholder: T('np. Opróżnić zmywarkę') });
  const time = h('input', { type: 'time', id: 'f-time', value: t.time, oninput: () => updateHint() });
  const date = h('input', { type: 'date', id: 'f-date', value: t.date, oninput: () => drawDynamic() });
  const dayBox = h('div', { class: 'chips', role: 'group', 'aria-label': T('Dni tygodnia') });
  const weightBox = h('div', { class: 'chips', role: 'group', 'aria-label': T('Ciężar zadania') });
  const timeWrap = h('div', {}, h('label', { for: 'f-time' }, T('O której godzinie?')), time);
  const dayWrap = h('div', {}, h('label', {}, T('W które dni?')), dayBox);
  const dateWrap = h('div', {}, h('label', { for: 'f-date' }, T('Data (puste = do skutku)')), date);
  const skipBox = h('div', { class: 'chips' });
  const skipWrap = h('div', {}, h('label', {}, T('Pominięte dni (dotknij, żeby przywrócić)')), skipBox);
  const repeatSel = h('select', { id: 'f-repeat', onchange: (e) => { repeat = e.target.value; if (repeat === 'days' && days.size === 0) ALL_DAYS.forEach((d) => days.add(d)); drawDynamic(); } },
    Object.entries(REPEATS).map(([v, l]) => h('option', { value: v, selected: v === t.repeat }, l)));
  const hint = h('p', { class: 'sub hint', hidden: true });
  const schoolWarn = h('p', { class: 'sub hint warn', hidden: true });   // ostrzeżenie: dziecko jest wtedy w szkole
  const submitBtn = h('button', { type: 'submit', class: 'btn' }, T('Zapisz'));
  const assignee = h('select', { id: 'f-assignee', onchange: () => updateHint() },
    h('option', { value: '' }, T('Dla wszystkich (wspólne)')),
    state.members.map((m) => h('option', { value: m.id, selected: m.id === t.assignee }, `${m.name} (${roleLabel(m).toLowerCase()})`)));
  // dziecko nie zmienia osoby w swoim zadaniu dla siebie (to byłaby nowa propozycja dla kogoś innego)
  if (!isNew && !isParent() && !isPending(task)) assignee.disabled = true;
  const assigneeWrap = h('div', {}, h('label', { for: 'f-assignee' }, T('Dla kogo?')), assignee);
  /* Na zmianę (rotacja): tylko rodzic, tylko zadania powtarzające się. Kolejność = kolejność dotykania osób. */
  const canRotate = isParent() && !CARE && !(task && (isPending(task) || isTransfer(task)));
  let rotOn = isRotating(t);
  const rotPeople = (rotOn ? t.rotation : []).filter((id) => member(id));
  let rotEvery = t.rotEvery === 'each' ? 'each' : 'week';
  const rotCheck = h('input', { type: 'checkbox', id: 'f-rot', checked: rotOn, onchange: (e) => {
    rotOn = e.target.checked;
    if (rotOn && !rotPeople.length && assignee.value) rotPeople.push(assignee.value);
    drawDynamic();
  } });
  const rotBox = h('div', { class: 'chips', role: 'group', 'aria-label': T('Kto po kolei?') });
  const rotSel = h('select', { id: 'f-rot-every', onchange: (e) => { rotEvery = e.target.value; drawDynamic(); } },
    Object.entries(ROT_EVERY).map(([v, l]) => h('option', { value: v, selected: v === rotEvery }, l)));
  const rotSelWrap = h('div', {}, h('label', { for: 'f-rot-every' }, T('Kiedy zmienia się osoba?')), rotSel);
  const rotHint = h('p', { class: 'sub hint' });
  const rotDetails = h('div', {}, h('label', {}, T('Kto po kolei? Dotknij osób w kolejności.')), rotBox, rotSelWrap, rotHint);
  const rotWrap = h('div', {}, h('label', { class: 'check', for: 'f-rot' }, rotCheck, T('Na zmianę (kilka osób po kolei, w kółko)')), rotDetails);
  const rotActive = () => canRotate && repeat !== 'none' && rotOn;
  /* Ustawienia rotacji z formularza; dzień startu zostaje, jeśli nic w kolejce się nie zmieniło (inaczej start od dziś: pierwsza osoba ma zadanie teraz). */
  function rotDraft() {
    const ds = repeat === 'days' ? [...days].sort() : [];
    const same = !isNew && isRotating(task) && task.rotation.join() === rotPeople.join() && task.rotEvery === rotEvery
      && task.repeat === repeat && task.days.join() === ds.join();
    return { rotation: [...rotPeople], rotEvery, rotFrom: same ? task.rotFrom : dayKey(new Date()), repeat, days: ds };
  }
  /* Osoba, która ma zadanie teraz (rotacja) albo wybrana w polu "Dla kogo?". */
  const currentAssignee = () => (rotActive() && rotPeople.length > 1 ? assigneeOn(rotDraft(), new Date()) : (assignee.value || null));
  /* Informacja, czy zadanie trafi do potwierdzenia, i odpowiednia etykieta przycisku. */
  function updateHint() {
    const a = currentAssignee();
    const pend = !isNew && isPending(task) ? true : (needsApproval(a) && (isNew || a !== task.assignee));
    let text = '';
    if (!isNew && isPending(task)) text = T('To zadanie czeka na potwierdzenie.');
    else if (pend) text = T('To zadanie wymaga potwierdzenia: {who}. Do tego czasu będzie blade i bez przypomnień.', { who: approverText(a) });
    else if (!isParent() && Cloud.connected && a === meId()) text = T('To zadanie jest tylko dla Ciebie: bez potwierdzenia, przypomni Ci o sobie.');
    hint.textContent = text;
    hint.hidden = !text;
    // ostrzeżenie o planie lekcji adresata (zadanie z godziną w czasie szkoły)
    const warnFor = rotActive() ? rotPeople : (assignee.value ? [assignee.value] : []);
    const warn = warnFor.map((id) => schoolConflictText(id, repeat, days, date.value, timeWrap.hidden ? '' : time.value)).filter(Boolean).join(' ');
    schoolWarn.textContent = warn;
    schoolWarn.hidden = !warn;
    const base = pend && (isNew || !isPending(task)) ? T('Wyślij do potwierdzenia') : T('Zapisz');
    submitBtn.textContent = warn ? T('{label} mimo to', { label: base }) : base;
  }

  function drawDynamic() {
    dayBox.replaceChildren(...ALL_DAYS.map((d) => h('button', {
      type: 'button', class: 'chip small', 'aria-pressed': String(days.has(d)),
      onclick: () => { if (days.has(d)) days.delete(d); else days.add(d); drawDynamic(); },
    }, DAY_SHORT[d])));
    weightBox.replaceChildren(...[1, 2, 3].map((w) =>
      h('button', { type: 'button', class: 'chip', 'aria-pressed': String(w === weight), onclick: () => { weight = w; drawDynamic(); } }, dots(w), ' ', WEIGHTS[w])));
    dayWrap.hidden = repeat !== 'days';
    dateWrap.hidden = repeat !== 'none';
    timeWrap.hidden = repeat === 'weekly' || (repeat === 'none' && !date.value);
    rotWrap.hidden = !canRotate || repeat === 'none';
    rotDetails.hidden = !rotActive();
    assigneeWrap.hidden = rotActive();
    rotSelWrap.hidden = repeat === 'weekly';   // raz w tygodniu: zmiana zawsze co tydzień
    rotBox.replaceChildren(...state.members.filter((m) => !m.simple).map((m) => {
      const k = rotPeople.indexOf(m.id);
      return h('button', { type: 'button', class: 'chip', 'aria-pressed': String(k >= 0),
        onclick: () => { if (k >= 0) rotPeople.splice(k, 1); else rotPeople.push(m.id); drawDynamic(); } }, k >= 0 ? `${k + 1}. ` : '', who(m));
    }));
    if (rotPeople.length < 2) rotHint.textContent = T('Wybierz co najmniej dwie osoby.');
    else {
      const r = rotDraft(), now = new Date(), cur = member(assigneeOn(r, now));
      const weekly = r.rotEvery === 'week' || repeat === 'weekly';
      const nextDay = weekly ? addDays(startOfWeek(now), 7) : (() => { let d = addDays(now, 1); for (let i = 0; i < 7 && repeat === 'days' && !r.days.includes(weekdayIdx(d)); i++) d = addDays(d, 1); return d; })();
      const nxt = member(assigneeOn(r, nextDay));
      rotHint.textContent = weekly
        ? T('W tym tygodniu: {a}, w następnym: {b}. Potem od nowa, w kółko.', { a: cur ? cur.name : '?', b: nxt ? nxt.name : '?' })
        : T('Teraz: {a}, następnym razem: {b}. Potem od nowa, w kółko.', { a: cur ? cur.name : '?', b: nxt ? nxt.name : '?' });
    }
    updateHint();
    const todayKey = dayKey(new Date());
    const upcoming = [...skips].filter((k) => k >= todayKey).sort();
    skipBox.replaceChildren(...upcoming.map((k) => h('button', {
      type: 'button', class: 'chip small', onclick: () => { skips.delete(k); drawDynamic(); },
    }, `${k.slice(8, 10)}.${k.slice(5, 7)} ✕`)));
    skipWrap.hidden = upcoming.length === 0 || (repeat !== 'daily' && repeat !== 'days');
  }
  drawDynamic();
  updateHint();

  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      const name = title.value.trim();
      if (!name) return;
      if (repeat === 'days' && days.size === 0) return notice(T('Wybierz dni'), T('Zaznacz przynajmniej jeden dzień tygodnia.'));
      if (rotActive() && rotPeople.length < 2) return notice(T('Na zmianę'), T('Wybierz co najmniej dwie osoby albo wyłącz „Na zmianę”.'));
      const data = {
        title: name, weight, repeat,
        time: timeWrap.hidden ? '' : time.value,
        days: repeat === 'days' ? [...days].sort() : [],
        date: repeat === 'none' ? date.value : '',
        assignee: assignee.value || null,
        skips: [...skips].sort(),
        createdBy: isNew ? meId() : (task.createdBy || ''),
        rotation: [], rotEvery: 'week', rotFrom: '',
      };
      if (rotActive()) {   // zadanie na zmianę: osoba na dziś wynika z kolejki
        const r = rotDraft();
        Object.assign(data, { rotation: r.rotation, rotEvery: r.rotEvery, rotFrom: r.rotFrom });
        data.assignee = assigneeOn({ ...data }, new Date());
      } else if (!canRotate && task) {   // dziecko albo propozycja: rotacja bez zmian
        Object.assign(data, { rotation: task.rotation || [], rotEvery: task.rotEvery || 'week', rotFrom: task.rotFrom || '' });
      }
      // potwierdzanie: nowa propozycja albo zmiana osoby na innego rodzica
      if (isNew) {
        if (needsApproval(data.assignee)) { data.status = 'pending'; data.proposedBy = meId(); }
        else { data.status = 'active'; data.proposedBy = (!isParent() && Cloud.connected && meId()) ? meId() : ''; }   // dziecko: zadanie dla siebie
      } else if (isPending(task)) {
        data.status = 'pending'; data.proposedBy = task.proposedBy;
      } else if (needsApproval(data.assignee) && data.assignee !== task.assignee) {
        data.status = 'pending'; data.proposedBy = meId();
      } else {
        data.status = 'active'; data.proposedBy = task.proposedBy || '';
      }
      if (isNew) state.tasks.push({ id: uid(), ...data, created: Date.now() }); else Object.assign(task, data);
      save(); closeDialog(); render();
    },
  },
    h('label', { for: 'f-title' }, T('Co trzeba zrobić?')), title,
    assigneeWrap, hint,
    !isNew && member(task.createdBy) && h('p', { class: 'sub hint' }, T('Zadanie od: {name}', { name: member(task.createdBy).name })),
    h('label', { for: 'f-repeat' }, T('Jak często?')), repeatSel,
    dayWrap, dateWrap, timeWrap, rotWrap, schoolWarn,
    h('label', {}, T('Ile wysiłku to wymaga?')), weightBox,
    skipWrap,
    h('div', { class: 'actions' },
      !isNew && (isParent() || isOwnSelf(task)
        ? h('button', { type: 'button', class: 'btn danger', onclick: () => askDeleteTask(task, p.day) }, T('Usuń'))
        : h('button', { type: 'button', class: 'btn danger', onclick: () => withdrawDialog(task) }, T('Wycofaj'))),
      h('span', { class: 'spacer' }),
      cancelBtn(), submitBtn));
  openDialog(isNew ? T('Nowe zadanie') : T('Edytuj zadanie'), form);
  title.focus();
}

function memberForm(m) {
  const input = h('input', { type: 'text', id: 'm-name', value: m.name, maxlength: 24, required: true });
  const roleSel = h('select', { id: 'm-role' }, ROLE_OPTS.map(([v, l]) => h('option', { value: v, selected: v === roleValue(m) }, l)));
  openDialog(T('Domownik'), h('form', {
    onsubmit: (e) => { e.preventDefault(); const n = input.value.trim(); if (n) { m.name = n; Object.assign(m, roleOf(roleSel.value)); save(); closeDialog(); render(); } },
  },
    h('label', { for: 'm-name' }, T('Imię')), input,
    h('label', { for: 'm-role' }, T('Rola')), roleSel,
    h('p', { class: 'sub hint' }, CARE ? T('Opiekun ustawia leki i dostaje alarmy. Podopieczny widzi swoje leki i je potwierdza.') : T('Rodzic ustawia zadania i leki i widzi wszystko. Dziecko widzi tylko swoje zadania. Senior to jak dziecko, ale z dużym, uproszczonym ekranem z lekami.')),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn danger', onclick: () => confirmDelete(
        T('Usunąć {name}? Jego wcześniejsze wpisy znikną z podziału.', { name: m.name }), () => {
          state.members = state.members.filter((x) => x.id !== m.id);
          state.tasks.forEach((t) => {
            if (t.rotation && t.rotation.includes(m.id)) {   // zadanie na zmianę: usuń osobę z kolejki, obecna osoba zostaje
              const cur = assigneeOn(t, new Date());
              const rest = t.rotation.filter((x) => x !== m.id);
              if (rest.length < 2) { t.rotation = []; t.assignee = rest[0] || null; }
              else { const k = Math.max(0, rest.indexOf(cur)); t.rotation = rest.slice(k).concat(rest.slice(0, k)); t.rotFrom = dayKey(new Date()); t.assignee = t.rotation[0]; }
            }
            if (t.assignee === m.id) t.assignee = null;
          });
          if (filterMember === m.id) filterMember = null;
          save(); render();
        }) }, T('Usuń')),
      h('span', { class: 'spacer' }), cancelBtn(), h('button', { type: 'submit', class: 'btn' }, T('Zapisz')))));
  input.select();
}

/* ---------- przestrzeń "Leki": formularz leku, zapasy, ekran podopiecznego ---------- */
const cloneRemote = (spaceId) => JSON.parse(JSON.stringify((remote[spaceId] && remote[spaceId].data) || cachedSpaceState(spaceId) || { members: [], tasks: [], log: [], meds: [] }));
/* Formularz leku. Dla osoby spoza domu (spaceId) pracuje na kopii danych jej domu i zapisuje je tam bezpośrednio. */
/* Leki to dane o zdrowiu (RODO art. 9): przed dodaniem pierwszego leku prosimy o wyraźną zgodę (zapamiętana na tym telefonie do usunięcia konta). */
const HEALTH_KEY = 'misja-dom-health-consent';
const hasHealthConsent = () => { try { return Boolean(localStorage.getItem(HEALTH_KEY)); } catch (e) { return false; } };
function healthConsentDialog(next) {
  openDialog(T('Zgoda na dane o lekach'),
    h('p', {}, T('Leki to dane o zdrowiu. Zapisujemy je w chmurze razem z resztą danych domu, żeby przypominać o lekach i wysyłać alarmy opiekunowi. Widzą je tylko rodzice i osoba, której dotyczą.')),
    h('p', { class: 'sub' }, T('Dodając leki, potwierdzasz, że osoba, której dotyczą, albo jej opiekun wyraża na to zgodę. Zgodę możesz cofnąć, usuwając leki albo konto.')),
    h('div', { class: 'actions' }, cancelBtn(),
      h('button', { class: 'btn', onclick: () => { try { localStorage.setItem(HEALTH_KEY, String(Date.now())); } catch (e) { /* nic */ } closeDialog(); next(); } }, T('Zgadzam się'))));
}
function medForm(med, preset, spaceId) {
  if (!med && !hasHealthConsent()) return healthConsentDialog(() => medForm(med, preset, spaceId));
  const S0 = spaceId ? cloneRemote(spaceId) : state;
  if (med && spaceId) med = S0.meds.find((x) => x.id === med.id) || med;
  const byChild = (a, b) => (a.role === 'child' ? 0 : 1) - (b.role === 'child' ? 0 : 1);
  // lek może mieć dowolny domownik (dzieci i seniorzy pierwsi); przy nowym leku także osoba spoza domu
  const people = [...S0.members].sort(byChild).map((m) => ({ value: m.id, label: m.name }));
  if (!med) {
    for (const p of outsidePeople()) people.push({ value: `sp:${p.spaceId}:${p.member.id}`, label: `${p.member.name} (${T('poza domem')})` });
  }
  if (!people.length) return notice(T('Brak podopiecznego'), T('Najpierw dodaj osobę, która bierze leki (Ustawienia → Osoby).'));
  const existing = med ? S0.tasks.filter((t) => t.medId === med.id) : [];
  const first = existing[0];
  const repeat = first && first.repeat === 'days' ? 'days' : 'daily';   // starsze leki "w wybrane dni" zachowują swoje dni
  const days = new Set(first && first.days.length ? first.days : ALL_DAYS);
  // "Na stałe": tak = lek bez końca; nie = kuracja: dziś i kolejne dni dokładane plusem
  let permanent = !(first && first.endDate);
  const today0 = startOfDay(new Date());
  let courseDays = first && first.endDate ? Math.max(1, Math.round((new Date(first.endDate + 'T00:00') - today0) / 864e5) + 1) : 1;
  const times = existing.length ? [...new Set(existing.map((t) => t.time))].sort() : ['08:00'];
  const name = h('input', { type: 'text', id: 'md-name', value: med ? med.name : '', maxlength: 40, required: true, placeholder: T('np. Metformina') });
  const dose = h('input', { type: 'text', id: 'md-dose', value: med ? med.dose : '', maxlength: 30, placeholder: T('np. 5 ml lub 500 mg') });
  const note = h('input', { type: 'text', id: 'md-note', value: med ? med.note : '', maxlength: 60, placeholder: T('np. z posiłkiem') });
  const who_ = h('select', { id: 'md-who' }, people.map((p) => h('option', { value: p.value, selected: p.value === (first ? first.assignee : (preset && preset.assignee) || people[0].value) }, p.label)));
  const perDose = h('input', { type: 'number', id: 'md-per', min: 0.25, max: 20, step: 0.25, inputmode: 'decimal', value: med ? med.perDose : 1 });
  const stock = h('input', { type: 'number', id: 'md-stock', min: 0, max: 9999, step: 1, inputmode: 'decimal', value: med && med.stock != null ? med.stock : '', placeholder: T('puste = nie liczymy') });
  const low = h('input', { type: 'number', id: 'md-low', min: 1, max: 60, step: 1, inputmode: 'numeric', value: med ? med.lowDays : 5 });
  const timeBox = h('div', { class: 'school-rows' });
  const permBox = h('div', { class: 'chips', role: 'group', 'aria-label': T('Na stałe') });
  const courseBox = h('div', { class: 'chips', role: 'group', 'aria-label': T('Dni kuracji') });
  const courseWrap = h('div', {}, h('label', {}, T('Jak długo? Dodawaj kolejne dni')), courseBox);
  const err = h('p', { class: 'sub hint warn', hidden: true });
  function draw() {
    timeBox.replaceChildren(...times.map((tm, i) => h('div', { class: 'school-row' },
      h('input', { type: 'time', value: tm, required: true, 'aria-label': T('Godzina {n}', { n: i + 1 }), oninput: (e) => { times[i] = e.target.value; } }),
      times.length > 1 && h('button', { type: 'button', class: 'btn ghost small', 'aria-label': T('Usuń godzinę'), onclick: () => { times.splice(i, 1); draw(); } }, '✕'))));
    permBox.replaceChildren(...[[true, T('Tak')], [false, T('Nie')]].map(([v, l]) => h('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(permanent === v), onclick: () => { permanent = v; draw(); },
    }, l)));
    courseWrap.hidden = permanent;
    courseBox.replaceChildren(
      ...Array.from({ length: courseDays }, (_, i) => h('span', { class: 'chip small', 'aria-pressed': 'true' },
        i === 0 ? T('Dziś') : i === 1 ? T('Jutro') : dayShortText(addDays(today0, i)))),
      h('button', { type: 'button', class: 'chip small', onclick: () => { if (courseDays < 60) courseDays++; draw(); } }, T('+ Dodaj dzień')),
      ...(courseDays > 1 ? [h('button', { type: 'button', class: 'chip small', onclick: () => { courseDays--; draw(); } }, T('− Usuń dzień'))] : []));
  }
  draw();
  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      const nm = name.value.trim();
      const tms = [...new Set(times.filter(Boolean))].sort();
      if (!nm) return;
      if (!tms.length) { err.textContent = T('Dodaj przynajmniej jedną godzinę.'); err.hidden = false; return; }
      const endDate = permanent ? '' : dayKey(addDays(today0, courseDays - 1));
      // gdzie zapisujemy: w tym domu albo w domu osoby spoza domu (wybranej na liście przy nowym locie)
      const pick = who_.value.startsWith('sp:') ? who_.value.split(':') : null;
      const target = med ? spaceId : (pick ? pick[1] : '');
      const assignee = pick ? pick[2] : who_.value;
      const S = med ? S0 : (target ? cloneRemote(target) : state);
      const id = med ? med.id : uid();
      const m = med || { id };
      Object.assign(m, {
        name: nm, dose: dose.value.trim(), note: note.value.trim(),
        perDose: Math.max(0.25, parseFloat(perDose.value) || 1),
        stock: stock.value === '' ? null : Math.max(0, parseFloat(stock.value) || 0),
        lowDays: Math.max(1, parseInt(low.value, 10) || 5),
      });
      if (!med) S.meds.push(m);
      const title = m.dose ? `${m.name} ${m.dose}` : m.name;
      const keep = new Set(), kept = [];
      const author = target ? Cloud.memberOf(target) : meId();
      for (const tm of tms) {
        let t = existing.find((x) => x.time === tm && !keep.has(x.id));
        const data = {
          title, weight: 1, repeat, time: tm, days: repeat === 'days' ? [...days].sort() : [], date: '', assignee,
          skips: [], endDate, medId: id, status: 'active', proposedBy: '', createdBy: t && t.createdBy ? t.createdBy : author,
        };
        if (t) Object.assign(t, data); else { t = { id: uid(), ...data, created: Date.now() }; S.tasks.push(t); }
        keep.add(t.id); kept.push(t);
      }
      const dropped = S.tasks.filter((x) => x.medId === id && !keep.has(x.id)).map((x) => x.id);
      S.tasks = S.tasks.filter((x) => x.medId !== id || keep.has(x.id));
      if (!target) { save(); closeDialog(); render(); return; }
      // osoba spoza domu: zapis bezpośrednio do jej domu
      Cloud.writeRemote(Cloud.householdOf(target), { meds: [m], tasks: kept, delTasks: dropped })
        .then(() => { remote[target] = { data: S, at: Date.now() }; closeDialog(); render(); refreshRemote(true); })
        .catch((err) => notice(T('Nie udało się'), friendlyError(err)));
    },
  },
    h('label', { for: 'md-name' }, T('Nazwa leku')), name,
    h('label', { for: 'md-dose' }, T('Dawka (porcja)')), dose,
    h('label', { for: 'md-note' }, T('Uwaga')), note,
    h('label', { for: 'md-who' }, T('Dla kogo?')), who_,
    h('label', {}, T('Na stałe?')), permBox, courseWrap,
    h('label', {}, T('O jakich godzinach?')), timeBox,
    h('button', { type: 'button', class: 'btn ghost small', onclick: () => { times.push('12:00'); draw(); } }, T('+ Dodaj godzinę')),
    h('label', { for: 'md-per' }, T('Ile porcji na raz?')), perDose,
    h('label', { for: 'md-stock' }, T('Zapas (liczba porcji)')), stock,
    h('label', { for: 'md-low' }, T('Ostrzegaj, gdy starczy na tyle dni lub mniej')), low,
    err,
    h('div', { class: 'actions' },
      med && h('button', { type: 'button', class: 'btn danger', onclick: () => confirmDelete(T('Usunąć lek „{name}” wraz z godzinami?', { name: med.name }), () => {
        if (spaceId) {   // osoba spoza domu: usuwamy w jej domu
          const ids = S0.tasks.filter((x) => x.medId === med.id).map((x) => x.id);
          Cloud.writeRemote(Cloud.householdOf(spaceId), { delTasks: ids, delMeds: [med.id] })
            .then(() => { S0.tasks = S0.tasks.filter((x) => x.medId !== med.id); S0.meds = S0.meds.filter((x) => x.id !== med.id); remote[spaceId] = { data: S0, at: Date.now() }; render(); refreshRemote(true); })
            .catch((err) => notice(T('Nie udało się'), friendlyError(err)));
          return;
        }
        state.tasks = state.tasks.filter((x) => x.medId !== med.id);
        state.meds = state.meds.filter((x) => x.id !== med.id);
        save(); render();
      }) }, T('Usuń')),
      h('span', { class: 'spacer' }), cancelBtn(), h('button', { type: 'submit', class: 'btn' }, T('Zapisz'))));
  openDialog(med ? T('Edytuj lek') : T('Nowy lek'), form);
  name.focus();
}
function refillDialog(m, spaceId) {
  const n = h('input', { type: 'number', id: 'rf-n', min: 1, max: 9999, step: 1, inputmode: 'numeric', value: 30 });
  openDialog(T('Uzupełnij zapas: {name}', { name: m.name }), h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      const add = parseFloat(n.value);
      if (!(add > 0)) return;
      m.stock = (m.stock || 0) + add;
      if (spaceId) {   // osoba spoza domu: zapis do jej domu
        Cloud.writeRemote(Cloud.householdOf(spaceId), { meds: [m] })
          .then(() => { closeDialog(); render(); refreshRemote(true); })
          .catch((err) => notice(T('Nie udało się'), friendlyError(err)));
        return;
      }
      save(); closeDialog(); render();
    },
  }, h('label', { for: 'rf-n' }, T('Ile porcji dokładasz?')), n,
    h('div', { class: 'actions' }, cancelBtn(), h('button', { type: 'submit', class: 'btn' }, T('Dodaj')))));
  n.select();
}
const medPatientId = (m) => (medTasks(m)[0] || {}).assignee || '';
/* Karta leku z zapasem (lista w zakładce Leki i w trybie "Leki: bliska osoba"). */
function medStockCard(m, withWho = true) {
  const days = stockDays(m);
  const lowStock = days != null && days <= (m.lowDays || 5);
  const patient = member(medPatientId(m));
  return h('div', { class: 'card' },
    h('div', { class: 'body' },
      h('div', { class: 'title' }, m.dose ? `${m.name} ${m.dose}` : m.name),
      h('div', { class: 'meta' }, withWho && patient && who(patient),
        m.stock == null ? h('span', {}, T('zapas nie jest liczony'))
          : h('span', {}, T('Zostało porcji: {n}', { n: fmtNum(m.stock) }) + (days != null ? ' · ' + T('starczy na ok. {n} dni', { n: Math.floor(days) }) : '')),
        lowStock && h('span', { class: 'badge bad' }, T('Kończy się')))),
    h('button', { class: 'btn ghost small', onclick: () => refillDialog(m) }, T('Uzupełnij')),
    h('button', { class: 'btn ghost small', onclick: () => medForm(m) }, T('Edytuj')));
}
/* Osoby, które mogą mieć leki: dzieci i seniorzy oraz każdy, komu przypisano jakiś lek. */
function medPeople() {
  const withMeds = new Set(state.tasks.filter((t) => t.medId).map((t) => t.assignee));
  return state.members.filter((m) => m.role === 'child' || withMeds.has(m.id));
}
function personChips() {
  const people = medPeople();
  if (people.length < 2) return null;
  return personTiles(people);
}
/* Mały filtr osoby w kolorach domowników (Plan, Leki w przestrzeni opiekuna). */
function personTiles(people) {
  const av = (id, name, color, label) => avatarBtn({ name, color, label, pressed: (filterMember || null) === id, onclick: () => { filterMember = id; render(); } });
  return h('div', { class: 'avs', role: 'group', 'aria-label': T('Filtr osoby') },
    av(null, T('Wszyscy'), themeColor(), T('Wsz.')),
    people.map((m) => av(m.id, m.name, m.color, initialOf(m.name))));
}
function renderStock() {
  const meds = (state.meds || []).filter((m) => !filterMember || medPatientId(m) === filterMember);
  return h('section', {},
    h('h1', {}, T('Leki')),
    h('p', { class: 'sub' }, T('Leki, godziny i zapasy. Odhaczenie leku zmniejsza zapas, a gdy zaczyna brakować, dostaniesz powiadomienie.')),
    personChips(),
    !meds.length && h('div', { class: 'empty' }, T('Nie dodano jeszcze leków.')),
    meds.map((m) => medStockCard(m)),
    h('button', { class: 'btn', style: 'margin-top:12px', onclick: () => medForm(null, filterMember ? { assignee: filterMember } : null) }, T('+ Dodaj lek')));
}
/* Tryb "Leki: bliska osoba": dzisiejsze leki wszystkich osób z domu, podzielone na osoby (też dzieci z zadań domowych). */
function medRow({ t, done, status }) {
  const m = medOf(t);
  const late = status === 'overdue' || status === 'late';
  return h('div', { class: `card st-${status}` + (done ? ' done' : '') },
    h('div', { class: 'time' }, t.time),
    h('div', { class: 'body' },
      h('div', { class: 'title' }, t.title),
      h('div', { class: 'meta' }, m ? medDetail(m) : null,
        done ? h('span', {}, '✓ ' + fmtTime(done.ts)) : null,
        late ? h('span', { class: 'badge bad' }, T('Spóźnione')) : null)),
    done ? h('button', { class: 'btn ghost small', onclick: () => undo(done) }, T('Cofnij'))
      : h('button', { class: 'btn', onclick: () => complete(t, t.assignee) }, T('Wzięte')));
}
/* Osoby spoza domu: każda ma własną przestrzeń (własny dom w chmurze i kod). Ich leki pobieramy tylko do odczytu;
   do zmian wchodzi się w ich przestrzeń. Do pierwszego pobrania pokazujemy zapamiętany stan z tego telefonu. */
const remote = {};          // spaceId -> { data, at }
let remoteAt = 0;
function careSpaces() { return Spaces.list.filter((s) => s.kind === 'care'); }
function cachedSpaceState(id) {
  try {
    const s = JSON.parse(localStorage.getItem(Spaces.key('po-rowno-v1', id)));
    if (s && Array.isArray(s.members) && Array.isArray(s.tasks)) return { members: s.members, tasks: s.tasks, log: s.log || [], meds: s.meds || [], school: [] };
  } catch (e) { /* brak danych */ }
  return null;
}
async function refreshRemote(force) {
  if (!force && Date.now() - remoteAt < 30000) return;
  remoteAt = Date.now();
  let changed = false;
  for (const sp of careSpaces()) {
    const hid = Cloud.householdOf(sp.id);
    if (!hid) continue;
    try { remote[sp.id] = { data: await Cloud.peek(hid), at: Date.now() }; changed = true; } catch (e) { /* zostaje zapamiętany stan */ }
  }
  if (changed && medsMode && !dlg.open) render();
}
/* Dane osób spoza domu: dla każdej przestrzeni liczymy listę dzisiejszych leków na podstawie jej stanu. */
function outsidePeople() {
  const out = [];
  for (const sp of careSpaces()) {
    const data = (remote[sp.id] && remote[sp.id].data) || cachedSpaceState(sp.id);
    if (!data) continue;
    const saved = state, fm = filterMember;
    state = data; filterMember = null;   // chwilowo liczymy na stanie tamtej przestrzeni
    try {
      const items = itemsOn(new Date()).filter((i) => i.t.medId);
      for (const k of data.members.filter((m) => m.role === 'child')) {
        out.push({
          val: `sp:${sp.id}:${k.id}`, spaceId: sp.id, member: k,
          rows: items.filter((i) => i.t.assignee === k.id).map((i) => ({
            taskId: i.t.id, time: i.t.time, title: i.t.title, status: i.status, done: i.done,
            detail: medOf(i.t) ? medDetail(medOf(i.t)) : '',
          })),
          meds: data.meds.filter((md) => medPatientId(md) === k.id).map((md) => {
            const days = stockDays(md);
            return { raw: md, name: md.dose ? `${md.name} ${md.dose}` : md.name, stock: md.stock, days, low: days != null && days <= (md.lowDays || 5) };
          }),
        });
      }
    } finally { state = saved; filterMember = fm; }
  }
  return out;
}
let medsFilter = null;   // w zakładce "Leki: bliska osoba": id domownika albo 'sp:<przestrzeń>' osoby spoza domu
async function markOutside(spaceId, row, memberId) {
  try {
    await Cloud.logTaken(Cloud.householdOf(spaceId), { id: uid(), taskId: row.taskId, title: row.title, memberId, ts: Date.now(), points: 1 });
    await refreshRemote(true);
  } catch (e) { notice(T('Nie udało się'), friendlyError(e)); }
}
function outsideBlock(p) {
  const code = Cloud.childCodeOf(p.spaceId);
  return h('div', {},
    h('h2', {}, who(p.member), ' ', h('span', { class: 'sub' }, T('poza domem'))),
    p.rows.length ? p.rows.map((r) => h('div', { class: `card st-${r.status}` + (r.done ? ' done' : '') },
      h('div', { class: 'time' }, r.time),
      h('div', { class: 'body' }, h('div', { class: 'title' }, r.title),
        h('div', { class: 'meta' }, r.detail || null, r.done ? h('span', {}, '✓ ' + fmtTime(r.done.ts)) : null,
          (r.status === 'overdue' || r.status === 'late') ? h('span', { class: 'badge bad' }, T('Spóźnione')) : null)),
      r.done ? null : h('button', { class: 'btn', onclick: () => markOutside(p.spaceId, r, p.member.id) }, T('Wzięte'))))
      : h('div', { class: 'empty-day' }, T('Brak leków na dziś')),
    p.meds.map((x) => h('div', { class: 'card' },
      h('div', { class: 'body' },
        h('div', { class: 'title' }, x.name),
        h('div', { class: 'meta' },
          x.stock == null ? h('span', {}, T('zapas nie jest liczony'))
            : h('span', {}, T('Zostało porcji: {n}', { n: fmtNum(x.stock) }) + (x.days != null ? ' · ' + T('starczy na ok. {n} dni', { n: Math.floor(x.days) }) : '')),
          x.low ? h('span', { class: 'badge bad' }, T('Kończy się')) : null)),
      h('button', { class: 'btn ghost small', onclick: () => refillDialog(x.raw, p.spaceId) }, T('Uzupełnij')),
      h('button', { class: 'btn ghost small', onclick: () => medForm(x.raw, null, p.spaceId) }, T('Edytuj')))),
    h('div', { class: 'row wrap', style: 'margin:6px 0 14px' },
      h('button', { class: 'btn ghost small', onclick: () => medForm(null, { assignee: p.val }) }, T('+ Dodaj lek dla: {name}', { name: p.member.name })),
      code ? h('button', { class: 'btn ghost small', onclick: () => childCodeDialog(p.member.name, code) }, T('Kod zaproszenia')) : null,
      h('button', { class: 'btn ghost small', onclick: () => { setMedsMode(false); Spaces.use(p.spaceId); } }, T('Ustawienia osoby'))));
}
function renderMedsMode() {
  refreshRemote(false);                              // w tle: świeże dane osób spoza domu
  const fm = filterMember; filterMember = null;      // zadania wszystkich osób z domu, niezależnie od filtra w "Dziś"
  const today = itemsOn(new Date()).filter((i) => i.t.medId);
  filterMember = fm;
  const inside = medPeople();
  const outside = outsidePeople();
  const medTile = (val, name, color, list, label) => { const x = tileInfo(list); return avatarBtn({ name, color, label, count: x.left, bad: x.bad, pressed: (medsFilter || null) === val,
    aria: T('{name}: zostało {n}', { name, n: x.left }), onclick: () => { medsFilter = val; render(); } }); };
  const chips = (inside.length + outside.length) > 1 ? h('div', { class: 'avs', role: 'group', 'aria-label': T('Filtr osoby') },
    medTile(null, T('Wszyscy'), themeColor(), [...today, ...outside.flatMap((p) => p.rows)], T('Wsz.')),
    inside.map((m) => medTile(m.id, m.name, m.color, today.filter((i) => i.t.assignee === m.id), initialOf(m.name))),
    outside.map((p) => medTile(p.val, p.member.name, p.member.color, p.rows, initialOf(p.member.name)))) : null;
  const showIn = inside.filter((m) => !medsFilter || medsFilter === m.id);
  const showOut = outside.filter((p) => !medsFilter || medsFilter === p.val);
  const total = today.length + outside.reduce((n, p) => n + p.rows.length, 0);
  const taken = today.filter((i) => i.done).length + outside.reduce((n, p) => n + p.rows.filter((r) => r.done).length, 0);
  return h('section', {},
    titleBar(T('Leki'), addTop(T('Dodaj lek'), () => medForm(null, medsFilter ? { assignee: medsFilter } : null))),
    h('p', { class: 'sub' }, T('Leki wszystkich osób na dziś: {done} z {total} wzięte.', { done: taken, total })),
    chips,
    outside.length === 0 && h('div', { class: 'note' }, T('Dodaj osobę spoza domu (np. mamę): dostanie kod zaproszenia, a jej leki zobaczysz tutaj.') + ' ',
      h('button', { class: 'btn small', onclick: () => Spaces.add('care') }, T('+ Dodaj osobę spoza domu'))),
    showIn.length > 0 && h('h2', { style: 'margin-top:18px' }, T('W domu')),
    showIn.map((m) => {
      const rows = today.filter((i) => i.t.assignee === m.id);
      const meds = (state.meds || []).filter((x) => medPatientId(x) === m.id);
      return h('div', {},
        h('h2', {}, who(m), ' ', h('span', { class: 'sub' }, roleLabel(m))),
        rows.length ? rows.map(medRow) : h('div', { class: 'empty-day' }, T('Brak leków na dziś')),
        meds.map((x) => medStockCard(x, false)),
        h('button', { class: 'btn ghost small', style: 'margin:6px 0 14px', onclick: () => medForm(null, { assignee: m.id }) }, T('+ Dodaj lek dla: {name}', { name: m.name })));
    }),
    showOut.length > 0 && h('h2', { style: 'margin-top:18px' }, T('Poza domem')),
    showOut.map(outsideBlock),
    h('button', { class: 'btn', style: 'margin:18px 0 6px', onclick: () => Spaces.add('care') }, T('+ Dodaj osobę spoza domu')),
    h('p', { class: 'sub' }, T('Każda osoba spoza domu ma własny kod zaproszenia i widzi tylko swoje leki.')),
  );
}
/* Duży ekran podopiecznego: aktualny lek, jeden przycisk "Wziąłem", następny lek. */
function renderPatient() {
  const me = meId();
  const now = new Date();
  const dateText = now.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + hhmmOf(now);
  const foot = [h('div', { class: 'patient-foot' }, pushSection(), langSection(), infoSection())];
  if (!me) {
    return h('section', { class: 'patient' }, h('h1', {}, T('Kim jesteś?')), h('p', { class: 'sub' }, T('Wybierz swoje imię, żeby widzieć swoje leki.')),
      h('button', { class: 'patient-take', onclick: chooseMeDialog }, T('Wybierz, kim jesteś')), ...foot);
  }
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const items = todayItems(now).filter((i) => i.t.medId && i.t.assignee === me);
  const todo = items.filter((i) => !i.done), taken = items.filter((i) => i.done);
  const due = todo.filter((i) => toMin(i.t.time) <= nowMin + 15);
  const cur = due[0] || null;
  const next = todo.find((i) => !due.includes(i)) || null;
  const late = cur && nowMin - toMin(cur.t.time) > 10;
  const medCard = cur && (() => {
    const m = medOf(cur.t);
    return h('div', {},
      h('div', { class: 'patient-card' + (late ? ' late' : '') },
        h('div', { class: 'patient-lead' }, late ? T('Ten lek jest spóźniony') : T('Teraz pora na lek')),
        h('div', { class: 'patient-name' }, cur.t.title),
        m && h('div', { class: 'patient-detail' }, medDetail(m)),
        h('div', { class: 'patient-time' }, cur.t.time)),
      h('button', { class: 'patient-take', onclick: () => complete(cur.t, me) }, T('Wziąłem')),
      due.length > 1 && h('p', { class: 'sub' }, T('Potem: jeszcze {n} do wzięcia.', { n: due.length - 1 })));
  })();
  return h('section', { class: 'patient' },
    h('p', { class: 'sub' }, dateText),
    medCard || h('div', { class: 'patient-card calm' },
      h('div', { class: 'patient-lead' }, T('Na razie nic do wzięcia')),
      h('div', { class: 'patient-detail' }, next ? T('Następny lek: {time}, {title}', { time: next.t.time, title: next.t.title }) : T('Na dziś to wszystko.'))),
    medCard && next && h('div', { class: 'patient-next' }, T('Następny lek: {time}, {title}', { time: next.t.time, title: next.t.title })),
    taken.length > 0 && h('h2', {}, T('Dziś wzięte')),
    taken.length > 0 && h('ul', { class: 'log' }, taken.map((i) => h('li', {}, h('span', {}, '✓ ' + i.t.time + ' · ' + i.t.title), h('time', {}, fmtTime(i.done.ts))))),
    ...foot);
}
/* "Anuluj" w pustej, dodatkowej przestrzeni: usuwa ją i wraca do pierwszej. */
function cancelSpaceButton() {
  if (Spaces.active === 'main') return null;
  return h('div', { class: 'sub', style: 'margin-top:16px' },
    h('button', { class: 'btn ghost small', onclick: () => Spaces.removeActive() }, T('Anuluj i wróć')));
}
/* Przełącznik przestrzeni (Dom | Mama: leki) u góry ekranu. */
function setMode(m) {   // m: '' (dom), 'meds', 'lists' albo 'notes'
  medsMode = m === 'meds'; listsMode = m === 'lists'; notesMode = m === 'notes';
  try { if (m) localStorage.setItem('po-rowno-mode', m); else localStorage.removeItem('po-rowno-mode'); } catch (e) { /* nic */ }
}
const setMedsMode = (on) => setMode(on ? 'meds' : '');
/* Zakładki u góry: "Dom" (cały dom) i "Leki: bliska osoba" (leki wszystkich osób z tego samego domu, z podziałem na osoby).
   Dawne, osobne przestrzenie z lekami (jeśli ktoś je założył) zostają jako dodatkowe zakładki. */
function spaceSwitcher() {
  if (Cloud.connected && !isParent()) return null;   // dzieci i seniorzy nie widzą przełącznika
  const fam = Spaces.list.filter((x) => x.kind !== 'care');
  const onFamily = Spaces.kind !== 'care';
  const toFamily = (id, mode) => { setMode(mode); if (id === Spaces.active) render(); else Spaces.use(id); };
  const first = (fam.find((x) => x.id === Spaces.active) || fam[0]).id;
  if (onFamily && fam.length <= 1) return null;   // jeden dom: Listy i Leki są na dolnej listwie
  return h('div', { class: 'seg spaces', role: 'group', 'aria-label': T('Przestrzeń') },
    fam.map((s, i) => h('button', { 'aria-pressed': String(onFamily && s.id === Spaces.active && !medsMode && !listsMode && !notesMode), onclick: () => toFamily(s.id, '') },
      fam.length > 1 ? `${T('Dom')} ${i + 1}` : T('Dom'))),
    // wspólne listy (zakupy itp.) domu
    h('button', { 'aria-pressed': String(onFamily && listsMode), onclick: () => toFamily(first, 'lists') }, T('Listy')),
    h('button', { 'aria-pressed': String(onFamily && notesMode), onclick: () => toFamily(first, 'notes') }, T('Notatki')),
    // jedna zakładka na leki: domownicy i osoby spoza domu (te mają własne przestrzenie, do których wchodzi się z tej zakładki)
    h('button', { 'aria-pressed': String(!onFamily || medsMode), onclick: () => toFamily(first, 'meds') }, T('Leki')));
}
function spacesSection() {
  if (!isParent() || Spaces.active === 'main') return null;
  return [h('h2', {}, T('Ta przestrzeń')),
    Spaces.active !== 'main' && h('div', { class: 'row wrap', style: 'margin-top:10px' },
      h('button', { class: 'btn danger', onclick: () => confirmDelete(
        T('Ta przestrzeń zniknie z tego telefonu. Dane w chmurze zostają, a dołączyć możesz ponownie kodem.'),
        () => { Push.disable().catch(() => {}).finally(() => Cloud.leave().finally(() => Spaces.removeActive())); }, T('Tak, usuń przestrzeń')) }, T('Usuń tę przestrzeń z telefonu')))];
}
/* Okno z kodem dla podopiecznego (pokazuje się po założeniu przestrzeni "Leki"). */
function childCodeDialog(name, code) {
  openDialog(T('Kod dla: {name}', { name }),
    h('p', {}, T('Na telefonie osoby, która bierze leki: otwórz aplikację z ikony, dotknij „Mam kod zaproszenia”, wpisz ten kod i wybierz swoje imię.')),
    h('div', { class: 'card' }, h('div', { class: 'body' }, h('div', { class: 'code' }, code)),
      h('button', { class: 'btn ghost small', onclick: () => copyText(code) }, T('Kopiuj'))),
    h('p', { class: 'sub' }, T('Kod znajdziesz też później w Ustawieniach. Nie wysyłaj go nikomu poza tą osobą.')),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: closeDialog }, 'OK')));
}
/* Pierwsze uruchomienie przestrzeni "Leki": opiekun i podopieczny. */
function renderCareSetup() {
  const me = h('input', { type: 'text', id: 'cs-me', maxlength: 24, placeholder: T('Twoje imię'), autocomplete: 'off' });
  const pat = h('input', { type: 'text', id: 'cs-pat', maxlength: 24, placeholder: T('np. Mama'), autocomplete: 'off' });
  const go = () => {
    const a = me.value.trim(), b = pat.value.trim();
    if (!a || !b) return notice(T('Uzupełnij imiona'), T('Wpisz swoje imię i imię osoby, której przypominamy o lekach.'));
    state.members = [{ id: uid(), name: a, role: 'parent', color: COLORS[0] }, { id: uid(), name: b, role: 'child', color: COLORS[1], simple: true }];
    Spaces.setName(b);
    save(); render();
    if (Cloud.configured) {
      withBusy(T('Tworzenie…'), async () => { await Cloud.create(); await Cloud.claim(state.members[0].id); })
        .then((ok) => { if (ok && Cloud.childCode) childCodeDialog(b, Cloud.childCode); });   // od razu pokaż kod dla podopiecznego
    }
  };
  return h('section', {},
    spaceSwitcher(), langPicker(),
    h('h1', {}, T('Leki dla bliskiej osoby')),
    h('p', { class: 'sub' }, T('Ty ustawiasz leki i godziny, a ona dostaje przypomnienie i jednym dotknięciem potwierdza, że wzięła lek. Jeśli nie potwierdzi, dostaniesz powiadomienie.')),
    h('form', { onsubmit: (e) => { e.preventDefault(); go(); } },
      h('label', { for: 'cs-me' }, T('Twoje imię (opiekun)')), me,
      h('label', { for: 'cs-pat' }, T('Imię osoby, która bierze leki')), pat,
      h('button', { type: 'submit', class: 'btn', style: 'margin-top:14px' }, T('Zaczynamy'))),
    Cloud.configured && h('div', { class: 'sub', style: 'margin-top:24px' },
      T('Opiekun już założył leki dla Ciebie?'), ' ',
      h('button', { class: 'btn ghost small', onclick: joinDialog }, T('Mam kod zaproszenia'))),
    loginHint(),
    cancelSpaceButton());
}

function nextColor() {
  const used = new Set(state.members.map((m) => m.color));
  return COLORS.find((c) => !used.has(c)) || COLORS[state.members.length % COLORS.length];
}

/* ---------- wspólny dom (chmura) ---------- */
const STATUS_TEXT = {
  online: T('Zsynchronizowano'), syncing: T('Synchronizacja…'),
  offline: T('Brak internetu. Zmiany wyślą się później.'), error: T('Błąd synchronizacji'), noaccess: T('Utracono dostęp do domu'),
};
function friendlyError(e) {
  const m = (e && e.message) || '';
  if (/anonymous/i.test(m)) return T('W Supabase włącz „Allow anonymous sign-ins” (Authentication → Sign In / Providers).');
  if (/kod|profil|dostęp|rodzic/i.test(m)) return T(m);
  if (/fetch|network|sdk/i.test(m)) return T('Brak połączenia z internetem lub z Supabase.');
  return m ? T(m) : T('Nieznany błąd.');
}
async function withBusy(label, fn) {
  openDialog(label, h('p', { class: 'sub' }, T('Chwileczkę…')));
  try { await fn(); closeDialog(); render(); return true; } catch (e) { notice(T('Nie udało się'), friendlyError(e)); return false; }
}
function copyText(text) {
  const done = () => notice(T('Skopiowano'), T('Kod jest w schowku.'));
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, () => notice(T('Kod'), text)); else notice(T('Kod'), text);
}
function chooseMeDialog() {
  const cands = state.members.filter((m) => Cloud.role !== 'child' || m.role === 'child');
  if (!cands.length) {
    return notice(T('Brak profili'), Cloud.role === 'child'
      ? T('Poproś rodzica, żeby dodał Twoje imię w Ustawieniach.') : T('Najpierw dodaj domowników.'));
  }
  const chips = cands.map((m) => h('button', {
    type: 'button', class: 'chip' + (m.id === Cloud.me ? ' sug' : ''),
    onclick: () => { closeDialog(); withBusy(T('Zapisywanie…'), () => Cloud.claim(m.id)); },
  }, who(m), ' · ', roleLabel(m)));
  openDialog(T('Kim jesteś na tym urządzeniu?'), h('p', { class: 'sub' }, T('Dzięki temu zadania odhaczysz jako ta osoba.')),
    h('div', { class: 'chips' }, chips), h('div', { class: 'actions' }, cancelBtn()));
}
function joinDialog() {
  const input = h('input', { type: 'text', id: 'j-code', maxlength: 12, autocomplete: 'off', autocapitalize: 'characters', placeholder: T('np. K7M2QX9A'), required: true });
  openDialog(T('Dołącz do wspólnego domu'), h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      const code = input.value.trim();
      if (!code) return;
      const go = async () => {
        const ok = await withBusy(T('Dołączanie…'), () => Cloud.join(code));
        if (ok && Cloud.kind !== Spaces.kind) { Spaces.setKind(Cloud.kind); location.reload(); return; }   // kod z innej przestrzeni (np. leki)
        if (ok && !Cloud.me) chooseMeDialog();
      };
      if (state.members.length > 0) {
        confirmDelete(T('Dane z tego urządzenia zostaną zastąpione danymi wspólnego domu.'), go, T('Tak, dołącz'));
      } else go();
    },
  },
    h('label', { for: 'j-code' }, T('Kod zaproszenia (od rodzica)')), input,
    h('div', { class: 'actions' }, cancelBtn(), h('button', { type: 'submit', class: 'btn' }, T('Dołącz')))));
  input.focus();
}
function codeCard(label, code, which) {
  return h('div', { class: 'card' },
    h('div', { class: 'body' }, h('div', { class: 'sub' }, label), h('div', { class: 'code' }, code)),
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn ghost small', onclick: () => copyText(code) }, T('Kopiuj')),
      which && h('button', { class: 'btn ghost small', onclick: () => confirmDelete(
        T('Stary kod przestanie działać dla nowych osób. Osoby, które już są w domu, zostają i nic nie muszą robić.'),
        () => withBusy(T('Zmiana kodu…'), () => Cloud.regenCode(which)), T('Tak, zmień kod')) }, T('Nowy kod'))));
}
/* Lista urządzeń (kont) w domu: rodzic odbiera dostęp tym, które nie powinny go mieć albo nie są już używane. */
async function devicesDialog() {
  openDialog(T('Urządzenia w domu'), h('p', { class: 'sub' }, T('Chwileczkę…')));
  let list;
  try { list = await Cloud.people(); } catch (e) { return notice(T('Nie udało się'), friendlyError(e)); }
  const roleName = (r) => (r === 'parent' ? T('rodzic') : T('dziecko'));
  const rows = list.map((p) => h('div', { class: 'card' },
    h('div', { class: 'body' },
      h('div', { class: 'title' }, p.memberName || T('Nie wybrano profilu'), p.me ? h('span', { class: 'qty' }, ' · ' + T('to urządzenie')) : null),
      h('div', { class: 'meta' }, [roleName(p.role), p.mail || T('bez e-maila'), p.joined ? new Date(p.joined).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }) : ''].filter(Boolean).join(' · '))),
    !p.me && h('button', { class: 'btn danger small', onclick: () => confirmDelete(
      T('To urządzenie straci dostęp do domu i przestanie dostawać powiadomienia. Dane domu zostają, a dołączyć ponownie można kodem.'),
      async () => { try { await Cloud.removeUser(p.id); } catch (e) { return notice(T('Nie udało się'), friendlyError(e)); } devicesDialog(); }, T('Tak, usuń dostęp')) }, T('Usuń dostęp'))));
  openDialog(T('Urządzenia w domu'),
    h('p', { class: 'sub' }, T('Każdy telefon z aplikacją to osobne urządzenie. Usuń te, których już nie używasz albo które nie powinny mieć dostępu.')),
    ...rows,
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: closeDialog }, T('Zamknij'))));
}
/* ---------- konto z e-mailem (logowanie kodem z wiadomości) ---------- */
let accountInfo = null;   // { email, anonymous } albo null, gdy telefon nie jest połączony z domem
async function refreshAccount() {
  if (!Cloud.configured || !Cloud.connected) { accountInfo = null; return; }
  const a = await Cloud.account();
  if (JSON.stringify(a) !== JSON.stringify(accountInfo)) { accountInfo = a; if (idle()) render(); }
}
function authError(e) {
  const m = ((e && e.message) || '') + ' ' + ((e && e.code) || '');
  if (/already (been )?registered|email_exists|already exists/i.test(m)) return T('Ten adres ma już konto. Zaloguj się nim na ekranie startowym (najpierw odłącz to urządzenie w Ustawieniach).');
  if (/signups? not allowed|user not found|otp_disabled/i.test(m)) return T('Nie ma konta z tym adresem. Najpierw zabezpiecz konto e-mailem na telefonie, na którym masz dom.');
  if (/rate limit|too many|over_email_send_rate_limit|security purposes/i.test(m)) return T('Wysłano za dużo wiadomości. Spróbuj ponownie za chwilę.');
  if (/valid email|email address .* is invalid|unable to validate email/i.test(m)) return T('Nieprawidłowy adres e-mail.');
  if (/expired|invalid|otp|token/i.test(m)) return T('Kod jest nieprawidłowy albo wygasł. Wyślij nowy.');
  if (/sending|smtp|not authorized|confirmation email/i.test(m)) return T('Nie udało się wysłać wiadomości na ten adres. Spróbuj później albo użyj innego adresu.');
  return friendlyError(e);
}
/* mode: 'link' = zabezpiecz obecne konto adresem e-mail; 'login' = zaloguj się na istniejące konto (ekran startowy) */
function emailDialog(mode, email = '') {
  const link = mode !== 'login';
  const err = h('p', { class: 'sub fielderr', role: 'alert' });
  const addr = h('input', { type: 'email', id: 'em-addr', value: email, autocomplete: 'email', autocapitalize: 'off', placeholder: T('np. anna@poczta.pl'), required: true });
  const btn = h('button', { type: 'submit', class: 'btn' }, T('Wyślij kod'));
  openDialog(link ? T('Zabezpiecz konto') : T('Zaloguj się'),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const v = addr.value.trim();
      if (!v) return;
      err.textContent = ''; btn.disabled = true;
      try { await Cloud.emailStart(v, mode); emailCodeDialog(mode, v); } catch (x) { err.textContent = authError(x); btn.disabled = false; }
    } },
    h('p', { class: 'sub' }, link ? T('Wyślemy na ten adres kod z 6 cyframi. Wpiszesz go w następnym kroku. Hasło nie jest potrzebne.') : T('Wyślemy kod na adres, którym zabezpieczono konto. Hasło nie jest potrzebne.')),
    h('label', { for: 'em-addr' }, T('Adres e-mail')), addr, err,
    h('div', { class: 'actions' }, cancelBtn(), btn)));
  addr.focus();
}
function emailCodeDialog(mode, email) {
  const link = mode !== 'login';
  const err = h('p', { class: 'sub fielderr', role: 'alert' });
  const code = h('input', { type: 'text', id: 'em-code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 10, placeholder: '123456', required: true, style: 'font-size:1.4rem;letter-spacing:.18em;text-align:center' });
  const btn = h('button', { type: 'submit', class: 'btn' }, T('Potwierdź'));
  openDialog(T('Wpisz kod z e-maila'),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      const c = code.value.replace(/\s+/g, '');
      if (c.length < 6) { err.textContent = T('Kod ma co najmniej 6 cyfr.'); return; }
      err.textContent = ''; btn.disabled = true;
      try { await Cloud.emailVerify(email, c, mode); } catch (x) { err.textContent = authError(x); btn.disabled = false; return; }
      if (link) {
        closeDialog(); await refreshAccount();
        notice(T('Konto zabezpieczone'), T('Adres {email} jest teraz przypisany do tego konta. Na nowym telefonie zalogujesz się nim kodem z e-maila.', { email }));
      } else finishLogin();
    } },
    h('p', { class: 'sub' }, T('Kod wysłaliśmy na adres {email}. Jeśli go nie widzisz, sprawdź folder ze spamem.', { email })),
    h('label', { for: 'em-code' }, T('Kod z wiadomości')), code, err,
    h('div', { class: 'row wrap', style: 'margin-top:8px' },
      h('button', { type: 'button', class: 'btn ghost small', onclick: async () => {
        err.textContent = '';
        try { await Cloud.emailStart(email, mode); err.textContent = T('Wysłano nowy kod.'); } catch (x) { err.textContent = authError(x); }
      } }, T('Wyślij ponownie')),
      h('button', { type: 'button', class: 'btn ghost small', onclick: () => emailDialog(mode, email) }, T('Zmień adres'))),
    h('div', { class: 'actions' }, cancelBtn(), btn)));
  code.focus();
}
/* Po zalogowaniu na nowym telefonie: odtwarza domy przypisane do konta i przeładowuje aplikację. */
async function finishLogin() {
  openDialog(T('Szukam Twoich domów…'), h('p', { class: 'sub' }, T('Chwileczkę…')));
  try {
    const homes = await Cloud.restoreHomes();
    if (!homes.length) return notice(T('Brak domów'), T('Do tego konta nie przypisano jeszcze żadnego domu. Załóż dom albo dołącz kodem zaproszenia.'));
    const n = Cloud.attachHomes(homes);
    if (!n) return notice(T('Zalogowano'), T('Wszystkie Twoje domy są już na tym telefonie.'));
    location.reload();
  } catch (e) { notice(T('Nie udało się'), friendlyError(e)); }
}
/* Usunięcie całego domu dla wszystkich (rodzic): dwa potwierdzenia. */
function deleteHomeFlow() {
  confirmDelete(T('Dom zostanie usunięty dla WSZYSTKICH: domownicy, zadania, historia, leki, listy i notatki znikną bezpowrotnie, a wszystkie telefony stracą dostęp.'), () => {
    confirmDelete(T('Ostatnie pytanie: usunąć ten dom na zawsze? Tego nie da się cofnąć.'), async () => {
      try { await Push.disable(); } catch (e) { /* nic */ }
      const ok = await withBusy(T('Usuwanie domu…'), () => Cloud.deleteHome());
      if (!ok) return;
      await Cloud.leave();
      state = { members: [], tasks: [], log: [], school: [], meds: [], lists: [], listItems: [], notes: [] }; save(); tab = 'tasks';
      if (Spaces.active !== 'main') Spaces.removeActive(); else render();
    }, T('Tak, usuń dom na zawsze'));
  }, T('Dalej'));
}
/* Usunięcie konta: odłącza od wszystkich domów, kasuje konto i dane z tego telefonu. */
function deleteAccountFlow() {
  confirmDelete(T('Konto zostanie usunięte, a ten telefon odłączony od wszystkich Twoich domów. Domy, w których są jeszcze inne osoby, zostają. Domy, w których jesteś sam, zostaną usunięte razem z danymi. Tego nie da się cofnąć.'), () => confirmDelete(T('Ostatnie pytanie: usunąć konto na zawsze? Tego nie da się cofnąć.'), () => {
    const run = async (homes) => {
      openDialog(T('Usuwanie konta…'), h('p', { class: 'sub' }, T('Chwileczkę…')));
      try { await Push.disable(); } catch (e) { /* nic */ }
      try { await Cloud.deleteAccount(homes); } catch (e) {
        if (!homes && /jedynym rodzicem/i.test((e && e.message) || '')) {
          return confirmDelete(T('Jesteś jedynym rodzicem w domu, w którym są jeszcze inne osoby. Usunięcie konta usunie ten dom dla wszystkich. Usunąć też dom?'), () => run(true), T('Tak, usuń konto i dom'));
        }
        return notice(T('Nie udało się'), friendlyError(e));
      }
      location.reload();
    };
    run(false);
  }, T('Tak, usuń konto na zawsze')), T('Dalej'));
}
function accountSection() {
  if (!Cloud.configured || !Cloud.connected || !accountInfo) return null;
  if (accountInfo.anonymous) {
    return [h('h2', {}, T('Konto')),
      h('p', { class: 'sub' }, T('To konto nie ma adresu e-mail. Jeśli zmienisz telefon albo skasujesz dane aplikacji, dom trzeba będzie dołączać od nowa kodem.')),
      h('button', { class: 'btn', onclick: () => emailDialog('link') }, T('Zabezpiecz konto e-mailem'))];
  }
  return [h('h2', {}, T('Konto')),
    h('div', { class: 'card' }, h('div', { class: 'body' }, h('div', { class: 'sub' }, T('Zalogowano jako')), h('div', { class: 'title' }, accountInfo.email))),
    h('p', { class: 'sub' }, T('Na nowym telefonie wystarczy zalogować się tym adresem: dostaniesz kod w wiadomości e-mail.'))];
}
const ACC_HINT_KEY = 'misja-dom-acc-hint';
function accountBanner() {
  if (!accountInfo || !accountInfo.anonymous || !isParent() || CARE) return null;
  let at = 0; try { at = Number(localStorage.getItem(ACC_HINT_KEY)) || 0; } catch (e) { /* nic */ }
  if (Date.now() - at < 7 * 864e5) return null;
  return h('div', { class: 'note' }, h('b', {}, T('Zabezpiecz swoje konto')), ' ', T('adresem e-mail: odzyskasz dom po zmianie telefonu.'), ' ',
    h('button', { class: 'btn small', onclick: () => emailDialog('link') }, T('Zabezpiecz')), ' ',
    h('button', { class: 'btn ghost small', onclick: () => { try { localStorage.setItem(ACC_HINT_KEY, String(Date.now())); } catch (e) { /* nic */ } render(); } }, T('Później')));
}
function loginHint() {
  return Cloud.configured && h('div', { class: 'sub', style: 'margin-top:10px' },
    T('Masz już konto?'), ' ', h('button', { class: 'btn ghost small', onclick: () => emailDialog('login') }, T('Zaloguj się e-mailem')));
}
function cloudSection() {
  const title = h('h2', {}, CARE ? T('Połączenie z telefonem podopiecznego') : T('Wspólny dom'));
  if (!Cloud.configured) {
    return [title, h('p', { class: 'sub' }, T('Synchronizacja między telefonami nie jest jeszcze skonfigurowana (instrukcja w folderze po-rowno-setup).'))];
  }
  if (!Cloud.connected) {
    return [title,
      h('p', { class: 'sub' }, CARE ? T('Połącz telefony, żeby podopieczny dostawał przypomnienia, a Ty alarmy, gdy lek nie zostanie wzięty.') : T('Połącz telefony domowników, żeby wszyscy widzieli ten sam plan dnia.')),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn', onclick: async () => {
          const ok = await withBusy(T('Tworzenie domu…'), () => Cloud.create());
          if (ok && !Cloud.me) chooseMeDialog();
        } }, CARE ? T('Połącz telefony') : T('Utwórz wspólny dom')),
        h('button', { class: 'btn ghost', onclick: joinDialog }, T('Dołącz kodem')))];
  }
  const st = Cloud.status;
  const meM = member(Cloud.me);
  return [title,
    h('div', { class: 'card' },
      h('div', { class: 'body' },
        h('div', { class: 'sub' }, T('To urządzenie ({role})', { role: ROLES[Cloud.role].toLowerCase() })),
        h('div', { class: 'title' }, meM ? who(meM) : T('Nie wybrano profilu')),
        h('div', { class: 'meta' }, STATUS_TEXT[st] || '', st === 'error' && Cloud.lastError ? ` (${Cloud.lastError})` : '')),
      h('button', { class: 'btn ghost small', onclick: chooseMeDialog }, meM ? T('Zmień') : T('Wybierz'))),
    isParent() && Cloud.code && codeCard(CARE ? T('Kod dla opiekunów') : T('Kod dla rodziców'), Cloud.code, 'parent'),
    isParent() && Cloud.childCode && codeCard(CARE ? T('Kod dla podopiecznego (widzi tylko swoje leki)') : T('Kod dla dzieci (widzą tylko swoje zadania)'), Cloud.childCode, 'child'),
    isParent() && h('button', { class: 'btn ghost', onclick: devicesDialog }, T('Urządzenia w domu')),
    h('div', { class: 'row wrap' },
      (st === 'error' || st === 'offline') && h('button', { class: 'btn ghost', onclick: () => Cloud.retry() }, T('Spróbuj ponownie')),
      st === 'noaccess' && h('button', { class: 'btn ghost', onclick: joinDialog }, T('Dołącz kodem')),
      h('button', { class: 'btn danger', onclick: () => confirmDelete(
        T('To urządzenie przestanie się synchronizować i dostawać powiadomienia. Dane zostaną tu jako kopia lokalna.') + (accountInfo && !accountInfo.anonymous ? ' ' + T('Ten dom zniknie też z Twojego konta (dołączysz ponownie kodem).') : ''),
        () => { Push.disable().finally(() => Cloud.leave()); }, T('Tak, odłącz')) }, T('Odłącz to urządzenie')))];
}

const APP_VERSION = '2026-12-23-e';

/* ---------- wygląd: motyw kolorów, tryb jasny/ciemny, rozmiar tekstu (zapis tylko na tym telefonie) ---------- */
const LOOK_KEY = 'misja-dom-look';
const THEMES = [
  ['forest', T('Leśny'), '#2f6f5e', '#e6efeb', '#f6f5f1'],
  ['sea', T('Morski'), '#2f62b0', '#e3ecfa', '#f4f7fc'],
  ['violet', T('Fioletowy'), '#6a47c4', '#efe8ff', '#f3f0fb'],
  ['sun', T('Słoneczny'), '#b8601f', '#fbeadb', '#fdf6ef'],
  ['misja', T('Misja'), '#4f46e5', '#ede6f8', '#fff7ea'],
];
function getLook() { try { return JSON.parse(localStorage.getItem(LOOK_KEY)) || {}; } catch (e) { return {}; } }
function applyLook() {
  const l = getLook(), el = document.documentElement;
  const set = (k, v) => { if (v) el.dataset[k] = v; else delete el.dataset[k]; };
  set('theme', l.theme && l.theme !== 'forest' ? l.theme : '');
  set('mode', l.mode === 'light' || l.mode === 'dark' ? l.mode : '');
  set('size', l.size === 'l' || l.size === 'xl' ? l.size : '');
  const meta = document.querySelector('meta[name="theme-color"]');
  const th = THEMES.find((t) => t[0] === (l.theme || 'forest'));
  if (meta && th) meta.setAttribute('content', th[2]);
}
function setLook(patch) {
  try { localStorage.setItem(LOOK_KEY, JSON.stringify({ ...getLook(), ...patch })); } catch (e) { /* brak miejsca */ }
  applyLook(); render();
}
function lookSection() {
  const l = getLook();
  const seg = (key, opts, cur) => h('div', { class: 'seg', role: 'group' },
    opts.map(([v, label]) => h('button', { type: 'button', 'aria-pressed': String(cur === v), onclick: () => setLook({ [key]: v }) }, label)));
  return [h('h2', {}, T('Wygląd')),
    h('p', { class: 'sub' }, T('Wygląd zmienia się tylko na tym telefonie.')),
    h('label', {}, T('Tryb')),
    seg('mode', [['auto', T('Auto')], ['light', T('Jasny')], ['dark', T('Ciemny')]], l.mode === 'light' || l.mode === 'dark' ? l.mode : 'auto'),
    h('label', {}, T('Motyw kolorów')),
    h('div', { class: 'themes' }, THEMES.map(([id, name, c1, c2, c3]) =>
      h('button', { type: 'button', class: 'theme', 'aria-pressed': String((l.theme || 'forest') === id), onclick: () => setLook({ theme: id }) },
        h('span', { class: 'sw' }, h('i', { style: `background:${c1}` }), h('i', { style: `background:${c2}` }), h('i', { style: `background:${c3}` })), name))),
    h('label', {}, T('Rozmiar tekstu')),
    seg('size', [['m', T('Normalny')], ['l', T('Większy')], ['xl', T('Największy')]], l.size === 'l' || l.size === 'xl' ? l.size : 'm')];
}
applyLook();

/* Wymusza pobranie najnowszych plików i nowego service workera (przydatne na iPhonie). */
async function refreshApp() {
  openDialog(T('Odświeżanie…'), h('p', { class: 'sub' }, T('Chwileczkę…')));
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== I18N.CACHE).map((k) => caches.delete(k)));
    }
  } catch (e) { /* i tak przeładuj */ }
  location.reload();
}
function infoSection() {
  const sw = h('span', {}, T('sprawdzanie…'));
  if ('caches' in window) {
    caches.keys().then((k) => { sw.textContent = k.length ? k.join(', ') : T('brak'); }).catch(() => { sw.textContent = T('brak danych'); });
  } else sw.textContent = T('brak');
  return [h('h2', {}, T('Informacje')),
    h('p', { class: 'sub' }, T('Wersja aplikacji:'), ' ', APP_VERSION, h('br'), T('Pamięć podręczna (service worker):'), ' ', sw),
    'serviceWorker' in navigator && h('button', { class: 'btn ghost', onclick: refreshApp }, T('Odśwież aplikację'))];
}

/* Wybór języka: zapisuje wybór i przeładowuje aplikację. */
function langPicker() {
  return h('div', { class: 'seg lang', role: 'group', 'aria-label': 'Język / Langue' },
    I18N.LANGS.map(([code, label]) => h('button', {
      type: 'button', 'aria-pressed': String(I18N.lang === code), lang: code,
      onclick: () => { if (I18N.lang !== code) I18N.set(code); },
    }, label)));
}
function langSection() {
  return [h('h2', {}, T('Język')), langPicker()];
}

function pushSection() {
  if (!Cloud.configured || !Cloud.connected || !Push.available) return null;
  const st = Push.state();
  const note = (text) => h('p', { class: 'sub' }, text);
  const out = [h('h2', {}, T('Powiadomienia')), note(CARE
    ? (isParent() ? T('Telefon da znać, gdy lek nie zostanie potwierdzony, i gdy kończy się zapas.') : T('Telefon przypomni Ci o leku o właściwej godzinie.'))
    : T('Telefon da znać o nowym zadaniu i gdy zadanie jest spóźnione.'))];
  if (!Cloud.me) out.push(note(T('Najpierw wybierz swój profil powyżej, żeby powiadomienia trafiały do Ciebie.')));
  if (st === 'install') {
    out.push(note(T('Na iPhonie powiadomienia działają tylko z aplikacji dodanej do ekranu początkowego (Safari → Udostępnij → Dodaj do ekranu początkowego, iOS 16.4 lub nowszy). Otwórz aplikację z ikony i włącz je tam.')));
  } else if (st === 'unsupported') {
    out.push(note(T('Ta przeglądarka nie obsługuje powiadomień push. Na Androidzie użyj Chrome.')));
  } else if (st === 'denied') {
    out.push(note(T('Powiadomienia są zablokowane. Odblokuj je w ustawieniach telefonu (iPhone: Ustawienia → Powiadomienia → Misja Dom; Android: ustawienia aplikacji → Powiadomienia).')));
  } else if (st === 'off') {
    out.push(h('div', { class: 'row wrap' },
      h('button', { class: 'btn', onclick: () => withBusy(T('Włączanie powiadomień…'), () => Push.enable()) }, T('Włącz powiadomienia'))));
  } else {
    out.push(h('div', { class: 'meta' }, T('✓ Powiadomienia włączone na tym urządzeniu')),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn ghost', onclick: () => Push.test().catch((e) => notice(T('Nie udało się'), friendlyError(e))) }, T('Pokaż testowe')),
        h('button', { class: 'btn danger', onclick: () => withBusy(T('Wyłączanie…'), () => Push.disable()) }, T('Wyłącz'))));
  }
  return out;
}

/* ---------- widoki ---------- */
function renderSetup() {
  if (CARE) return renderCareSetup();
  const nameInput = h('input', { type: 'text', id: 's-name', maxlength: 24, placeholder: T('Imię domownika'), autocomplete: 'off' });
  const roleSel = h('select', { id: 's-role', 'aria-label': T('Rola') },
    ROLE_OPTS.map(([v, l]) => h('option', { value: v, selected: v === (draftPeople.length ? 'child' : 'parent') }, l)));
  const add = () => {
    const n = nameInput.value.trim();
    if (!n || draftPeople.length >= COLORS.length) return;
    draftPeople.push({ name: n, ...roleOf(roleSel.value) }); render();
    document.getElementById('s-name').focus();
  };
  const list = h('ul', { class: 'setup-list' }, draftPeople.map((p, i) =>
    h('li', {}, h('span', {}, who({ name: p.name, color: COLORS[i % COLORS.length] }), ' · ', roleLabel(p)),
      h('button', { class: 'btn ghost small', onclick: () => { draftPeople.splice(i, 1); render(); } }, T('Usuń')))));
  const form = h('form', { onsubmit: (e) => { e.preventDefault(); add(); } },
    h('div', { class: 'row' }, nameInput, roleSel, h('button', { type: 'submit', class: 'btn ghost' }, T('Dodaj'))));
  return h('section', {},
    spaceSwitcher(), langPicker(),
    h('h1', {}, T('Misja: Dom')),
    h('p', { class: 'sub' }, T('Plan dnia domu: rodzic układa zadania z godzinami, dzieci widzą swoje. Zacznij od dodania domowników.')),
    form, list,
    h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: draftSample, onchange: (e) => { draftSample = e.target.checked; } }),
      T('Dodaj przykładowe zadania (odkurzanie, zmywarka, koty…)')),
    h('button', {
      class: 'btn', disabled: draftPeople.length === 0,
      onclick: () => {
        state.members = draftPeople.map((p, i) => ({ id: uid(), name: p.name, role: p.role, simple: Boolean(p.simple), color: COLORS[i % COLORS.length] }));
        if (draftSample) {
          state.tasks = SAMPLE_TASKS.map(([title, weight, repeat, time, days]) =>
            ({ id: uid(), title: T(title), weight, repeat, time, days: days || [], date: '', assignee: null }));
        }
        draftPeople = []; save(); render();
      },
    }, T('Zaczynamy')),
    Cloud.configured && h('div', { class: 'sub', style: 'margin-top:24px' },
      T('Ktoś z domowników już założył dom?'), ' ',
      h('button', { class: 'btn ghost small', onclick: joinDialog }, T('Mam kod zaproszenia'))),
    loginHint(),
    cancelSpaceButton());
}

function deleteTaskEverywhere(task) {
  state.tasks = state.tasks.filter((x) => x.id !== task.id);
  save(); render();
}
function skipTaskOn(task, d) {
  const k = dayKey(d);
  task.skips = [...new Set([...(task.skips || []), k])].sort();
  save(); render();
}
/* Usuwanie: przy zadaniu powtarzającym się (codziennie / wybrane dni) pytamy, czy tylko ten dzień, czy całość. */
function askDeleteTask(task, d) {
  const repeating = (task.repeat === 'daily' || task.repeat === 'days') && d;
  if (!repeating) {
    confirmDelete(
      T('Usunąć zadanie „{title}”?', { title: task.title }) + (task.repeat === 'weekly' ? ' ' + T('Zniknie z kolejnych tygodni.') : '') + ' ' + T('Historia wykonanych zadań zostanie.'),
      () => deleteTaskEverywhere(task));
    return;
  }
  const today = startOfDay(new Date());
  const days = Math.round((startOfDay(d) - today) / 864e5);
  const dayWord = days === 0 ? T('dzisiaj') : days === 1 ? T('jutro') : dayShortText(d);
  openDialog(T('Usunąć zadanie?'),
    h('p', {}, T('„{title}” powtarza się. Co chcesz usunąć?', { title: task.title })),
    h('div', { class: 'actions stack' },
      h('button', { type: 'button', class: 'btn', onclick: () => { closeDialog(); skipTaskOn(task, d); } }, T('Tylko {day}', { day: dayWord })),
      h('button', { type: 'button', class: 'btn danger', onclick: () => { closeDialog(); deleteTaskEverywhere(task); } }, T('Całe zadanie (wszystkie dni)')),
      cancelBtn()));
}

/* ---------- potwierdzanie propozycji ---------- */
function approveTask(t) {
  if (isTransfer(t) && new Date() >= transferCutoff(t.transferDay || t.date, t.time)) {
    notice(T('Za późno na przejęcie'), T('Do terminu zostało mniej niż {n} minut, więc zadanie zostaje u nadawcy.', { n: TRANSFER_MIN }));
    rejectTask(t);
    return;
  }
  t.status = 'active';          // proposedBy zostaje (żeby autor dostał informację o potwierdzeniu)
  save(); render();
}
function rejectTask(t) {
  state.tasks = state.tasks.filter((x) => x.id !== t.id);
  save(); render();
}
function proposalText(t) {
  const who_ = member(t.proposedBy);
  const name = who_ ? who_.name : T('Ktoś');
  const when = isTimed(t) ? ' ' + T('o {time}', { time: t.time }) : '';
  if (isTransfer(t)) {
    const until = isTimed(t) ? ' ' + T('Odpowiedz do {time}.', { time: hhmmOf(transferCutoff(t.transferDay || t.date, t.time)) }) : '';
    return T('{name} prosi o przejęcie: „{title}” ({schedule}{when}).{until}', { name, title: t.title, schedule: scheduleText(t), when, until });
  }
  return T('{name} proponuje: „{title}” ({schedule}{when}).', { name, title: t.title, schedule: scheduleText(t), when });
}
function approveDialog(t) {
  const tr = isTransfer(t);
  openDialog(tr ? T('Przejąć zadanie?') : T('Potwierdzić zadanie?'), h('p', {}, proposalText(t)),
    h('div', { class: 'actions stack' },
      h('button', { type: 'button', class: 'btn', onclick: () => { closeDialog(); approveTask(t); } }, tr ? T('Przejmij') : T('Potwierdź')),
      h('button', { type: 'button', class: 'btn danger', onclick: () => { closeDialog(); rejectTask(t); } }, tr ? T('Odrzuć (zadanie zostaje u nadawcy)') : T('Odrzuć (autor dostanie informację)')),
      cancelBtn()));
}
function withdrawDialog(t) {
  confirmDelete(isTransfer(t) ? T('Wycofać prośbę o przejęcie „{title}”? Zadanie zostanie u Ciebie.', { title: t.title }) : T('Wycofać propozycję „{title}”?', { title: t.title }), () => rejectTask(t), T('Tak, wycofaj'));
}
/* Karta zadania czekającego na potwierdzenie (blada, z przyciskami). */
function pendingCard(t) {
  const m = member(t.assignee), author = member(t.proposedBy);
  const approver = approverOf(t);
  const mine = canApprove(t), own = isAuthor(t);
  const timed = isTimed(t);
  const tr = isTransfer(t);
  const whenLabel = timed ? (tr && t.date ? `${t.date.slice(8, 10)}.${t.date.slice(5, 7)} ${t.time}` : t.time) : t.date ? t.date.slice(8, 10) + '.' + t.date.slice(5, 7) : T('bez godziny');
  const until = tr && timed ? hhmmOf(transferCutoff(t.transferDay || t.date, t.time)) : '';
  return h('div', { class: 'card pending' },
    h('div', { class: 'time' + (timed && !(tr && t.date) ? '' : ' small') }, whenLabel),
    h('button', { class: 'body', disabled: tr || !(own || (isParent() && !mine)), onclick: () => taskForm(t), 'aria-label': T('Czeka na potwierdzenie: {title}', { title: t.title }) },
      h('div', { class: 'title' }, (tr ? '⇄ ' : '') + t.title),
      h('div', { class: 'meta' }, dots(t.weight), tr ? null : h('span', {}, scheduleText(t)), m && who(m),
        h('span', { class: 'badge wait' }, tr ? T('Prośba o przejęcie') : T('Czeka na potwierdzenie')),
        author && h('span', {}, T('od:'), ' ', author.name),
        tr && until && h('span', {}, T('odpowiedz do {time}', { time: until })),
        !mine && !tr && h('span', {}, T('potwierdza: {who}', { who: approver })))),
    h('div', { class: 'pbtns' },
      mine && h('button', { class: 'btn small', onclick: () => approveTask(t) }, tr ? T('Przejmij') : T('Potwierdź')),
      mine && h('button', { class: 'btn ghost small', onclick: () => confirmDelete(tr ? T('Odrzucić prośbę o przejęcie „{title}”? Zadanie zostanie u nadawcy.', { title: t.title }) : T('Odrzucić propozycję „{title}”? Autor dostanie informację.', { title: t.title }), () => rejectTask(t), T('Tak, odrzuć')) }, T('Odrzuć')),
      !mine && own && h('button', { class: 'btn ghost small', onclick: () => withdrawDialog(t) }, T('Wycofaj'))));
}
/* Wszystkie propozycje, które mnie dotyczą (rodzic: wszystkie w domu; dziecko: własne). */
function pendingForMe() {
  return state.tasks.filter((t) => isPending(t) && visibleToMe(t));
}

/* Dzień oglądany w zakładce "Dziś": 0 = dziś, -1 = wczoraj ... -14, +1 = jutro. */
const HISTORY_DAYS = 14;
let dayOffset = 0;

function dayLabel(offset) {
  if (offset === 0) return T('Dziś');
  if (offset === -1) return T('Wczoraj');
  if (offset === 1) return T('Jutro');
  return dayShortText(addDays(startOfDay(new Date()), offset));
}
function shiftDay(n) {
  const next = Math.max(-HISTORY_DAYS, dayOffset + n);
  if (next === dayOffset) return false;
  dayOffset = next; render();
  return true;
}
/* Plan: tydzień o 7 dni albo miesiąc o 1. */
function shiftPlan(n) {
  planAnchor = addDays(startOfDay(planAnchor), (planMode === 'week' ? 7 : 30) * n);
  render();
  return true;
}
function dayNav() {
  const go = (n) => { shiftDay(n); };
  return h('div', { class: 'plan-nav daynav' },
    h('button', { class: 'btn ghost small', disabled: dayOffset <= -HISTORY_DAYS, onclick: () => go(-1), 'aria-label': T('Poprzedni dzień') }, '‹'),
    h('strong', {}, dayLabel(dayOffset)),
    h('div', { class: 'row' },
      dayOffset !== 0 && h('button', { class: 'btn ghost small', onclick: () => { dayOffset = 0; render(); } }, T('Dziś')),
      h('button', { class: 'btn ghost small', onclick: () => go(1), 'aria-label': T('Następny dzień') }, '›')));
}

/* Wiersz zadania na ekranie Dziś (12.23 a, styl iOS): kółko po lewej odhacza, stan jako tekst, wiersze w jednej grupie.
   W trybie opieki (senior, leki) zostaje duża karta z przyciskiem „Wzięte”. */
function taskCard(item) {
  if (CARE) return taskCardBig(item);
  const { t, done, status, who: w } = item;
  const parent = isParent();
  const m = done ? member(done.memberId) : member(w !== undefined ? w : t.assignee);
  const timed = isTimed(t);
  const isToday = dayOffset === 0, past = dayOffset < 0;
  const canUndo = isToday && done && (parent || done.memberId === meId());
  const late = status === 'late' || status === 'overdue';
  const stateText = late ? T('Spóźnione') : status === 'missed' ? T('Niezrobione') : status === 'soon' ? T('Zaraz') : null;
  const editable = (parent || isOwnSelf(t)) && !past && !t.deleted;
  const viewDay = addDays(startOfDay(new Date()), dayOffset);
  const outgoing = !t.deleted && !past ? pendingTransferOf(t, dayKey(viewDay)) : null;
  const outTo = outgoing ? member(outgoing.assignee) : null;
  const ring = h('span', { class: 'ring', 'aria-hidden': 'true' }, done ? '✓' : '');
  const check = isToday
    ? h('button', {
      class: 'tcheck', type: 'button', 'aria-pressed': String(Boolean(done)), disabled: done ? !canUndo : false,
      'aria-label': done ? T('Cofnij: {title}', { title: t.title }) : t.medId ? T('Wzięte: {title}', { title: t.title }) : T('Zrobione: {title}', { title: t.title }),
      onclick: done ? (canUndo ? () => undo(done) : undefined) : () => onDone(t),
    }, ring)
    : h('span', { class: 'tcheck static' + (done ? ' on' : '') }, ring);
  return h('div', { class: `trow st-${status}` + (done ? ' done' : '') },
    check,
    h('button', { class: 'body', disabled: !editable, onclick: () => taskForm(t, { day: viewDay }), 'aria-label': editable ? T('Edytuj: {title}', { title: t.title }) : t.title },
      h('div', { class: 'title' }, t.title),
      h('div', { class: 'meta' },
        stateText && h('span', { class: 'state ' + (status === 'soon' ? 'soon' : 'bad') }, stateText),
        (timed || t.repeat !== 'weekly') && h('span', { class: 'when' }, timed ? t.time : T('w ciągu dnia')),
        t.deleted ? h('span', {}, T('zadanie usunięte')) : h('span', {}, t.medId && medOf(t) ? medDetail(medOf(t)) : scheduleText(t)),
        t.medId ? null : h('span', { class: 'pts', title: WEIGHTS[t.weight] }, T('+{n} pkt', { n: t.weight })),
        done ? h('span', {}, '✓ ', m ? m.name : T('ktoś'), ' · ', fmtTime(done.ts)) : (m && who(m)),
        t.createdBy && t.createdBy !== t.assignee && member(t.createdBy) && h('span', {}, T('od:'), ' ', member(t.createdBy).name),
        outgoing && h('span', { class: 'badge wait' }, T('Przekazanie czeka: {name}', { name: outTo ? outTo.name : '…' })))),
    !past && !done && canTransfer(t, viewDay) && h('button', { class: 'icon-btn', 'aria-label': T('Przekaż zadanie: {title}', { title: t.title }), title: T('Przekaż komuś'), onclick: () => transferDialog(t, viewDay) }, '⇄'),
    editable && h('button', { class: 'icon-btn', 'aria-label': T('Usuń zadanie: {title}', { title: t.title }), title: T('Usuń zadanie'), onclick: () => askDeleteTask(t, viewDay) }, '✕'));
}
/* Wiersze zadań w jednej grupie (w trybie opieki osobne karty, jak dawniej). */
const taskGroup = (list) => CARE ? list.map(taskCard) : (list.length ? h('div', { class: 'tgroup' }, list.map(taskCard)) : null);
function taskCardBig({ t, done, status, who: w }) {
  const parent = isParent();
  const m = done ? member(done.memberId) : member(w !== undefined ? w : t.assignee);
  const timed = isTimed(t);
  const isToday = dayOffset === 0, past = dayOffset < 0;
  const canUndo = isToday && done && (parent || done.memberId === meId());
  const badge = status === 'late' || status === 'overdue' ? h('span', { class: 'badge bad' }, T('Spóźnione'))
    : status === 'missed' ? h('span', { class: 'badge bad' }, T('Niezrobione'))
    : status === 'soon' ? h('span', { class: 'badge soon' }, T('Zaraz')) : null;
  const editable = (parent || isOwnSelf(t)) && !past && !t.deleted;
  const viewDay = addDays(startOfDay(new Date()), dayOffset);
  const outgoing = !t.deleted && !past ? pendingTransferOf(t, dayKey(viewDay)) : null;   // moja prośba o przekazanie tego zadania
  const outTo = outgoing ? member(outgoing.assignee) : null;
  return h('div', { class: `card st-${status}` + (done ? ' done' : '') },
    h('div', { class: 'time' + (timed ? '' : ' small') }, timed ? t.time : t.repeat === 'weekly' ? T('w tygodniu') : T('w ciągu dnia')),
    // (w przestrzeni "Leki" karta pokazuje też dawkę i uwagę)
    h('button', { class: 'body', disabled: !editable, onclick: () => taskForm(t, { day: viewDay }), 'aria-label': editable ? T('Edytuj: {title}', { title: t.title }) : t.title },
      h('div', { class: 'title' }, t.title),
      h('div', { class: 'meta' }, t.medId ? null : h('span', { class: 'pts', title: WEIGHTS[t.weight] }, T('+{n} pkt', { n: t.weight })), t.deleted ? h('span', {}, T('zadanie usunięte')) : h('span', {}, t.medId && medOf(t) ? medDetail(medOf(t)) : scheduleText(t)),
        done ? h('span', {}, '✓ ', m ? m.name : T('ktoś'), ' · ', fmtTime(done.ts)) : (m && who(m)), badge,
        t.createdBy && t.createdBy !== t.assignee && member(t.createdBy) && h('span', {}, T('od:'), ' ', member(t.createdBy).name),
        outgoing && h('span', { class: 'badge wait' }, T('Przekazanie czeka: {name}', { name: outTo ? outTo.name : '…' })))),
    !past && !done && canTransfer(t, viewDay) && h('button', { class: 'icon-btn', 'aria-label': T('Przekaż zadanie: {title}', { title: t.title }), title: T('Przekaż komuś'), onclick: () => transferDialog(t, viewDay) }, '⇄'),
    editable && h('button', { class: 'icon-btn', 'aria-label': T('Usuń zadanie: {title}', { title: t.title }), title: T('Usuń zadanie'), onclick: () => askDeleteTask(t, viewDay) }, '✕'),
    isToday
      ? (done
        ? (canUndo && h('button', { class: 'btn ghost small', onclick: () => undo(done) }, T('Cofnij')))
        : h('button', { class: 'btn', onclick: () => onDone(t) }, (CARE || t.medId) ? T('Wzięte') : T('Zrobione')))
      : null);
}

/* Kolor tekstu na kafelku w kolorze domownika (ciemny na jasnych kolorach). */
function inkOn(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) > 150 ? '#1a1a1a' : '#fff';
}
/* Jeden kafelek w stylu całej aplikacji: kolor osoby (albo motywu), nazwa, podpis, kropka pilności, opcjonalny pasek. */
function tileBtn({ name, color, sub, bad, warn, pressed, onclick, bar }) {
  return h('button', {
    class: 'tile', type: 'button', 'aria-pressed': pressed == null ? null : String(pressed),
    style: `--c:${color};--tc:${inkOn(color)}`, onclick,
  }, h('b', {}, name), sub ? h('small', {}, sub) : null,
  bar != null && h('span', { class: 'tbar' }, h('i', { style: `width:${Math.max(0, Math.min(100, bar))}%` })),
  (bad || warn) && h('span', { class: 'st ' + (bad ? 'bad' : 'warn'), 'aria-label': bad ? T('Spóźnione') : T('Zaraz') }));
}
const themeColor = () => getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() || '#2f6f5e';
/* Stan listy pozycji (każda z polami done i status): ile zostało i czy coś jest pilne. */
function tileInfo(list) {
  const left = list.filter((i) => !i.done).length;
  return {
    left, total: list.length,
    bad: list.some((i) => !i.done && (i.status === 'late' || i.status === 'overdue' || i.status === 'missed')),
    warn: list.some((i) => !i.done && i.status === 'soon'),
  };
}
const tileSub = (x) => x.total === 0 ? T('Brak zadań') : x.left === 0 ? T('Wszystko zrobione') : T('Zostało: {n}', { n: x.left });
/* Kafelki osób (filtr): kolor domownika, ile zostało i kropka pilności. */
function memberTiles(allItems) {
  const tile = (id, name, color, x) => tileBtn({ name, color, sub: tileSub(x), bad: x.bad, warn: x.warn, pressed: (filterMember || null) === id, onclick: () => { filterMember = id; render(); } });
  return h('div', { class: 'tiles', role: 'group', 'aria-label': T('Filtr osoby') },
    tile(null, T('Wszyscy'), themeColor(), tileInfo(allItems)),
    state.members.map((m) => tile(m.id, m.name, m.color, tileInfo(allItems.filter((i) => whoOf(i) === m.id)))));
}

const initialOf = (name) => (String(name || '?').trim().charAt(0) || '?').toUpperCase();
/* Jeden awatar filtra: kółko w kolorze osoby, pod spodem imię; plakietka (count) = ile zostało. */
function avatarBtn({ name, color, label, count, bad, pressed, onclick, aria }) {
  return h('button', {
    class: 'av', type: 'button', style: `--c:${color};--tc:${inkOn(color)}`,
    'aria-pressed': String(Boolean(pressed)), 'aria-label': aria || name, onclick,
  }, h('span', { class: 'disc' }, label, count > 0 && h('i', { class: 'cnt' + (bad ? ' bad' : '') }, count)),
  h('small', {}, name));
}
/* Małe kółko z inicjałem przy osobie (Podział, Domownicy). */
const personDisc = (m) => h('span', { class: 'disc sm', style: `--c:${m.color};--tc:${inkOn(m.color)}`, 'aria-hidden': 'true' }, initialOf(m.name));
/* Rząd awatarów na ekranie Dziś. */
function memberAvatars(allItems) {
  const av = (id, name, color, label, x) => avatarBtn({ name, color, label, count: x.left, bad: x.bad, pressed: (filterMember || null) === id,
    aria: T('{name}: zostało {n}', { name, n: x.left }), onclick: () => { filterMember = id; render(); } });
  return h('div', { class: 'avs', role: 'group', 'aria-label': T('Filtr osoby') },
    av(null, T('Wszyscy'), themeColor(), T('Wsz.'), tileInfo(allItems)),
    state.members.map((m) => av(m.id, m.name, m.color, initialOf(m.name), tileInfo(allItems.filter((i) => whoOf(i) === m.id)))));
}
/* Karta dnia: pierścień postępu i jedno zdanie o tym, ile jeszcze zostało. */
function heroCard(done, total, todo, names) {
  const left = total - done;
  const C = 2 * Math.PI * 56;
  const text = left === 0 ? T('Misja zaliczona!') : T('Jeszcze {n} i misja zaliczona!', { n: left });
  const list = names.length === 0 ? '' : names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' ' + T('i') + ' ' + names[names.length - 1];
  const whoText = left > 0 && list ? (names.length === 1 ? T('{names} ma coś do zrobienia.', { names: list }) : T('{names} mają coś do zrobienia.', { names: list })) : '';
  return h('div', { class: 'hero', role: 'progressbar', 'aria-valuenow': done, 'aria-valuemin': 0, 'aria-valuemax': total },
    h('div', { class: 'ring' },
      h('svg', { viewBox: '0 0 132 132', 'aria-hidden': 'true' },
        h('circle', { cx: 66, cy: 66, r: 56, class: 'ring-bg' }),
        h('circle', { cx: 66, cy: 66, r: 56, class: done > 0 ? 'ring-fg' : 'ring-fg zero', 'stroke-dasharray': `${(total ? done / total : 0) * C} ${C}`, transform: 'rotate(-90 66 66)' })),
      h('div', { class: 'ring-n' }, h('b', {}, `${done}/${total}`), h('small', {}, T('zadań')))),
    h('div', { class: 'hero-t' }, h('b', {}, text), whoText && h('span', {}, whoText)));
}

function renderTasks() {
  const parent = isParent();
  const me = meId();
  const viewDay = addDays(startOfDay(new Date()), dayOffset);
  const isToday = dayOffset === 0, past = dayOffset < 0;
  let items = isToday ? todayItems(new Date()) : itemsFor(viewDay);
  if (!parent) items = items.filter((i) => !whoOf(i) || whoOf(i) === me);
  const allItems = items;   // kafelki domowników liczą zadania przed filtrem osoby
  if (parent && filterMember) items = items.filter((i) => whoOf(i) === filterMember);
  const todo = items.filter((i) => !i.done), done = items.filter((i) => i.done);
  const total = items.length;
  const pct = total ? Math.round((done.length / total) * 100) : 0;
  const dateText = viewDay.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
  const meM = member(me);
  const title = isToday ? (CARE ? T('Leki dziś') : parent ? T('Dziś w domu') : meM ? T('Cześć, {name}', { name: meM.name }) : T('Moje zadania'))
    : past ? (dayOffset === -1 ? T('Wczoraj') : T('Historia')) : (dayOffset === 1 ? T('Jutro') : dayLabel(dayOffset));
  const emptyText = !isToday ? (past ? T('Brak zadań tego dnia.') : T('Nic nie zaplanowano na ten dzień.'))
    : (CARE ? T('Brak leków na dziś. Dodaj lek przyciskiem +.') : parent ? T('Brak zadań na dziś. Dodaj plan przyciskiem +.') : T('Na dziś nic do zrobienia.'));
  return h('section', {},
    titleBar(title, canAdd() && !past && addTop(CARE ? T('Dodaj lek') : T('Dodaj zadanie'), () => taskForm(null, isToday ? null : { date: dayKey(viewDay) }))),
    h('p', { class: 'sub' }, dateText),
    dayNav(),
    past && h('div', { class: 'note' }, T('Historia z ostatnich {n} dni. Starsze dni usuwają się automatycznie.', { n: HISTORY_DAYS })),
    total > 0 && isToday && !CARE && heroCard(done.length, total, todo,
      parent ? state.members.filter((m) => items.some((i) => !i.done && whoOf(i) === m.id)).map((m) => m.name) : []),
    parent && state.members.length > 1 && memberAvatars(allItems),
    schoolBanner(viewDay),
    isToday && accountBanner(),
    !parent && !me && h('div', { class: 'note' }, T('Nie wybrano Twojego profilu.') + ' ',
      h('button', { class: 'btn small', onclick: chooseMeDialog }, T('Wybierz, kim jesteś'))),
    isToday && pendingForMe().length > 0 && h('div', { class: 'pending-block' },
      h('h2', {}, T('Do potwierdzenia ({n})', { n: pendingForMe().length })),
      pendingForMe().map(pendingCard)),
    total > 0 && !(isToday && !CARE) && h('div', {},
      h('div', { class: 'progress', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: `width:${pct}%` })),
      h('small', { class: 'sub' }, CARE ? T('{done} z {total} wzięte', { done: done.length, total }) : T('{done} z {total} zrobione', { done: done.length, total }))),
    total === 0 && h('div', { class: 'empty' }, emptyText),
    todo.length > 0 && h('h2', {}, isToday ? (CARE ? T('Do wzięcia') : T('Do zrobienia')) : past ? T('Niezrobione') : T('Zaplanowane')),
    taskGroup(todo),
    done.length > 0 && h('h2', {}, CARE ? T('Wzięte') : T('Zrobione')),
    taskGroup(done),
  );
}

function renderStats() {
  const now = new Date();
  const from = (range === 'week' ? startOfWeek(now) : addDays(startOfDay(now), -HISTORY_DAYS)).getTime();
  const entries = state.log.filter((l) => l.ts >= from && member(l.memberId));
  const pts = new Map(state.members.map((m) => [m.id, 0]));
  entries.forEach((l) => pts.set(l.memberId, pts.get(l.memberId) + l.points));
  const total = [...pts.values()].reduce((a, b) => a + b, 0);
  const rows = state.members.map((m) => ({ m, p: pts.get(m.id), pct: total ? Math.round((pts.get(m.id) / total) * 100) : 0 }))
    .sort((a, b) => b.p - a.p);
  const max = rows.length ? Math.max(1, rows[0].p) : 1;

  let note;
  if (total === 0) note = T('Na razie pusto. Pierwsze odhaczone zadanie pojawi się tutaj.');
  else if (rows.length < 2) note = T('Dodaj kolejnych domowników, żeby zobaczyć podział.');
  else {
    const low = rows[rows.length - 1], high = rows[0];
    note = high.pct - low.pct > 20
      ? T('{name} ma na razie najmniej punktów ({pct}%). Może przejąć coś z ciężkich zadań?', { name: low.m.name, pct: low.pct })
      : T('Podział wygląda uczciwie. Tak trzymać!');
  }
  const recent = [...state.log].filter((l) => member(l.memberId)).sort((a, b) => b.ts - a.ts).slice(0, 8);

  return h('section', {},
    h('h1', {}, T('Podział')),
    h('p', { class: 'sub' }, T('Punkty zależą od wysiłku zadania, nie od liczby odhaczeń.')),
    h('div', { class: 'seg', role: 'group' },
      h('button', { 'aria-pressed': String(range === 'week'), onclick: () => { range = 'week'; render(); } }, T('Ten tydzień')),
      h('button', { 'aria-pressed': String(range === 'month'), onclick: () => { range = 'month'; render(); } }, T('Ostatnie 2 tygodnie'))),
    h('div', { class: 'pcards' }, rows.map(({ m, p, pct }) =>
      h('div', { class: 'pcard', style: `--c:${m.color}` }, personDisc(m),
        h('div', { class: 'pc-body' }, h('b', {}, m.name), h('small', {}, T('{p} pkt · {pct}%', { p, pct })),
          h('span', { class: 'pbar' }, h('i', { style: `width:${Math.max(0, Math.min(100, (p / max) * 100))}%` })))))),
    h('div', { class: 'note' }, note),
    recent.length > 0 && h('h2', {}, T('Ostatnio zrobione')),
    recent.length > 0 && h('ul', { class: 'log' }, recent.map((l) => {
      const m = member(l.memberId);
      return h('li', {}, h('span', {}, who(m), ' · ', l.title), h('time', {}, fmtTime(l.ts)));
    })));
}

function renderHome() {
  const parent = isParent();
  const input = h('input', { type: 'text', id: 'h-name', maxlength: 24, placeholder: T('Imię nowego domownika'), autocomplete: 'off' });
  const roleSel = h('select', { id: 'h-role', 'aria-label': T('Rola') }, ROLE_OPTS.map(([v, l]) => h('option', { value: v, selected: v === 'child' }, l)));
  return h('section', {},
    h('h1', {}, T('Ustawienia')),
    h('p', { class: 'sub' }, parent ? (CARE ? T('Osoby, kody i ustawienia.') : T('Domownicy i ustawienia.')) : T('Twoje urządzenie i ustawienia.')),
    cloudSection(),
    accountSection(),
    pushSection(),
    CARE ? null : schoolSection(),
    parent && h('h2', {}, CARE ? T('Osoby') : T('Domownicy')),
    parent && h('div', { class: 'pcards' }, state.members.map((m) =>
      h('button', { class: 'pcard', type: 'button', style: `--c:${m.color}`, onclick: () => memberForm(m) }, personDisc(m),
        h('div', { class: 'pc-body' }, h('b', {}, m.name), h('small', {}, roleLabel(m) + ' · ' + T('Edytuj')))))),
    parent && state.members.length < COLORS.length && h('form', {
      onsubmit: (e) => {
        e.preventDefault();
        const n = input.value.trim();
        if (!n) return;
        state.members.push({ id: uid(), name: n, ...roleOf(roleSel.value), color: nextColor() });
        save(); render();
      },
    }, h('div', { class: 'row' }, input, roleSel, h('button', { type: 'submit', class: 'btn' }, T('Dodaj')))),
    spacesSection(),
    lookSection(),
    langSection(),
    (parent || Cloud.connected) && h('h2', {}, T('Dane')),
    parent && !Cloud.connected && h('button', { class: 'btn danger', onclick: () => confirmDelete(
      T('Wszystkie dane (domownicy, zadania, historia) zostaną skasowane z tego urządzenia.'), () => {
        state = { members: [], tasks: [], log: [], school: [], meds: [], lists: [], listItems: [], notes: [] }; save(); tab = 'tasks'; render();
      }) }, T('Usuń wszystkie dane')),
    Cloud.configured && Cloud.connected && h('p', { class: 'sub', style: 'margin-top:14px' }, T('Usunięcie konta odłącza Cię od wszystkich domów i kasuje Twoje konto. Domy, w których są jeszcze inne osoby, zostają.')),
    Cloud.configured && Cloud.connected && h('div', { class: 'row wrap' },
      parent && h('button', { class: 'btn danger', onclick: deleteHomeFlow }, T('Usuń ten dom dla wszystkich')),
      h('button', { class: 'btn danger', onclick: deleteAccountFlow }, T('Usuń moje konto'))),
    infoSection());
}

/* ---------- plan: tydzień i miesiąc ---------- */
const MARK = { done: '✓', missed: '!', overdue: '!', upcoming: '', pending: '…' };
function planRow({ t, done, status, who: w }, d) {
  const parent = isParent();
  const m = done ? member(done.memberId) : member(w !== undefined ? w : t.assignee);
  const past = d && startOfDay(d) < startOfDay(new Date());
  const pending = status === 'pending';
  // propozycja: potwierdzający widzi okno potwierdzenia, autor może ją edytować, reszta tylko widzi
  const onTap = pending
    ? (canApprove(t) ? () => approveDialog(t) : isAuthor(t) || parent ? () => taskForm(t, d ? { day: d } : null) : null)
    : () => taskForm(t, d ? { day: d } : null);
  const disabled = pending ? !onTap : ((!parent && !isOwnSelf(t)) || past);
  return h('button', { class: `prow st-${status}`, style: m ? `--c:${m.color}` : null, disabled, onclick: onTap || undefined, 'aria-label': pending ? T('{title} (czeka na potwierdzenie)', { title: t.title }) : t.title },
    h('span', { class: 'ptime' }, isTimed(t) ? t.time : ''),
    h('span', { class: 'ptitle' }, (isTransfer(t) && pending ? '⇄ ' : '') + t.title),
    m && h('i', { class: 'dot', style: `--c:${m.color}`, title: m.name }),
    h('span', { class: 'pmark', 'aria-hidden': 'true' }, MARK[status]));
}
function dayBlock(d, { showHeader = true } = {}) {
  const parent = isParent();
  const today = new Date();
  const items = startOfDay(d) < startOfDay(today) ? itemsFor(d) : itemsOn(d, true);   // dni minione: także zadania zrobione tego dnia
  const done = items.filter((i) => i.status === 'done').length;
  return h('div', { class: 'dayblock' },
    showHeader && h('div', { class: 'dayhead' + (sameDay(d, today) ? ' today' : '') },
      h('strong', {}, dayShortText(d)),
      h('span', { class: 'sub' }, items.length ? `${done}/${items.length}` : ''),
      canAdd() && startOfDay(d) >= startOfDay(today) && h('button', { class: 'icon-btn add', 'aria-label': T('Dodaj zadanie na {date}', { date: dayKey(d) }), onclick: () => taskForm(null, { date: dayKey(d) }) }, '+')),
    schoolNote(d),
    items.length ? items.map((i) => planRow(i, d)) : h('div', { class: 'empty-day' }, T('Brak zadań')));
}
function planNav(title, onPrev, onNext) {
  return h('div', { class: 'plan-nav' },
    h('button', { class: 'btn ghost small', onclick: onPrev, 'aria-label': T('Wstecz') }, '‹'),
    h('strong', {}, title),
    h('div', { class: 'row' },
      h('button', { class: 'btn ghost small', onclick: () => { planAnchor = startOfDay(new Date()); planDay = startOfDay(new Date()); render(); } }, T('Dziś')),
      h('button', { class: 'btn ghost small', onclick: onNext, 'aria-label': T('Dalej') }, '›')));
}
/* Okno kroczące: 7 dni licząc od wybranego dnia (domyślnie od dziś), przesuwane co 7 dni. */
function weekView() {
  const start = startOfDay(planAnchor);
  const end = addDays(start, 6);
  const title = `${start.getDate()} ${MONTHS_SHORT[start.getMonth()]} – ${end.getDate()} ${MONTHS_SHORT[end.getMonth()]} ${end.getFullYear()}`;
  const floating = weekFloating(startOfWeek(start));
  const today = startOfDay(new Date());
  // 12.23 e: pasek 7 dni z kropkami; pod spodem tylko wybrany dzień
  if (planDay < start || planDay > end) planDay = (today >= start && today <= end) ? today : start;
  const strip = h('div', { class: 'wstrip', role: 'group', 'aria-label': T('Dni') }, Array.from({ length: 7 }, (_, i) => {
    const d = addDays(start, i);
    const items = d < today ? itemsFor(d) : itemsOn(d, true);
    const bad = items.some((x) => x.status === 'missed' || x.status === 'overdue');
    return h('button', { class: 'wday' + (sameDay(d, today) ? ' today' : ''), type: 'button', 'aria-pressed': String(sameDay(d, planDay)),
      'aria-label': T('{day} {month}, zadań: {n}', { day: d.getDate(), month: MONTHS_GEN[d.getMonth()], n: items.length }),
      onclick: () => { planDay = d; render(); } },
    h('small', {}, DAY_SHORT[weekdayIdx(d)]), h('b', {}, d.getDate()), h('i', { class: items.length ? (bad ? 'bad' : 'on') : '' }));
  }));
  return [
    planNav(title, () => { planAnchor = addDays(start, -7); render(); }, () => { planAnchor = addDays(start, 7); render(); }),
    strip,
    dayBlock(planDay),
    floating.length > 0 && h('div', { class: 'dayblock' },
      h('div', { class: 'dayhead' }, h('strong', {}, T('W ciągu tygodnia')), h('span', { class: 'sub' }, T('bez konkretnego dnia'))),
      floating.map((i) => planRow(i, null)))];
}
/* Okno kroczące: 30 dni licząc od wybranego dnia (domyślnie od dziś), przesuwane co 30 dni. */
const MONTH_SPAN = 30;
function monthView() {
  const start = startOfDay(planAnchor);
  const end = addDays(start, MONTH_SPAN - 1);
  const title = `${start.getDate()} ${MONTHS_SHORT[start.getMonth()]} – ${end.getDate()} ${MONTHS_SHORT[end.getMonth()]} ${end.getFullYear()}`;
  const today = startOfDay(new Date());
  // wybrany dzień musi mieścić się w oknie: jeśli nie, wybierz dziś (gdy jest w oknie) albo pierwszy dzień okna
  if (planDay < start || planDay > end) planDay = (today >= start && today <= end) ? today : start;
  const days = Array.from({ length: MONTH_SPAN }, (_, i) => addDays(start, i));
  const lead = weekdayIdx(start);   // puste pola, żeby dni stały pod właściwymi dniami tygodnia
  const grid = h('div', { class: 'mgrid' },
    DAY_SHORT.map((n) => h('div', { class: 'mhead' }, n)),
    Array.from({ length: lead }, () => h('div', { class: 'mblank' })),
    days.map((d, i) => {
      const items = d < today ? itemsFor(d) : itemsOn(d, true);
      const colors = [...new Set(items.map((x) => (member(whoOf(x)) || { color: 'var(--muted)' }).color))].slice(0, 3);
      const cls = 'mcell' + (sameDay(d, today) ? ' today' : '') + (sameDay(d, planDay) ? ' sel' : '');
      const monthMark = (i === 0 || d.getDate() === 1) ? h('span', { class: 'mmon' }, MONTHS_SHORT[d.getMonth()]) : null;
      return h('button', { class: cls, onclick: () => { planDay = d; render(); }, 'aria-label': T('{day} {month}, zadań: {n}', { day: d.getDate(), month: MONTHS_GEN[d.getMonth()], n: items.length }), 'aria-pressed': String(sameDay(d, planDay)) },
        h('span', {}, d.getDate()),
        monthMark,
        h('span', { class: 'mdots' }, colors.map((c) => h('i', { style: `--c:${c}` }))),
        h('span', { class: 'mcount' }, items.length ? items.length : ''));
    }));
  return [
    planNav(title, () => { planAnchor = addDays(start, -MONTH_SPAN); render(); }, () => { planAnchor = addDays(start, MONTH_SPAN); render(); }),
    grid,
    h('h2', {}, `${DAY_SHORT[weekdayIdx(planDay)]} ${planDay.getDate()} ${MONTHS_GEN[planDay.getMonth()]}`),
    dayBlock(planDay, { showHeader: false }),
    canAdd() && startOfDay(planDay) >= startOfDay(new Date()) && h('button', { class: 'btn ghost', onclick: () => taskForm(null, { date: dayKey(planDay) }) }, T('+ Dodaj zadanie na ten dzień'))];
}
/* Tytuł ekranu z okrągłym „+” po prawej (12.23 e, w miejscu dawnego pływającego kółka). */
const titleBar = (title, btn) => h('div', { class: 'titlebar' }, h('h1', {}, title), btn || null);
const addTop = (label, onclick) => h('button', { class: 'addtop', type: 'button', 'aria-label': label, title: label, onclick }, '+');
function renderPlan() {
  const today = startOfDay(new Date());
  const addDay = planDay < today ? today : planDay;
  return h('section', {},
    titleBar(T('Plan'), canAdd() && addTop(T('Dodaj zadanie'), () => taskForm(null, { date: dayKey(addDay) }))),
    h('p', { class: 'sub' }, isParent() ? T('Zadania na kolejne dni. Dotknij zadania, żeby je zmienić, albo „+”, żeby dodać nowe.') : T('Twoje zadania na kolejne dni.')),
    isParent() && state.members.length > 1 && personTiles(state.members),
    h('div', { class: 'seg wide', role: 'group', 'aria-label': T('Zakres') },
      h('button', { 'aria-pressed': String(planMode === 'week'), onclick: () => { planMode = 'week'; render(); } }, T('Tydzień')),
      h('button', { 'aria-pressed': String(planMode === 'month'), onclick: () => { planMode = 'month'; render(); } }, T('Miesiąc'))),
    planMode === 'week' ? weekView() : monthView());
}

/* ---------- wspólne listy (np. zakupy) ---------- */
/* Lista należy do domu: widzą ją i zmieniają jej pozycje wszyscy domownicy poza seniorem z uproszczonym ekranem.
   Nazwę i usunięcie całej listy zmienia jej autor albo rodzic (pilnuje tego też baza). */
const listOf = (id) => (state.lists || []).find((l) => l.id === id) || null;
const itemsOfList = (id) => (state.listItems || []).filter((i) => i.listId === id).sort((a, b) => (a.pos || 0) - (b.pos || 0));
const canManageList = (l) => isParent() || (Boolean(meId()) && l.by === meId());
/* Lista bez wskazanych osób jest dla wszystkich; inaczej widzi ją autor i wskazani (baza ukrywa ją przed resztą, to tylko drugie zabezpieczenie). */
const listVisible = (l) => !(l.people && l.people.length) || !Cloud.connected || !meId() || l.by === meId() || l.people.includes(meId());
/* Z kim jest lista: imiona uczestników poza mną, albo pusto dla listy wspólnej. */
function listWith(l) {
  if (!(l.people && l.people.length)) return '';
  return [l.by, ...l.people].filter((id, i, a) => id && id !== meId() && a.indexOf(id) === i).map((id) => (member(id) || { name: '?' }).name).join(', ');
}
/* Z kim jest lista: null = ze wszystkimi; inaczej tablica osób poza mną (pusta = tylko dla mnie). */
function listParts(l) {
  if (!(l.people && l.people.length)) return null;
  return [l.by, ...l.people].filter((id, i, a) => id && id !== meId() && a.indexOf(id) === i);
}
/* Czy lista (notatka) należy do kafelka: '' = Wszyscy, moje id = tylko ja, inaczej lista, w której jest ta osoba. */
function inTile(l, tile) {
  const p = listParts(l);
  return p === null ? tile === '' : tile === '' ? false : tile === meId() ? p.length === 0 : p.includes(tile);
}
/* Wybór osób dla listy lub notatki: "Wszyscy domownicy" albo dowolnie wiele osób; nikt = tylko ja.
   init: { all, ids, author } (author = autor, jeśli to nie ja: jego nie da się odznaczyć). */
const tileInit = (tile) => ({ all: !tile, ids: tile && tile !== meId() ? [tile] : [], author: '' });
function peoplePicker(init) {
  const me = meId();
  const others = listPeople().filter((m) => m.id !== me);
  if (!others.length) return { el: null, value: () => [] };
  const hint = h('p', { class: 'sub hint' }, '');
  const allBox = h('input', { type: 'checkbox', id: 'pp-all', checked: init.all });
  const boxes = others.map((m) => h('input', { type: 'checkbox', checked: !init.all && (init.ids.includes(m.id) || m.id === init.author) }));
  const refresh = () => {
    boxes.forEach((b, i) => {
      const isAuthor = others[i].id === init.author;
      if (allBox.checked) { b.checked = false; b.disabled = true; } else { b.disabled = isAuthor; if (isAuthor) b.checked = true; }
    });
    const names = others.filter((m, i) => boxes[i].checked).map((m) => m.name);
    hint.textContent = allBox.checked ? T('Widzą wszyscy domownicy.') : names.length ? T('Widzą: {names}', { names: names.join(', ') }) : T('Tylko Ty.');
  };
  allBox.addEventListener('change', refresh);
  boxes.forEach((b) => b.addEventListener('change', refresh));
  refresh();
  return {
    el: h('div', {},
      h('div', { class: 'sub', style: 'margin:16px 0 4px;font-weight:600' }, T('Kto ma to widzieć')),
      h('label', { class: 'pick' }, allBox, T('Wszyscy domownicy')),
      others.map((m, i) => h('label', { class: 'pick' }, boxes[i], personDisc(m), m.name)),
      hint),
    value: () => {
      if (allBox.checked) return [];
      const picked = others.filter((m, i) => boxes[i].checked && m.id !== init.author).map((m) => m.id);
      return picked.length ? picked : [init.author || me];
    },
  };
}
/* Zmiana osób istniejącej listy lub notatki (autor albo rodzic). */
function peopleDialog(item) {
  const pk = peoplePicker({ all: !(item.people && item.people.length), ids: item.people || [], author: item.by && item.by !== meId() ? item.by : '' });
  if (!pk.el) return;
  openDialog(T('Zmień osoby'),
    h('form', { onsubmit: (e) => { e.preventDefault(); item.people = pk.value(); save(); closeDialog(); render(); } },
      pk.el,
      h('div', { class: 'actions' }, cancelBtn(), h('button', { type: 'submit', class: 'btn' }, T('Zapisz')))));
}
const canPickPeople = () => listPeople().length > 1;/* Osoby z kafelków: domownicy poza seniorem z uproszczonym ekranem (on listy nie widzi). Kafelki tylko po podłączeniu i wyborze swojego profilu. */
const listPeople = () => (Cloud.connected && meId() ? state.members.filter((m) => !m.simple) : []);
let listsFilter = '';   // kafelek: '' = Wszyscy (listy wspólne), inaczej id osoby (listy tylko ze mną i z nią; własny kafelek = tylko dla mnie)
function ensureLists() { state.lists = state.lists || []; state.listItems = state.listItems || []; }
function listForm(list, init = tileInit('')) {
  const input = h('input', { type: 'text', id: 'list-name', maxlength: '80', value: list ? list.name : '', placeholder: T('np. Zakupy'), required: true, autocomplete: 'off' });
  const pk = list ? { el: null, value: () => [] } : peoplePicker(init);   // osoby wybiera się przy zakładaniu; później przyciskiem "Zmień osoby"
  openDialog(list ? T('Zmień nazwę listy') : T('Nowa lista'),
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      ensureLists();
      if (list) list.name = name;
      else { const l = { id: uid(), name, by: meId(), people: pk.value() }; state.lists.push(l); openListId = l.id; }
      save(); closeDialog(); render(); window.scrollTo(0, 0);
    } },
    h('label', { for: 'list-name' }, T('Nazwa listy')), input,
    pk.el,
    h('div', { class: 'actions' }, cancelBtn(), h('button', { type: 'submit', class: 'btn' }, T('Zapisz')))));
  input.focus();
}function addListItem(list, text, qty) {
  text = String(text || '').trim();
  if (!text) return;
  ensureLists();
  if (itemsOfList(list.id).some((i) => !i.done && i.text.toLowerCase() === text.toLowerCase())) return notice(T('Już jest na liście'), text);
  // sama liczba w polu ilości (np. "1" albo "2,5") oznacza sztuki; z jednostką (np. "1 kg") zostaje bez zmian
  const q = String(qty || '').trim();
  const qtyText = /^\d+([.,]\d+)?$/.test(q) ? `${q} ${T('szt.')}` : q;
  const last = itemsOfList(list.id).reduce((m, i) => Math.max(m, i.pos || 0), -1);   // nowa pozycja na końcu listy
  state.listItems.push({ id: uid(), listId: list.id, text, qty: qtyText, done: false, doneBy: '', by: meId(), pos: last + 1 });
  save(); render();
  const el = document.getElementById('li-add');
  if (el) el.focus();   // od razu następna pozycja
}
function toggleListItem(it) { it.done = !it.done; it.doneBy = it.done ? meId() : ''; save(); render(); }
function removeListItem(it) { state.listItems = state.listItems.filter((x) => x.id !== it.id); save(); render(); }
function clearDoneItems(list) {
  confirmDelete(T('Usunąć wszystkie odhaczone pozycje z tej listy?'), () => {
    state.listItems = state.listItems.filter((x) => !(x.listId === list.id && x.done)); save(); render();
  });
}
function deleteList(list) {
  confirmDelete(T('Usunąć listę „{name}” razem ze wszystkimi pozycjami?', { name: list.name }), () => {
    state.listItems = state.listItems.filter((x) => x.listId !== list.id);
    state.lists = state.lists.filter((x) => x.id !== list.id);
    openListId = null; save(); render();
  });
}
function renderListsOverview() {
  const people = listPeople();
  const tiled = people.length > 1;   // kafelki jak w zadaniach: Wszyscy + domownicy
  if (!tiled || (listsFilter && !people.some((m) => m.id === listsFilter))) listsFilter = '';
  const mine = state.lists.filter(listVisible);
  const countFor = (aud) => mine.filter((l) => inTile(l, aud)).length;
  const tile = (id, name, color, label) => { const n = countFor(id); return avatarBtn({ name: id && id === meId() ? `${name} ${T('(ja)')}` : name, color, label, count: n,
    aria: `${name}: ${n ? T('Listy: {n}', { n }) : T('Brak list')}`, pressed: listsFilter === id, onclick: () => { listsFilter = id; render(); } }); };
  const shown = tiled ? mine.filter((l) => inTile(l, listsFilter)) : mine;
  const aud = tiled ? listsFilter : '';
  const who_ = aud ? member(aud) : null;
  return h('section', {},
    h('h1', {}, T('Listy')),
    h('p', { class: 'sub' }, !aud ? T('Wspólne listy domu, np. zakupy. Każdy domownik może dodawać i odhaczać pozycje.')
      : aud === meId() ? T('Listy tylko dla Ciebie.')
        : T('Listy z osobą: {name}.', { name: who_ ? who_.name : '?' })),
    tiled && h('div', { class: 'avs', role: 'group', 'aria-label': T('Filtr osoby') },
      tile('', T('Wszyscy'), themeColor(), T('Wsz.')),
      people.map((m) => tile(m.id, m.name, m.color, initialOf(m.name)))),
    !shown.length && h('div', { class: 'empty' }, T('Nie ma jeszcze żadnej listy.')),
    shown.map((l) => {
      const its = itemsOfList(l.id), left = its.filter((i) => !i.done).length;
      return h('div', { class: 'card' },
        h('button', { class: 'body', onclick: () => { openListId = l.id; render(); window.scrollTo(0, 0); } },
          h('div', { class: 'title' }, l.name),
          h('div', { class: 'meta' }, !its.length ? T('Pusta lista') : left === 0 ? T('Wszystko odhaczone') : T('Zostało: {n}', { n: left }))),
        h('span', { 'aria-hidden': 'true' }, '›'));
    }),
    h('button', { class: 'btn', style: 'margin-top:12px', onclick: () => listForm(null, tileInit(aud)) }, T('+ Nowa lista')));
}
/* Kolejność pozycji (priorytet): przytrzymaj pozycję i przesuń. Podczas przesuwania nie przerysowujemy ekranu (listDragging). */
let listDragging = false;
function reorderListItem(it, newIdx) {
  const all = itemsOfList(it.listId);
  const open = all.filter((i) => !i.done), done = all.filter((i) => i.done);
  const from = open.findIndex((i) => i.id === it.id);
  if (from < 0) return;
  open.splice(from, 1);
  open.splice(Math.max(0, Math.min(newIdx, open.length)), 0, it);
  [...open, ...done].forEach((x, k) => { x.pos = k; });
  save();
}
function attachReorder(el, it) {
  let timer = null, sx = 0, sy = 0, drag = null;
  const clear = () => { clearTimeout(timer); timer = null; };
  const finish = (commit) => {
    clear();
    if (!drag) return;
    const d = drag; drag = null; listDragging = false;
    d.rows.forEach((r) => { r.style.transform = ''; r.classList.remove('shift'); });
    el.classList.remove('dragging');
    if (commit && d.to !== d.from) reorderListItem(it, d.to);
    render();
  };
  el.addEventListener('pointerdown', (e) => {
    if ((e.pointerType === 'mouse' && e.button !== 0) || e.target.closest('button')) return;
    sx = e.clientX; sy = e.clientY;
    const pid = e.pointerId;
    clear();
    timer = setTimeout(() => {
      timer = null;
      const rows = [...el.parentNode.children].filter((c) => c.dataset && c.dataset.open === '1');
      const from = rows.indexOf(el);
      if (from < 0) return;
      const rects = rows.map((r) => r.getBoundingClientRect());
      const step = rows.length > 1 ? Math.abs(rects[1].top - rects[0].top) : rects[0].height;
      drag = { rows, from, to: from, rects, step, y0: sy };
      listDragging = true;
      try { el.setPointerCapture(pid); } catch (err) { /* nic */ }
      el.classList.add('dragging');
      rows.forEach((r) => { if (r !== el) r.classList.add('shift'); });
      if (navigator.vibrate) navigator.vibrate(12);
    }, 380);
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) clear(); return; }
    const dy = e.clientY - drag.y0;
    el.style.transform = `translateY(${dy}px)`;
    const mid = drag.rects[drag.from].top + drag.rects[drag.from].height / 2 + dy;
    let to = 0;
    drag.rows.forEach((r, j) => { if (j !== drag.from && drag.rects[j].top + drag.rects[j].height / 2 < mid) to++; });
    drag.to = to;
    drag.rows.forEach((r, j) => {
      if (j === drag.from) return;
      const adj = (j > drag.from && j <= to) ? -drag.step : (j < drag.from && j >= to) ? drag.step : 0;
      r.style.transform = adj ? `translateY(${adj}px)` : '';
    });
  });
  el.addEventListener('pointerup', () => finish(true));
  el.addEventListener('pointercancel', () => finish(false));
  el.addEventListener('touchmove', (e) => { if (drag && e.cancelable) e.preventDefault(); }, { passive: false });   // podczas przesuwania ekran się nie przewija
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
function renderListView(l) {
  const its = itemsOfList(l.id);
  const open = its.filter((i) => !i.done), done = its.filter((i) => i.done);
  const nameIn = h('input', { type: 'text', id: 'li-add', maxlength: '200', placeholder: T('Dodaj pozycję…'), autocomplete: 'off', enterkeyhint: 'done', 'aria-label': T('Dodaj pozycję…') });
  const qtyIn = h('input', { type: 'text', id: 'li-qty', maxlength: '30', placeholder: T('Ilość'), autocomplete: 'off', 'aria-label': T('Ilość') });
  const row = (it) => {
    const doer = member(it.doneBy), adder = member(it.by);
    const small = it.done ? (doer ? T('Odhaczone: {name}', { name: doer.name }) : '') : (adder ? T('od: {name}', { name: adder.name }) : '');
    const el = h('div', { class: 'card li' + (it.done ? ' done' : ''), 'data-open': it.done ? null : '1' },
      h('button', { class: 'licheck', 'aria-pressed': String(it.done), 'aria-label': (it.done ? T('Cofnij odhaczenie: {name}', { name: it.text }) : T('Odhacz: {name}', { name: it.text })), onclick: () => toggleListItem(it) }, it.done ? '✓' : ''),
      h('div', { class: 'body' },
        h('div', { class: 'title' }, it.text, it.qty ? h('span', { class: 'qty' }, ' · ' + it.qty) : null, small ? h('span', { class: 'sm' }, small) : null)),
      h('button', { class: 'rm', 'aria-label': T('Usuń: {name}', { name: it.text }), onclick: () => removeListItem(it) }, '✕'));
    if (!it.done && open.length > 1) attachReorder(el, it);   // przytrzymaj i przesuń: kolejność (priorytet)
    return el;
  };
  const again = [...new Set(done.map((i) => i.text))].slice(0, 8);
  return h('section', {},
    h('button', { class: 'btn ghost small', onclick: () => { openListId = null; render(); } }, '← ' + T('Listy')),
    h('h1', { style: 'margin-top:10px' }, l.name),
    h('p', { class: 'sub' }, its.length ? T('Zostało: {n}', { n: open.length }) : T('Lista jest pusta. Dodaj pierwszą pozycję.'),
      listWith(l) ? ' · 🔒 ' + T('z: {name}', { name: listWith(l) }) : null),
    h('form', { class: 'row li-add', onsubmit: (e) => { e.preventDefault(); addListItem(l, nameIn.value, qtyIn.value); } },
      nameIn, qtyIn, h('button', { type: 'submit', class: 'btn' }, T('Dodaj'))),
    open.length > 1 && h('p', { class: 'sub hint', style: 'margin:-6px 0 8px;font-size:.78rem' }, T('Przytrzymaj pozycję i przesuń, żeby zmienić kolejność.')),
    open.map(row),
    its.length > 0 && open.length === 0 && h('div', { class: 'empty' }, T('Wszystko odhaczone.')),
    done.length > 0 && h('h2', {}, T('Odhaczone')),
    done.map(row),
    again.length > 0 && h('div', {},
      h('p', { class: 'sub', style: 'margin:14px 0 6px' }, T('Dodaj ponownie:')),
      h('div', { class: 'chips' }, again.map((x) => h('button', { type: 'button', class: 'chip small', onclick: () => addListItem(l, x, (done.find((i) => i.text === x) || {}).qty) }, '+ ' + x)))),
    h('div', { class: 'row wrap', style: 'margin-top:18px' },
      done.length > 0 && h('button', { class: 'btn ghost small', onclick: () => clearDoneItems(l) }, T('Usuń odhaczone')),
      canManageList(l) && h('button', { class: 'btn ghost small', onclick: () => listForm(l) }, T('Zmień nazwę')),
      canManageList(l) && canPickPeople() && h('button', { class: 'btn ghost small', onclick: () => peopleDialog(l) }, T('Zmień osoby')),
      canManageList(l) && h('button', { class: 'btn danger small', onclick: () => deleteList(l) }, T('Usuń listę'))));
}
function renderLists() {
  ensureLists();
  const l = openListId && listOf(openListId);
  if (openListId && (!l || !listVisible(l))) openListId = null;
  return l ? renderListView(l) : renderListsOverview();
}

/* ---------- notatki (jedno pole tekstowe, np. wspólne hasła) ---------- */
/* Notatka ma tę samą widoczność co lista: dla wszystkich domowników albo tylko dla autora i wskazanych osób (baza ukrywa ją przed resztą,
   także przed rodzicami). Treść zmienia każdy, kto notatkę widzi; nazwę i usunięcie autor albo rodzic. Zapis treści jest automatyczny. */
const noteOf = (id) => (state.notes || []).find((n) => n.id === id) || null;
let notesFilter = '';   // kafelek jak w listach: '' = Wszyscy, inaczej id osoby; własny kafelek = tylko dla mnie
function ensureNotes() { state.notes = state.notes || []; }
function noteForm(note, init = tileInit('')) {
  const input = h('input', { type: 'text', id: 'note-name', maxlength: '80', value: note ? note.title : '', placeholder: T('np. Hasła'), required: true, autocomplete: 'off' });
  const pk = note ? { el: null, value: () => [] } : peoplePicker(init);
  openDialog(note ? T('Zmień nazwę notatki') : T('Nowa notatka'),
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      const title = input.value.trim();
      if (!title) return;
      ensureNotes();
      if (note) note.title = title;
      else { const n = { id: uid(), title, body: '', by: meId(), people: pk.value(), editBy: meId(), at: Date.now() }; state.notes.push(n); openNoteId = n.id; }
      save(); closeDialog(); render(); window.scrollTo(0, 0);
    } },
    h('label', { for: 'note-name' }, T('Nazwa notatki')), input,
    pk.el,
    h('div', { class: 'actions' }, cancelBtn(), h('button', { type: 'submit', class: 'btn' }, T('Zapisz')))));
  input.focus();
}function deleteNote(n) {
  confirmDelete(T('Usunąć notatkę „{name}” razem z całą treścią?', { name: n.title }), () => {
    state.notes = state.notes.filter((x) => x.id !== n.id);
    openNoteId = null; save(); render();
  });
}
function renderNotesOverview() {
  const people = listPeople();
  const tiled = people.length > 1;
  if (!tiled || (notesFilter && !people.some((m) => m.id === notesFilter))) notesFilter = '';
  const mine = state.notes.filter(listVisible);
  const countFor = (aud) => mine.filter((n) => inTile(n, aud)).length;
  const tile = (id, name, color, label) => { const c = countFor(id); return avatarBtn({ name: id && id === meId() ? `${name} ${T('(ja)')}` : name, color, label, count: c,
    aria: `${name}: ${c ? T('Notatki: {n}', { n: c }) : T('Brak notatek')}`, pressed: notesFilter === id, onclick: () => { notesFilter = id; render(); } }); };
  const shown = tiled ? mine.filter((n) => inTile(n, notesFilter)) : mine;
  const aud = tiled ? notesFilter : '';
  const who_ = aud ? member(aud) : null;
  return h('section', {},
    h('h1', {}, T('Notatki')),
    h('p', { class: 'sub' }, !aud ? T('Wspólne notatki domu, np. hasła. Każdy domownik może je czytać i zmieniać.')
      : aud === meId() ? T('Notatki tylko dla Ciebie.')
        : T('Notatki z osobą: {name}.', { name: who_ ? who_.name : '?' })),
    tiled && h('div', { class: 'avs', role: 'group', 'aria-label': T('Filtr osoby') },
      tile('', T('Wszyscy'), themeColor(), T('Wsz.')),
      people.map((m) => tile(m.id, m.name, m.color, initialOf(m.name)))),
    !shown.length && h('div', { class: 'empty' }, T('Nie ma jeszcze żadnej notatki.')),
    shown.map((n) => {
      const ed = member(n.editBy);
      return h('div', { class: 'card' },
        h('button', { class: 'body', onclick: () => { openNoteId = n.id; render(); window.scrollTo(0, 0); } },
          h('div', { class: 'title' }, n.title),
          h('div', { class: 'meta' }, n.body ? (n.at ? T('Zmieniono: {when}', { when: new Date(n.at).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' }) + (ed ? ', ' + ed.name : '') }) : T('Notatka')) : T('Pusta notatka'))),
        h('span', { 'aria-hidden': 'true' }, '›'));
    }),
    h('button', { class: 'btn', style: 'margin-top:12px', onclick: () => noteForm(null, tileInit(aud)) }, T('+ Nowa notatka')));
}
function renderNoteView(n) {
  const area = h('textarea', { id: 'note-body', class: 'note-body', rows: '14', maxlength: '20000', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off',
    placeholder: T('Wpisz tutaj treść notatki…'), 'aria-label': n.title });
  area.value = n.body || '';
  const stat = h('span', { class: 'sub', 'aria-live': 'polite' }, '');
  let timer = null;
  const commit = () => {
    clearTimeout(timer); timer = null;
    if (area.value === (n.body || '')) return;
    n.body = area.value; n.at = Date.now(); n.editBy = meId();
    save(); stat.textContent = T('Zapisano');
  };
  area.addEventListener('input', () => { stat.textContent = ''; clearTimeout(timer); timer = setTimeout(commit, 700); });
  area.addEventListener('blur', commit);
  const ed = member(n.editBy);
  return h('section', {},
    h('button', { class: 'btn ghost small', onclick: () => { commit(); openNoteId = null; render(); } }, '← ' + T('Notatki')),
    h('h1', { style: 'margin-top:10px' }, n.title),
    h('p', { class: 'sub' }, n.at ? T('Ostatnia zmiana: {name}', { name: ed ? ed.name : '?' }) : T('Notatka jest pusta.'),
      listWith(n) ? ' · 🔒 ' + T('z: {name}', { name: listWith(n) }) : null),
    area,
    h('div', { class: 'row wrap', style: 'margin-top:10px;align-items:center' },
      h('button', { class: 'btn ghost small', onclick: () => { commit(); copyText(n.body || ''); } }, T('Kopiuj całość')), stat),
    h('p', { class: 'sub hint', style: 'margin-top:14px' }, T('Zapisuje się samo. Notatka jest przechowywana w chmurze razem z resztą danych domu, ale nie jest szyfrowana osobnym hasłem.')),
    h('div', { class: 'row wrap', style: 'margin-top:18px' },
      canManageList(n) && h('button', { class: 'btn ghost small', onclick: () => { commit(); noteForm(n); } }, T('Zmień nazwę')),
      canManageList(n) && canPickPeople() && h('button', { class: 'btn ghost small', onclick: () => { commit(); peopleDialog(n); } }, T('Zmień osoby')),
      canManageList(n) && h('button', { class: 'btn danger small', onclick: () => deleteNote(n) }, T('Usuń notatkę'))));
}
function renderNotes() {
  ensureNotes();
  const n = openNoteId && noteOf(openNoteId);
  if (openNoteId && (!n || !listVisible(n))) openNoteId = null;
  return n ? renderNoteView(n) : renderNotesOverview();
}
/* Ikony dolnej listwy: jeden zestaw (kreska, zaokrąglone końce). */
const NAV_ICONS = {
  tasks: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M8 12.5l2.7 2.7L16 9.5' }]],
  plan: [['rect', { x: 4, y: 5, width: 16, height: 15, rx: 3 }], ['path', { d: 'M4 10h16M9 3v4M15 3v4' }]],
  lists: [['path', { d: 'M9 6h11M9 12h11M9 18h11' }], ['circle', { cx: 4.5, cy: 6, r: 1 }], ['circle', { cx: 4.5, cy: 12, r: 1 }], ['circle', { cx: 4.5, cy: 18, r: 1 }]],
  notes: [['path', { d: 'M6 3h9l4 4v14H6z' }], ['path', { d: 'M14 3v5h5M9 13h7M9 17h7' }]],
  meds: [['rect', { x: 3, y: 9, width: 18, height: 7, rx: 3.5, transform: 'rotate(-35 12 12.5)' }], ['path', { d: 'M9.3 8.2l5.4 7.6' }]],
  more: [['circle', { cx: 5.5, cy: 12, r: 1.2 }], ['circle', { cx: 12, cy: 12, r: 1.2 }], ['circle', { cx: 18.5, cy: 12, r: 1.2 }]],
  home: [['path', { d: 'M4 11l8-7 8 7v9H4z' }], ['path', { d: 'M10 20v-6h4v6' }]],
  settings: [['path', { d: 'M4 7h10M18 7h2M4 17h2M10 17h10' }], ['circle', { cx: 16, cy: 7, r: 2 }], ['circle', { cx: 8, cy: 17, r: 2 }]],
};
function navIcon(name) {
  return h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, (NAV_ICONS[name] || []).map(([tag, attrs]) => h(tag, attrs)));
}
let lastMore = 'notes';   // co pokazuje "Więcej": Notatki, Podział albo Ustawienia (12.23 c: Plan i Listy są na dolnej listwie)
/* Przełącznik u góry ekranów z "Więcej": Notatki | Podział | Ustawienia. Notatki to tryb (setMode), Podział i Ustawienia to karty. */
function openMore(t) {
  if (t === 'notes') { setMode('notes'); openNoteId = null; }
  else { setMode(''); tab = t; }
  lastMore = t;
}
function moreSwitcher() {
  const go = (t) => { openMore(t); render(); window.scrollTo(0, 0); };
  return h('div', { class: 'seg spaces', role: 'group', 'aria-label': T('Więcej') },
    h('button', { 'aria-pressed': String(notesMode), onclick: () => go('notes') }, T('Notatki')),
    h('button', { 'aria-pressed': String(!notesMode && tab === 'stats'), onclick: () => go('stats') }, T('Podział')),
    h('button', { 'aria-pressed': String(!notesMode && tab === 'home'), onclick: () => go('home') }, T('Ustawienia')));
}
function renderNav() {
  const adult = isParent() && !CARE;   // rodzic w domu: Dziś, Plan, Listy, Leki, Więcej (Notatki, Podział, Ustawienia)
  const items = [['tasks', 'tasks', T('Dziś')]];
  if (CARE) items.push(['plan', 'plan', T('Plan')], ['stock', 'meds', T('Leki')]);   // w przestrzeni osoby spoza domu: jej własne leki
  else if (adult) items.push(['plan', 'plan', T('Plan')], ['lists', 'lists', T('Listy')], ['meds', 'meds', T('Leki')]);
  else items.push(['plan', 'plan', T('Plan')], ['lists', 'lists', T('Listy')], ['notes', 'notes', T('Notatki')]);   // dziecko: Plan, Listy, Notatki na dolnej listwie
  if (adult) items.push(['more', 'more', T('Więcej')]);
  else items.push(['home', 'settings', T('Ustawienia')]);   // przy dziecku też Ustawienia (dawniej Dom)
  return items.map(([id, icon, label]) => {
    const inMode = medsMode || listsMode || notesMode;
    const current = id === 'meds' ? medsMode
      : id === 'lists' && adult ? listsMode
      : id === 'notes' && adult ? notesMode
      : id === 'more' ? notesMode || (!inMode && (tab === 'stats' || tab === 'home'))
      : !inMode && tab === id;
    return h('button', { 'aria-current': current ? 'page' : null, onclick: () => {
      if (id === 'meds') setMode('meds');
      else if (id === 'lists' && adult) { setMode('lists'); openListId = null; }
      else if (id === 'notes' && adult) { setMode('notes'); openNoteId = null; }
      else if (id === 'more') openMore(lastMore);
      else {
        if (inMode) setMode('');
        tab = id;
        if (id === 'lists') openListId = null;
        if (id === 'notes') openNoteId = null;
      }
      render(); window.scrollTo(0, 0);
    } }, navIcon(icon), h('span', {}, label));
  });
}
function render() {
  if (listDragging) return;   // trwa przesuwanie pozycji na liście: nie niszcz przesuwanego elementu (po upuszczeniu i tak przerysujemy)
  if (syncRotations()) saveLocal();   // bez chmury: osoba na dziś w zadaniach na zmianę
  const app = document.getElementById('app');
  const nav = document.getElementById('nav');
  if (state.members.length === 0) {
    app.replaceChildren(renderSetup());
    nav.replaceChildren(); nav.hidden = true;
    return;
  }
  if (CARE) { const p = state.members.find((m) => m.role === 'child'); if (p) Spaces.setName(p.name); }
  if (isPatientView()) {   // podopieczny: tylko duży ekran z lekiem, bez zakładek
    app.replaceChildren(renderPatient());
    nav.replaceChildren(); nav.hidden = true;
    return;
  }
  if (medsMode && isParent() && !CARE) {   // zakładka "Leki: bliska osoba": same leki, ale z dolną listwą, żeby dało się wrócić jednym dotknięciem
    app.replaceChildren(...[spaceSwitcher(), renderMedsMode()].filter(Boolean));
    nav.hidden = false;
    nav.replaceChildren(...renderNav());
    return;
  }
  if (notesMode && isParent() && !CARE) {   // Notatki (rodzic, w "Więcej"): dolna listwa zostaje
    lastMore = 'notes';
    app.replaceChildren(...[moreSwitcher(), spaceSwitcher(), renderNotes()].filter(Boolean));
    nav.hidden = false;
    nav.replaceChildren(...renderNav());
    return;
  }
  if (listsMode && isParent() && !CARE) {   // zakładka Listy (rodzic): wspólne listy domu, dolna listwa zostaje
    app.replaceChildren(...[spaceSwitcher(), renderLists()].filter(Boolean));
    nav.hidden = false;
    nav.replaceChildren(...renderNav());
    return;
  }
  if ((tab === 'stats' && (CARE || !isParent())) || (tab === 'stock' && (!isParent() || !CARE)) || ((tab === 'lists' || tab === 'notes') && (CARE || isParent()))) tab = 'tasks';
  nav.hidden = false;
  if (tab === 'stats' || tab === 'home') lastMore = tab;
  const view = tab === 'lists' ? renderLists() : tab === 'notes' ? renderNotes() : tab === 'stats' ? renderStats() : tab === 'stock' ? renderStock() : tab === 'home' ? renderHome() : tab === 'plan' ? renderPlan() : renderTasks();
  const head = isParent() && !CARE && (tab === 'stats' || tab === 'home') ? moreSwitcher() : spaceSwitcher();
  app.replaceChildren(...[head, view].filter(Boolean));
  nav.replaceChildren(...renderNav());
}

/* ---------- gest przesunięcia palcem: w lewo = dalej, w prawo = wstecz ---------- */
(function enableSwipe() {
  const area = document.getElementById('app');
  let start = null;
  const interactive = (el) => el && el.closest && el.closest('input, select, textarea, dialog');
  area.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || dlg.open || interactive(e.target)) { start = null; return; }
    const t = e.touches[0];
    start = { x: t.clientX, y: t.clientY, at: Date.now() };
  }, { passive: true });
  area.addEventListener('touchend', (e) => {
    if (!start || dlg.open) { start = null; return; }
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x, dy = t.clientY - start.y, dt = Date.now() - start.at;
    start = null;
    // wyraźnie poziomy, wystarczająco długi i szybki ruch (żeby nie mylić z przewijaniem)
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6 || dt > 800) return;
    const n = dx < 0 ? 1 : -1;
    let moved = false;
    if (tab === 'tasks') moved = shiftDay(n);
    else if (tab === 'plan') moved = shiftPlan(n);
    if (moved && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const sec = area.firstElementChild;
      if (sec) sec.classList.add(n > 0 ? 'slide-from-right' : 'slide-from-left');
    }
  }, { passive: true });
})();

/* ---------- start ---------- */
const idle = () => { const a = document.activeElement; return !document.hidden && !dlg.open && !(a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA')); };
Cloud.onUpdate = (statusOnly) => {
  if (statusOnly && tab !== 'home') return;
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA') && !dlg.open) return;   // nie psuj pisania
  render();
  if (!statusOnly) refreshAccount();
};
if (pruneOld()) save();
render();
Cloud.init();
refreshAccount();
setTimeout(() => { Push.resave().catch(() => {}); }, 5000);   // odśwież zapis subskrypcji push po synchronizacji
setInterval(() => {
  if (pruneOld()) save();
  if (medsMode) refreshRemote(false);
  if ((tab === 'tasks' || tab === 'plan' || isPatientView() || medsMode) && state.members.length && idle()) render();
}, 60000);   // przeliczanie „Zaraz” i „Spóźnione”
document.addEventListener('visibilitychange', () => {
  if (medsMode && !document.hidden) refreshRemote(true);
  if (idle() && (tab === 'tasks' || isPatientView())) render();
});
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
