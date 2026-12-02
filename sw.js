// Service worker: network-first, z kopią offline.
const CACHE = 'po-rowno-v11';
const LANG_CACHE = 'po-rowno-lang';   // tu strona zapisuje wybrany język (pl/fr)
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'i18n.js', 'spaces.js', 'cloud.js', 'push.js', 'config.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== LANG_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Teksty powiadomień przychodzą z serwera po polsku; dla języka francuskiego tłumaczymy je tutaj. */
const FR_TITLES = [
  [/^Nowe zadanie do akceptacji: /, 'Nouvelle tâche à valider : '],
  [/^Prośba o przejęcie zadania: /, 'Demande de reprise de la tâche : '],
  [/^Nowe zadanie: /, 'Nouvelle tâche : '],
  [/^Teraz: /, 'Maintenant : '],
  [/^Spóźnione: /, 'En retard : '],
  [/^Nadal niezrobione: /, 'Toujours pas fait : '],
  [/^Potwierdzono: /, 'Validée : '],
  [/^Przejęto: /, 'Reprise : '],
  [/^Nie przejęto: /, 'Non reprise : '],
  [/^Odrzucono: /, 'Refusée : '],
  [/^Nikt nie przejął: /, 'Personne ne l’a reprise : '],
  [/^Brak potwierdzenia leku: /, 'Médicament non confirmé : '],
  [/^Kończy się lek: /, 'Bientôt plus de : '],
];
function frWhen(s) {   // "Dnia 30.11, godzina 12:00" / "Godzina 12:00" / "W ciągu dnia"
  return s
    .replace(/^Dnia (\d\d\.\d\d), godzina (\d\d:\d\d)/, 'Le $1, à $2')
    .replace(/^Dnia (\d\d\.\d\d)/, 'Le $1')
    .replace(/^Godzina (\d\d:\d\d)/, 'À $1')
    .replace(/^W ciągu dnia/, 'Dans la journée');
}
const FR_BODIES = [
  [/^(.*) prosi o przejęcie\. (.*)\. Odpowiedz do (\d\d:\d\d)$/, (m, a, w, u) => `${a} demande de reprendre cette tâche. ${frWhen(w)}. Réponds avant ${u}`],
  [/^(.*) przesyła zadanie\. (.*)$/, (m, a, w) => `${a} t’envoie une tâche. ${frWhen(w)}`],
  [/^Zadanie przejęte przez (.*)\. (.*)$/, (m, a, w) => `Tâche reprise par ${a}. ${frWhen(w)}`],
  [/^Czas na to zadanie \((\d\d:\d\d)\)$/, (m, h) => `C’est l’heure de cette tâche (${h})`],
  [/^Miało być zrobione o (\d\d:\d\d)$/, (m, h) => `Elle devait être faite à ${h}`],
  [/^Zadanie wspólne miało być zrobione o (\d\d:\d\d)$/, (m, h) => `La tâche commune devait être faite à ${h}`],
  [/^(.*): miało być zrobione o (\d\d:\d\d)$/, (m, a, h) => `${a} : devait être faite à ${h}`],
  [/^Spóźnione o (\d+) min \(miało być zrobione o (\d\d:\d\d)\)$/, (m, n, h) => `En retard de ${n} min (devait être faite à ${h})`],
  [/^(.*): lek miał być wzięty o (\d\d:\d\d)$/, (m, a, h) => `${a} : le médicament devait être pris à ${h}`],
  [/^Wystarczy na ok\. (\d+) dni \(zostało ([\d.]+) tabl\.\)\. Czas na receptę\.$/, (m, n, s) => `Il en reste pour environ ${n} jours (${s} comprimés). Pense à l’ordonnance.`],
  [/^Wystarczy na ok\. (\d+) dni \(zostało porcji: ([\d.]+)\)\. Czas na receptę\.$/, (m, n, s) => `Il en reste pour environ ${n} jours (${s} portions). Pense à l’ordonnance.`],
  [/^Zadanie zostaje u Ciebie\.$/, () => 'La tâche reste chez toi.'],
  [/^Zadanie nie zostało potwierdzone\.$/, () => 'La tâche n’a pas été validée.'],
];
function trFr(d) {
  const out = { ...d };
  for (const [re, to] of FR_TITLES) if (d.title && re.test(d.title)) { out.title = d.title.replace(re, to); break; }
  if (d.title === 'Misja: Dom') out.title = 'Mission : Maison';
  if (d.body) {
    out.body = frWhen(d.body);   // sam opis terminu: "Godzina 18:00", "Dnia 30.11", "W ciągu dnia"
    for (const [re, fn] of FR_BODIES) if (re.test(d.body)) { out.body = d.body.replace(re, fn); break; }
  }
  return out;
}
async function pushLang() {
  try {
    const c = await caches.open(LANG_CACHE);
    const r = await c.match('lang');
    return r ? (await r.text()).trim() : 'pl';
  } catch (err) { return 'pl'; }
}

/* Powiadomienia push. Każde zdarzenie push musi pokazać powiadomienie (wymóg iOS). */
self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let d = {};
    try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
    if ((await pushLang()) === 'fr') d = trFr(d);
    await showPush(d);
  })());
});
function showPush(d) {
  return self.registration.showNotification(d.title || 'Misja: Dom', {
    body: d.body || '',
    tag: d.tag || undefined,
    icon: 'icon-192.png',
    badge: 'icon-192.png',
    data: { url: d.url || './' },
  });
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow(url);
    })
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('index.html')))
  );
});
