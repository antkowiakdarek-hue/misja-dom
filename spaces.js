'use strict';
/* Przestrzenie: jedno urządzenie może mieć kilka domów (np. rodzina i leki dla mamy).
   Każda przestrzeń ma własne klucze w localStorage i własny dom w chmurze. Pierwsza ("main") używa dawnych kluczy bez przyrostka. */
const Spaces = (() => {
  const KEY = 'po-rowno-spaces';
  const fresh = () => ({ active: 'main', list: [{ id: 'main', kind: 'family', name: '' }] });
  function read() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && Array.isArray(s.list) && s.list.length) return s;
    } catch (e) { /* brak danych */ }
    return fresh();
  }
  const data = read();
  if (!data.list.some((x) => x.id === data.active)) data.active = data.list[0].id;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* tryb prywatny */ } };
  const cur = () => data.list.find((x) => x.id === data.active);
  return {
    get list() { return data.list; },
    get active() { return data.active; },
    get kind() { return cur().kind; },       // 'family' albo 'care'
    get name() { return cur().name || ''; },
    key(base, id = data.active) { return id === 'main' ? base : base + '-' + id; },
    setKind(kind) { if (cur().kind !== kind) { cur().kind = kind; save(); } },
    setName(name) { if (cur().name !== name) { cur().name = name; save(); } },
    add(kind) {
      const id = 's' + Date.now().toString(36);
      data.list.push({ id, kind, name: '' });
      data.active = id; save(); location.reload();
    },
    /* Usuwa aktywną przestrzeń z tego telefonu (pierwszej, "main", nie usuwa) i wraca do niej. */
    removeActive() {
      const id = data.active;
      if (id === 'main') return;
      ['po-rowno-v1', 'po-rowno-cloud-v1', 'po-rowno-snap-v1'].forEach((b) => { try { localStorage.removeItem(b + '-' + id); } catch (e) { /* nic */ } });
      data.list = data.list.filter((x) => x.id !== id);
      data.active = 'main'; save(); location.reload();
    },
    /* Dodaje przestrzeń bez przeładowania strony (przy odtwarzaniu domów z konta); zwraca jej id. */
    addQuiet(kind) { const id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); data.list.push({ id, kind, name: '' }); save(); return id; },
    setKindOf(id, kind) { const x = data.list.find((s) => s.id === id); if (x && x.kind !== kind) { x.kind = kind; save(); } },
    activateQuiet(id) { if (data.list.some((x) => x.id === id)) { data.active = id; save(); } },
    use(id) { if (id !== data.active && data.list.some((x) => x.id === id)) { data.active = id; save(); location.reload(); } },
  };
})();
