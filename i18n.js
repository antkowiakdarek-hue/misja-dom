'use strict';
/* Języki aplikacji: polski (domyślny) i francuski.
   T('polski tekst', {zmienna}) zwraca tekst w wybranym języku. Klucz = polski tekst, więc po polsku nic się nie zmienia,
   a brakujący wpis w słowniku po prostu pokaże polski tekst. Zmiana języka zapisuje wybór i przeładowuje aplikację. */
const I18N = (() => {
  const KEY = 'po-rowno-lang';
  const CACHE = 'po-rowno-lang';   // service worker czyta stąd język, żeby tłumaczyć powiadomienia push
  const LANGS = [['pl', 'Polski'], ['fr', 'Français']];
  let lang = 'pl';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'pl' || saved === 'fr') lang = saved;
    else if (/^fr/i.test(navigator.language || '')) lang = 'fr';
  } catch (e) { /* brak dostępu do localStorage: zostaje polski */ }

  const FR = {
    // role, ciężar, powtarzanie
    'Lekkie': 'Léger', 'Średnie': 'Moyen', 'Ciężkie': 'Lourd',
    'Codziennie': 'Tous les jours', 'Wybrane dni tygodnia': 'Certains jours de la semaine',
    'Raz w tygodniu (dowolny dzień)': 'Une fois par semaine (n’importe quel jour)', 'Jednorazowo': 'Une seule fois',
    'Raz w tygodniu': 'Une fois par semaine', 'Pn–Pt': 'Lu–Ve',
    // zadania na zmianę (rotacja)
    'Co tydzień': 'Chaque semaine', 'Za każdym razem (kolejny dzień z zadaniem)': 'À chaque fois (jour suivant avec la tâche)',
    'na zmianę: {names}': 'à tour de rôle : {names}', 'Kto po kolei?': 'Qui, à tour de rôle ?',
    'Kiedy zmienia się osoba?': 'Quand change-t-on de personne ?', 'Kto po kolei? Dotknij osób w kolejności.': 'Qui, à tour de rôle ? Touchez les personnes dans l’ordre.',
    'Na zmianę (kilka osób po kolei, w kółko)': 'À tour de rôle (plusieurs personnes, en boucle)', 'Wybierz co najmniej dwie osoby.': 'Choisissez au moins deux personnes.',
    'W tym tygodniu: {a}, w następnym: {b}. Potem od nowa, w kółko.': 'Cette semaine : {a}, la semaine prochaine : {b}. Puis on recommence, en boucle.',
    'Teraz: {a}, następnym razem: {b}. Potem od nowa, w kółko.': 'Maintenant : {a}, la prochaine fois : {b}. Puis on recommence, en boucle.',
    // zajęcia dodatkowe
    '{name} ma wtedy zajęcia: {list}. Zmień godzinę albo wyślij mimo to.': '{name} a une activité à ce moment-là : {list}. Changez l’heure ou envoyez quand même.',
    'Plan lekcji i zajęcia': 'Emploi du temps et activités', 'Plan i zajęcia wpisuje dziecko, Ty masz wgląd.': 'L’enfant saisit son emploi du temps et ses activités, vous pouvez les consulter.',
    'Godziny w szkole, droga do domu i zajęcia dodatkowe (np. treningi). Aplikacja ostrzeże, gdy zadanie na nie wypada.': 'Heures d’école, trajet du retour et activités (p. ex. entraînements). L’application vous prévient si une tâche tombe pendant ce temps.',
    '+ Zajęcia dodatkowe ({name})': '+ Activité ({name})', 'np. Trening piłki': 'p. ex. Entraînement de foot',
    'Godzina końca musi być późniejsza niż początku.': 'L’heure de fin doit être après l’heure de début.',
    'Jakie zajęcia?': 'Quelle activité ?', 'Od': 'De', 'Do': 'À', 'Usunąć zajęcia „{name}”?': 'Supprimer l’activité « {name} » ?',
    'Zajęcia dodatkowe: {name}': 'Activité : {name}', 'Edytuj zajęcia': 'Modifier l’activité', 'Zajęcia dodatkowe': 'Activités',
    'Na zmianę': 'À tour de rôle', 'Wybierz co najmniej dwie osoby albo wyłącz „Na zmianę”.': 'Choisissez au moins deux personnes ou désactivez « À tour de rôle ».',
    'Rodzic': 'Parent', 'Dziecko': 'Enfant', 'rodzic': 'parent',
    // przykładowe zadania
    'Odkurzyć i umyć podłogi': 'Passer l’aspirateur et laver les sols', 'Opróżnić zmywarkę': 'Vider le lave-vaisselle',
    'Nakarmić koty': 'Nourrir les chats', 'Wynieść śmieci': 'Sortir les poubelles', 'Zrobić pranie': 'Faire la lessive',
    'Zakupy na tydzień': 'Courses de la semaine',
    // czas
    'dziś': 'aujourd’hui', 'dzisiaj': 'aujourd’hui', 'jutro': 'demain',
    'Dziś': 'Aujourd’hui', 'Wczoraj': 'Hier', 'Jutro': 'Demain', 'Historia': 'Historique',
    'o {time}': 'à {time}', 'Odpowiedz do {time}.': 'Réponds avant {time}.',
    // plan lekcji
    ' (w dniach: {days})': ' (les jours : {days})',
    '{name} jest wtedy w szkole{days}: lekcje {start}–{end}, w domu ok. {home}. Zmień godzinę albo wyślij mimo to.':
      '{name} est alors à l’école{days} : cours de {start} à {end}, à la maison vers {home}. Change l’heure ou envoie quand même.',
    'nie wpisano planu': 'emploi du temps non saisi', 'bez lekcji': 'pas de cours', ' (różne godziny)': ' (horaires variables)',
    'droga {n} min': 'trajet {n} min',
    'Dodaj swój plan lekcji, żeby aplikacja ostrzegała, gdy zadanie wypada w szkole.': 'Ajoute ton emploi du temps pour que l’appli te prévienne quand une tâche tombe pendant les cours.',
    ': szkoła {start}–{end}, w domu ok. {home}': ' : école {start}–{end}, à la maison vers {home}', ': bez lekcji': ' : pas de cours',
    ' {start}–{end}, w domu ok. {home}': ' {start}–{end}, à la maison vers {home}', ' bez lekcji': ' pas de cours',
    'Plan lekcji: {name}': 'Emploi du temps : {name}', 'Plan lekcji': 'Emploi du temps',
    'Droga do domu: {n} min.': 'Trajet jusqu’à la maison : {n} min.', 'Dni wolne: {list}.': 'Jours libres : {list}.',
    'Zamknij': 'Fermer', 'Wolne od': 'Libre à partir du', 'Wolne do': 'Libre jusqu’au',
    'Lekcje w dniu {day}': 'Cours le {day}', 'Początek {day}': 'Début {day}', 'Koniec {day}': 'Fin {day}',
    '{day}: godzina końca musi być późniejsza niż początku.': '{day} : l’heure de fin doit être après l’heure de début.',
    'Zaznacz dni z lekcjami i wpisz, od której do której jesteś w szkole.': 'Coche les jours de cours et indique de quelle heure à quelle heure tu es à l’école.',
    'Kopiuj poniedziałek na Wt–Pt': 'Copier le lundi sur Ma–Ve',
    'Ile minut zajmuje droga do domu?': 'Combien de minutes dure le trajet jusqu’à la maison ?',
    'Dni wolne od szkoły (ferie, święta)': 'Jours sans école (vacances, jours fériés)',
    'Wybierz poprawny zakres dat (od ≤ do).': 'Choisis une période valide (début ≤ fin).',
    'Plan wpisuje dziecko, Ty masz wgląd.': 'C’est l’enfant qui saisit l’emploi du temps, tu peux le consulter.',
    'Godziny w szkole i droga do domu. Aplikacja ostrzeże, gdy zadanie wypada w czasie lekcji.': 'Horaires à l’école et trajet jusqu’à la maison. L’appli te préviendra quand une tâche tombe pendant les cours.',
    'Pokaż': 'Afficher', 'Edytuj': 'Modifier', 'Dodaj': 'Ajouter',
    // przekazywanie
    'Za późno': 'Trop tard', 'Do terminu zostało mniej niż {n} minut, więc zadanie zostaje u Ciebie.': 'Il reste moins de {n} minutes avant l’échéance, la tâche reste donc chez toi.',
    'Brak adresata': 'Aucun destinataire', 'W domu nie ma nikogo innego, komu można przekazać zadanie.': 'Il n’y a personne d’autre à qui passer la tâche.',
    'Uwaga: szkoła': 'Attention : école',
    '{name} jest wtedy w szkole: lekcje {start}–{end}, w domu ok. {home}. Prośba i tak może zostać wysłana, ale {name} może nie zdążyć odpowiedzieć.':
      '{name} est alors à l’école : cours de {start} à {end}, à la maison vers {home}. Tu peux quand même envoyer la demande, mais {name} n’aura peut-être pas le temps de répondre.',
    'Wyślij mimo to': 'Envoyer quand même', 'Wybierz kogoś innego': 'Choisir quelqu’un d’autre',
    'Przekaż zadanie': 'Transférer la tâche',
    '„{title}” ({time}, {day}). Wybierz, kto ma je przejąć.': '« {title} » ({time}, {day}). Choisis qui doit la reprendre.',
    'Zadanie zostaje u Ciebie, dopóki ktoś go nie przejmie. Adresat może odpowiedzieć do {time}; bez odpowiedzi albo po odrzuceniu zadanie zostaje u Ciebie. Przekazanie dotyczy tylko tego dnia.':
      'La tâche reste chez toi tant que personne ne la reprend. Le destinataire peut répondre jusqu’à {time} ; sans réponse ou en cas de refus, la tâche reste chez toi. Le transfert ne concerne que ce jour.',
    // okna
    'Anuluj': 'Annuler', 'Tak, usuń': 'Oui, supprimer', 'Na pewno?': 'Vraiment ?',
    'Kim jesteś?': 'Qui es-tu ?', 'Wybierz swój profil w Ustawieniach, żeby odhaczać zadania.': 'Choisis ton profil dans les Réglages pour pouvoir cocher les tâches.',
    'Kto to zrobił?': 'Qui l’a fait ?',
    // formularz zadania
    'np. Opróżnić zmywarkę': 'ex. Vider le lave-vaisselle', 'Dni tygodnia': 'Jours de la semaine', 'Ciężar zadania': 'Effort de la tâche',
    'O której godzinie?': 'À quelle heure ?', 'W które dni?': 'Quels jours ?', 'Data (puste = do skutku)': 'Date (vide = jusqu’à ce que ce soit fait)',
    'Pominięte dni (dotknij, żeby przywrócić)': 'Jours ignorés (touche pour rétablir)',
    'Zapisz': 'Enregistrer', 'Dla wszystkich (wspólne)': 'Pour tous (commun)',
    'To zadanie czeka na potwierdzenie.': 'Cette tâche attend une validation.',
    'To zadanie wymaga potwierdzenia: {who}. Do tego czasu będzie blade i bez przypomnień.': 'Cette tâche doit être validée par : {who}. D’ici là elle apparaît en pâle et sans rappels.',
    'To zadanie jest tylko dla Ciebie: bez potwierdzenia, przypomni Ci o sobie.': 'Cette tâche est seulement pour toi : sans validation, elle te le rappellera.',
    'Wyślij do potwierdzenia': 'Envoyer pour validation', '{label} mimo to': '{label} quand même',
    'Wybierz dni': 'Choisis les jours', 'Zaznacz przynajmniej jeden dzień tygodnia.': 'Coche au moins un jour de la semaine.',
    'Co trzeba zrobić?': 'Que faut-il faire ?', 'Dla kogo?': 'Pour qui ?', 'Jak często?': 'À quelle fréquence ?',
    'Ile wysiłku to wymaga?': 'Quel effort cela demande-t-il ?', 'Usuń': 'Supprimer', 'Wycofaj': 'Retirer',
    'Nowe zadanie': 'Nouvelle tâche', 'Edytuj zadanie': 'Modifier la tâche',
    'Domownik': 'Membre de la maison', 'Imię': 'Prénom', 'Rola': 'Rôle',
    'Usunąć {name}? Jego wcześniejsze wpisy znikną z podziału.': 'Supprimer {name} ? Ses anciennes entrées disparaîtront du partage.',
    // chmura
    'Zsynchronizowano': 'Synchronisé', 'Synchronizacja…': 'Synchronisation…',
    'Brak internetu. Zmiany wyślą się później.': 'Pas d’internet. Les changements seront envoyés plus tard.',
    'Błąd synchronizacji': 'Erreur de synchronisation', 'Utracono dostęp do domu': 'Accès à la maison perdu',
    'W Supabase włącz „Allow anonymous sign-ins” (Authentication → Sign In / Providers).': 'Dans Supabase, active « Allow anonymous sign-ins » (Authentication → Sign In / Providers).',
    'Brak połączenia z internetem lub z Supabase.': 'Pas de connexion à internet ou à Supabase.', 'Nieznany błąd.': 'Erreur inconnue.',
    'Chwileczkę…': 'Un instant…', 'Nie udało się': 'Échec',
    'Skopiowano': 'Copié', 'Kod jest w schowku.': 'Le code est dans le presse-papiers.', 'Kod': 'Code',
    'Brak profili': 'Aucun profil', 'Poproś rodzica, żeby dodał Twoje imię w Ustawieniach.': 'Demande à un parent d’ajouter ton prénom dans les Réglages.',
    'Najpierw dodaj domowników.': 'Ajoute d’abord les membres de la maison.',
    'Zapisywanie…': 'Enregistrement…', 'Kim jesteś na tym urządzeniu?': 'Qui es-tu sur cet appareil ?',
    'Dzięki temu zadania odhaczysz jako ta osoba.': 'Ainsi tu cocheras les tâches en tant que cette personne.',
    'np. K7M2QX9A': 'ex. K7M2QX9A', 'Dołącz do wspólnego domu': 'Rejoindre la maison partagée', 'Dołączanie…': 'Connexion…',
    'Dane z tego urządzenia zostaną zastąpione danymi wspólnego domu.': 'Les données de cet appareil seront remplacées par celles de la maison partagée.',
    'Tak, dołącz': 'Oui, rejoindre', 'Kod zaproszenia (od rodzica)': 'Code d’invitation (donné par un parent)', 'Dołącz': 'Rejoindre',
    'Kopiuj': 'Copier', 'Wspólny dom': 'Maison partagée',
    'Synchronizacja między telefonami nie jest jeszcze skonfigurowana (instrukcja w folderze po-rowno-setup).': 'La synchronisation entre téléphones n’est pas encore configurée (instructions dans le dossier po-rowno-setup).',
    'Połącz telefony domowników, żeby wszyscy widzieli ten sam plan dnia.': 'Relie les téléphones de la famille pour que tout le monde voie le même planning.',
    'Tworzenie domu…': 'Création de la maison…', 'Utwórz wspólny dom': 'Créer une maison partagée', 'Dołącz kodem': 'Rejoindre avec un code',
    'To urządzenie ({role})': 'Cet appareil ({role})', 'Nie wybrano profilu': 'Aucun profil choisi', 'Zmień': 'Changer', 'Wybierz': 'Choisir',
    'Kod dla rodziców': 'Code pour les parents', 'Kod dla dzieci (widzą tylko swoje zadania)': 'Code pour les enfants (ils ne voient que leurs tâches)',
    'Spróbuj ponownie': 'Réessayer',
    'To urządzenie przestanie się synchronizować i dostawać powiadomienia. Dane zostaną tu jako kopia lokalna.': 'Cet appareil ne se synchronisera plus et ne recevra plus de notifications. Les données resteront ici en copie locale.',
    'Tak, odłącz': 'Oui, déconnecter', 'Odłącz to urządzenie': 'Déconnecter cet appareil',
    // informacje, język
    'Odświeżanie…': 'Actualisation…', 'sprawdzanie…': 'vérification…', 'brak': 'aucun', 'brak danych': 'pas de données',
    'Informacje': 'Informations', 'Wersja aplikacji:': 'Version de l’appli :', 'Pamięć podręczna (service worker):': 'Cache (service worker) :',
    'Odśwież aplikację': 'Actualiser l’appli', 'Język': 'Langue',
    // wygląd
    'Wygląd': 'Apparence', 'Wygląd zmienia się tylko na tym telefonie.': 'L’apparence ne change que sur ce téléphone.',
    'Tryb': 'Mode', 'Auto': 'Auto', 'Jasny': 'Clair', 'Ciemny': 'Sombre', 'Motyw kolorów': 'Thème de couleurs',
    'Leśny': 'Forêt', 'Morski': 'Mer', 'Fioletowy': 'Violet', 'Słoneczny': 'Soleil', 'Misja': 'Mission', 'Więcej': 'Plus',
    'Jeszcze {n} i misja zaliczona!': 'Encore {n} et la mission est accomplie !', 'Misja zaliczona!': 'Mission accomplie !',
    '{names} ma coś do zrobienia.': '{names} a encore quelque chose à faire.', '{names} mają coś do zrobienia.': '{names} ont encore des choses à faire.',
    'i': 'et', '+{n} pkt': '+{n} pts', 'zadań': 'tâches', 'Wsz.': 'Tous', '{name}: zostało {n}': '{name} : il reste {n}',
    'Rozmiar tekstu': 'Taille du texte', 'Normalny': 'Normal', 'Większy': 'Plus grand', 'Największy': 'Très grand',
    'Wszystko wzięte': 'Tout est pris',
    'Zostało: {n}': 'Reste : {n}', 'Wszystko zrobione': 'Tout est fait', 'Brak zadań': 'Aucune tâche',
    // powiadomienia
    'Powiadomienia': 'Notifications', 'Telefon da znać o nowym zadaniu i gdy zadanie jest spóźnione.': 'Le téléphone te prévient d’une nouvelle tâche et quand une tâche est en retard.',
    'Najpierw wybierz swój profil powyżej, żeby powiadomienia trafiały do Ciebie.': 'Choisis d’abord ton profil ci-dessus pour recevoir les notifications.',
    'Na iPhonie powiadomienia działają tylko z aplikacji dodanej do ekranu początkowego (Safari → Udostępnij → Dodaj do ekranu początkowego, iOS 16.4 lub nowszy). Otwórz aplikację z ikony i włącz je tam.':
      'Sur iPhone, les notifications ne fonctionnent que si l’appli est ajoutée à l’écran d’accueil (Safari → Partager → Sur l’écran d’accueil, iOS 16.4 ou plus récent). Ouvre l’appli depuis l’icône et active-les là.',
    'Ta przeglądarka nie obsługuje powiadomień push. Na Androidzie użyj Chrome.': 'Ce navigateur ne gère pas les notifications push. Sur Android, utilise Chrome.',
    'Powiadomienia są zablokowane. Odblokuj je w ustawieniach telefonu (iPhone: Ustawienia → Powiadomienia → Misja Dom; Android: ustawienia aplikacji → Powiadomienia).':
      'Les notifications sont bloquées. Débloque-les dans les réglages du téléphone (iPhone : Réglages → Notifications → Misja Dom ; Android : réglages de l’appli → Notifications).',
    'Włączanie powiadomień…': 'Activation des notifications…', 'Włącz powiadomienia': 'Activer les notifications',
    '✓ Powiadomienia włączone na tym urządzeniu': '✓ Notifications activées sur cet appareil',
    'Pokaż testowe': 'Afficher un test', 'Wyłączanie…': 'Désactivation…', 'Wyłącz': 'Désactiver',
    'Zgoda na powiadomienia nie została udzielona.': 'L’autorisation des notifications n’a pas été accordée.',
    'Tak będą wyglądać powiadomienia.': 'Voilà à quoi ressembleront les notifications.',
    // start
    'Imię domownika': 'Prénom du membre', 'Misja: Dom': 'Mission : Maison',
    'Plan dnia domu: rodzic układa zadania z godzinami, dzieci widzą swoje. Zacznij od dodania domowników.': 'Le planning de la maison : les parents organisent les tâches avec des horaires, les enfants voient les leurs. Commence par ajouter les membres de la maison.',
    'Dodaj przykładowe zadania (odkurzanie, zmywarka, koty…)': 'Ajouter des tâches d’exemple (aspirateur, lave-vaisselle, chats…)',
    'Zaczynamy': 'C’est parti', 'Ktoś z domowników już założył dom?': 'Quelqu’un de la famille a déjà créé la maison ?', 'Mam kod zaproszenia': 'J’ai un code d’invitation',
    // usuwanie
    'Usunąć zadanie „{title}”?': 'Supprimer la tâche « {title} » ?', 'Zniknie z kolejnych tygodni.': 'Elle disparaîtra des semaines suivantes.',
    'Historia wykonanych zadań zostanie.': 'L’historique des tâches faites est conservé.',
    'Usunąć zadanie?': 'Supprimer la tâche ?', '„{title}” powtarza się. Co chcesz usunąć?': '« {title} » se répète. Que veux-tu supprimer ?',
    'Tylko {day}': 'Seulement {day}', 'Całe zadanie (wszystkie dni)': 'Toute la tâche (tous les jours)',
    // potwierdzanie
    'Za późno na przejęcie': 'Trop tard pour la reprendre', 'Do terminu zostało mniej niż {n} minut, więc zadanie zostaje u nadawcy.': 'Il reste moins de {n} minutes avant l’échéance, la tâche reste donc chez l’expéditeur.',
    'Ktoś': 'Quelqu’un', 'Zadanie od: {name}': 'Tâche de : {name}',
    '{name} prosi o przejęcie: „{title}” ({schedule}{when}).{until}': '{name} demande de reprendre : « {title} » ({schedule}{when}).{until}',
    '{name} proponuje: „{title}” ({schedule}{when}).': '{name} propose : « {title} » ({schedule}{when}).',
    'Przejąć zadanie?': 'Reprendre la tâche ?', 'Potwierdzić zadanie?': 'Valider la tâche ?', 'Przejmij': 'Reprendre', 'Potwierdź': 'Valider',
    'Odrzuć (zadanie zostaje u nadawcy)': 'Refuser (la tâche reste chez l’expéditeur)', 'Odrzuć (autor dostanie informację)': 'Refuser (l’auteur sera prévenu)',
    'Wycofać prośbę o przejęcie „{title}”? Zadanie zostanie u Ciebie.': 'Retirer la demande de reprise de « {title} » ? La tâche reste chez toi.',
    'Wycofać propozycję „{title}”?': 'Retirer la proposition « {title} » ?', 'Tak, wycofaj': 'Oui, retirer',
    'bez godziny': 'sans heure', 'Czeka na potwierdzenie: {title}': 'En attente de validation : {title}',
    'Prośba o przejęcie': 'Demande de reprise', 'Czeka na potwierdzenie': 'En attente de validation', 'od:': 'de :',
    'odpowiedz do {time}': 'réponds avant {time}', 'potwierdza: {who}': 'valide : {who}',
    'Odrzucić prośbę o przejęcie „{title}”? Zadanie zostanie u nadawcy.': 'Refuser la demande de reprise de « {title} » ? La tâche reste chez l’expéditeur.',
    'Odrzucić propozycję „{title}”? Autor dostanie informację.': 'Refuser la proposition « {title} » ? L’auteur sera prévenu.',
    'Tak, odrzuć': 'Oui, refuser', 'Odrzuć': 'Refuser',
    // Dziś
    'Poprzedni dzień': 'Jour précédent', 'Następny dzień': 'Jour suivant',
    'Spóźnione': 'En retard', 'Niezrobione': 'Pas fait', 'Zaraz': 'Bientôt',
    'w tygodniu': 'cette semaine', 'w ciągu dnia': 'dans la journée', 'zadanie usunięte': 'tâche supprimée', 'ktoś': 'quelqu’un',
    'Przekazanie czeka: {name}': 'Transfert en attente : {name}',
    'Edytuj: {title}': 'Modifier : {title}', 'Przekaż zadanie: {title}': 'Transférer la tâche : {title}', 'Przekaż komuś': 'Transférer à quelqu’un',
    'Usuń zadanie: {title}': 'Supprimer la tâche : {title}', 'Usuń zadanie': 'Supprimer la tâche', 'Cofnij': 'Annuler', 'Zrobione': 'Fait',
    'Dziś w domu': 'Aujourd’hui à la maison', 'Cześć, {name}': 'Salut {name}', 'Moje zadania': 'Mes tâches',
    'Brak zadań tego dnia.': 'Aucune tâche ce jour-là.', 'Nic nie zaplanowano na ten dzień.': 'Rien de prévu ce jour-là.',
    'Brak zadań na dziś. Dodaj plan przyciskiem +.': 'Aucune tâche aujourd’hui. Ajoute-en avec le bouton +.', 'Na dziś nic do zrobienia.': 'Rien à faire aujourd’hui.',
    'Historia z ostatnich {n} dni. Starsze dni usuwają się automatycznie.': 'Historique des {n} derniers jours. Les jours plus anciens sont supprimés automatiquement.',
    'Filtr osoby': 'Filtre par personne', 'Wszyscy': 'Tout le monde',
    'Nie wybrano Twojego profilu.': 'Ton profil n’est pas choisi.', 'Wybierz, kim jesteś': 'Choisis qui tu es',
    'Do potwierdzenia ({n})': 'À valider ({n})', '{done} z {total} zrobione': '{done} sur {total} faites',
    'Do zrobienia': 'À faire', 'Zaplanowane': 'Prévues', 'Dodaj zadanie': 'Ajouter une tâche',
    // Podział
    'Podział': 'Partage',
    'Na razie pusto. Pierwsze odhaczone zadanie pojawi się tutaj.': 'Rien pour l’instant. La première tâche cochée apparaîtra ici.',
    'Dodaj kolejnych domowników, żeby zobaczyć podział.': 'Ajoute d’autres membres pour voir le partage.',
    '{name} ma na razie najmniej punktów ({pct}%). Może przejąć coś z ciężkich zadań?': '{name} a pour l’instant le moins de points ({pct} %). Peut-être reprendre une tâche lourde ?',
    'Podział wygląda uczciwie. Tak trzymać!': 'Le partage semble équitable. Continue comme ça !',
    'Punkty zależą od wysiłku zadania, nie od liczby odhaczeń.': 'Les points dépendent de l’effort de la tâche, pas du nombre de coches.',
    'Ten tydzień': 'Cette semaine', 'Ostatnie 2 tygodnie': '2 dernières semaines', '{p} pkt · {pct}%': '{p} pts · {pct} %', 'Ostatnio zrobione': 'Faites récemment',
    // Dom
    'Dom': 'Maison', 'Domownicy i ustawienia.': 'Membres de la maison et réglages.', 'Twoje urządzenie i ustawienia.': 'Ton appareil et tes réglages.',
    'Domownicy': 'Membres', 'Imię nowego domownika': 'Prénom du nouveau membre', 'Dane': 'Données',
    'Wszystkie dane (domownicy, zadania, historia) zostaną skasowane z tego urządzenia.': 'Toutes les données (membres, tâches, historique) seront effacées de cet appareil.',
    'Usuń wszystkie dane': 'Supprimer toutes les données',
    // Plan
    '{title} (czeka na potwierdzenie)': '{title} (en attente de validation)', 'Dodaj zadanie na {date}': 'Ajouter une tâche le {date}', 'Brak zadań': 'Aucune tâche',
    'Wstecz': 'Retour', 'Dalej': 'Suivant', 'W ciągu tygodnia': 'Dans la semaine', 'bez konkretnego dnia': 'sans jour précis',
    '{day} {month}, zadań: {n}': '{day} {month}, tâches : {n}', '+ Dodaj zadanie na ten dzień': '+ Ajouter une tâche ce jour-là',
    'Plan': 'Planning',
    'Zadania na kolejne dni. Dotknij zadania, żeby je zmienić, albo „+”, żeby dodać nowe.': 'Les tâches des prochains jours. Touche une tâche pour la modifier, ou « + » pour en ajouter.',
    'Twoje zadania na kolejne dni.': 'Tes tâches des prochains jours.', '7 dni': '7 jours', '30 dni': '30 jours', 'Tydzień': 'Semaine', 'Miesiąc': 'Mois', 'Dni': 'Jours', 'Zakres': 'Période',
    // przestrzeń "Leki"
    'Opiekun': 'Aidant', 'Podopieczny': 'Personne aidée', '{n} tabl.': '{n} cp.',
    'Brak podopiecznego': 'Aucune personne aidée', 'Najpierw dodaj osobę, która bierze leki (Ustawienia → Osoby).': 'Ajoute d’abord la personne qui prend les médicaments (Réglages → Personnes).',
    'np. Metformina': 'ex. Metformine', 'np. 500 mg': 'ex. 500 mg', 'np. z posiłkiem': 'ex. pendant le repas', 'puste = nie liczymy': 'vide = pas de suivi',
    'Godzina {n}': 'Heure {n}', 'Usuń godzinę': 'Supprimer l’heure', 'Dodaj przynajmniej jedną godzinę.': 'Ajoute au moins une heure.',
    'Nazwa leku': 'Nom du médicament', 'Dawka': 'Dose', 'Uwaga': 'Remarque', 'O jakich godzinach?': 'À quelles heures ?', '+ Dodaj godzinę': '+ Ajouter une heure',
    'Ostatni dzień kuracji (puste = bez końca)': 'Dernier jour du traitement (vide = sans fin)', 'Ile tabletek na raz?': 'Combien de comprimés à la fois ?',
    'Zapas (tabletek)': 'Stock (comprimés)', 'Ostrzegaj, gdy starczy na tyle dni lub mniej': 'Prévenir quand il y en a pour ce nombre de jours ou moins',
    'Usunąć lek „{name}” wraz z godzinami?': 'Supprimer le médicament « {name} » avec ses horaires ?', 'Edytuj lek': 'Modifier le médicament', 'Nowy lek': 'Nouveau médicament',
    'Uzupełnij zapas: {name}': 'Réapprovisionner : {name}', 'Ile tabletek dokładasz?': 'Combien de comprimés ajoutes-tu ?', 'Zapasy': 'Stocks',
    'Ile tabletek zostało. Odhaczenie leku zmniejsza zapas, a gdy zaczyna brakować, dostaniesz powiadomienie.': 'Combien de comprimés restent. Cocher une prise diminue le stock, et tu es prévenu quand il commence à manquer.',
    'Nie dodano jeszcze leków.': 'Aucun médicament ajouté pour l’instant.', 'zapas nie jest liczony': 'stock non suivi', 'Zostało {n} tabl.': 'Il reste {n} cp.',
    'starczy na ok. {n} dni': 'pour environ {n} jours', 'Kończy się': 'Bientôt fini', 'Uzupełnij': 'Réapprovisionner', '+ Dodaj lek': '+ Ajouter un médicament',
    'Wybierz swoje imię, żeby widzieć swoje leki.': 'Choisis ton prénom pour voir tes médicaments.', 'Ten lek jest spóźniony': 'Ce médicament est en retard',
    'Teraz pora na lek': 'C’est l’heure du médicament', 'Wziąłem': 'Je l’ai pris', 'Potem: jeszcze {n} do wzięcia.': 'Ensuite : encore {n} à prendre.',
    'Na razie nic do wzięcia': 'Rien à prendre pour l’instant', 'Następny lek: {time}, {title}': 'Prochain médicament : {time}, {title}', 'Na dziś to wszystko.': 'C’est tout pour aujourd’hui.',
    'Dziś wzięte': 'Pris aujourd’hui', '{name}: leki': '{name} : médicaments', 'Leki': 'Médicaments', 'Przestrzeń': 'Espace', 'Dom i leki': 'Maison et médicaments',
    'Na jednym telefonie możesz mieć rodzinę i leki dla bliskiej osoby. Każda przestrzeń ma własne kody.': 'Sur un même téléphone tu peux avoir la famille et les médicaments d’un proche. Chaque espace a ses propres codes.',
    '+ Leki dla bliskiej osoby': '+ Médicaments d’un proche', '+ Dom rodzinny': '+ Maison familiale',
    'Uzupełnij imiona': 'Complète les prénoms', 'Wpisz swoje imię i imię osoby, której przypominamy o lekach.': 'Écris ton prénom et celui de la personne à qui l’on rappelle ses médicaments.',
    'Tworzenie…': 'Création…', 'Twoje imię': 'Ton prénom', 'np. Mama': 'ex. Maman', 'Leki dla bliskiej osoby': 'Médicaments d’un proche',
    'Ty ustawiasz leki i godziny, a ona dostaje przypomnienie i jednym dotknięciem potwierdza, że wzięła lek. Jeśli nie potwierdzi, dostaniesz powiadomienie.': 'Tu règles les médicaments et les horaires ; la personne reçoit un rappel et confirme d’un geste qu’elle l’a pris. Si elle ne confirme pas, tu es prévenu.',
    'Twoje imię (opiekun)': 'Ton prénom (aidant)', 'Imię osoby, która bierze leki': 'Prénom de la personne qui prend les médicaments',
    'Opiekun już założył leki dla Ciebie?': 'Un aidant a déjà préparé tes médicaments ?', 'Wolę dom rodzinny': 'Je préfère la maison familiale', 'Szukasz przypominania o lekach?': 'Tu cherches un rappel de médicaments ?',
    'Kod dla opiekunów': 'Code pour les aidants', 'Kod dla podopiecznego (widzi tylko swoje leki)': 'Code pour la personne aidée (elle ne voit que ses médicaments)',
    'Telefon da znać, gdy lek nie zostanie potwierdzony, i gdy kończy się zapas.': 'Le téléphone te prévient quand un médicament n’est pas confirmé et quand le stock baisse.',
    'Telefon przypomni Ci o leku o właściwej godzinie.': 'Le téléphone te rappellera ton médicament à la bonne heure.',
    'Wzięte': 'Pris', 'Do wzięcia': 'À prendre', '{done} z {total} wzięte': '{done} sur {total} pris', 'Leki dziś': 'Médicaments du jour',
    'Brak leków na dziś. Dodaj lek przyciskiem +.': 'Aucun médicament aujourd’hui. Ajoute-en avec le bouton +.', 'Dodaj lek': 'Ajouter un médicament', 'Osoby': 'Personnes', 'Ustawienia': 'Réglages',
    'Osoby, kody i ustawienia.': 'Personnes, codes et réglages.', 'Połączenie z telefonem podopiecznego': 'Connexion au téléphone de la personne aidée',
    'Połącz telefony, żeby podopieczny dostawał przypomnienia, a Ty alarmy, gdy lek nie zostanie wzięty.': 'Relie les téléphones pour que la personne aidée reçoive les rappels et toi les alertes quand un médicament n’est pas pris.',
    'Połącz telefony': 'Relier les téléphones',
    'Leki, godziny i zapasy. Odhaczenie leku zmniejsza zapas, a gdy zaczyna brakować, dostaniesz powiadomienie.': 'Médicaments, horaires et stocks. Cocher une prise diminue le stock, et tu es prévenu quand il commence à manquer.',
    'Opieka na odległość': 'Aide à distance',
    'Opiekujesz się kimś, kto mieszka osobno? Dodaj osobną przestrzeń z lekami tej osoby, z własnymi kodami. Osoby z tego samego domu dodawaj po prostu w Domownikach.': 'Tu t’occupes de quelqu’un qui vit ailleurs ? Ajoute un espace séparé avec ses médicaments et ses propres codes. Les personnes de la même maison s’ajoutent simplement dans les Membres.',
    '+ Leki osoby mieszkającej osobno': '+ Médicaments d’une personne vivant ailleurs', '+ Drugi dom rodzinny': '+ Deuxième maison familiale',
    'Senior: uproszczony, duży ekran z lekami': 'Senior : écran simplifié et grand avec les médicaments',
    'Leki: bliska osoba': 'Médicaments : proche', 'Senior': 'Senior',
    'Opiekun ustawia leki i dostaje alarmy. Podopieczny widzi swoje leki i je potwierdza.': 'L’aidant règle les médicaments et reçoit les alertes. La personne aidée voit ses médicaments et les confirme.',
    'Rodzic ustawia zadania i leki i widzi wszystko. Dziecko widzi tylko swoje zadania. Senior to jak dziecko, ale z dużym, uproszczonym ekranem z lekami.': 'Le parent règle les tâches et les médicaments et voit tout. L’enfant ne voit que ses tâches. Le senior est comme un enfant, mais avec un grand écran simplifié des médicaments.',
    'Ta przestrzeń zniknie z tego telefonu. Dane w chmurze zostają, a dołączyć możesz ponownie kodem.': 'Cet espace disparaîtra de ce téléphone. Les données restent dans le cloud et tu pourras rejoindre à nouveau avec le code.',
    'Tak, usuń przestrzeń': 'Oui, supprimer l’espace', 'Usuń tę przestrzeń z telefonu': 'Supprimer cet espace du téléphone',
    'Anuluj i wróć': 'Annuler et revenir',
    'Kod dla: {name}': 'Code pour : {name}',
    'Na telefonie osoby, która bierze leki: otwórz aplikację z ikony, dotknij „Mam kod zaproszenia”, wpisz ten kod i wybierz swoje imię.': 'Sur le téléphone de la personne qui prend les médicaments : ouvre l’appli depuis l’icône, touche « J’ai un code d’invitation », saisis ce code et choisis ton prénom.',
    'Kod znajdziesz też później w Ustawieniach. Nie wysyłaj go nikomu poza tą osobą.': 'Tu retrouveras aussi le code plus tard dans les Réglages. Ne l’envoie à personne d’autre.',
    'Na stałe': 'En continu', 'Na stałe?': 'En continu ?', 'Tak': 'Oui', 'Nie': 'Non', 'Dni kuracji': 'Jours du traitement',
    'Jak długo? Dodawaj kolejne dni': 'Combien de temps ? Ajoute les jours un par un', '+ Dodaj dzień': '+ Ajouter un jour', '− Usuń dzień': '− Retirer un jour',
    'porcji: {n}': 'portions : {n}', 'np. 5 ml lub 500 mg': 'ex. 5 ml ou 500 mg', 'Dawka (porcja)': 'Dose (portion)',
    'Ile porcji na raz?': 'Combien de portions à la fois ?', 'Zapas (liczba porcji)': 'Stock (nombre de portions)',
    'Ile porcji dokładasz?': 'Combien de portions ajoutes-tu ?', 'Zostało porcji: {n}': 'Il reste {n} portions',
    'Leki: {name}': 'Médicaments : {name}', 'bliska osoba': 'proche', 'Ta przestrzeń': 'Cet espace',
    'Leki wszystkich osób z domu na dziś: {done} z {total} wzięte.': 'Les médicaments de toutes les personnes de la maison aujourd’hui : {done} sur {total} pris.',
    'Nikt nie ma jeszcze leków. Dodaj osobę w Domownikach (np. jako Seniora) i jej lek.': 'Personne n’a encore de médicaments. Ajoute la personne dans les Membres (par ex. comme Senior), puis son médicament.',
    'Brak leków na dziś': 'Aucun médicament aujourd’hui', '+ Dodaj lek dla: {name}': '+ Ajouter un médicament pour : {name}',
    'poza domem': 'hors de la maison', 'Poza domem': 'Hors de la maison', 'W domu': 'À la maison', 'Kod zaproszenia': 'Code d’invitation', 'Zarządzaj lekami': 'Gérer les médicaments',
    'Leki wszystkich osób na dziś: {done} z {total} wzięte.': 'Les médicaments de toutes les personnes aujourd’hui : {done} sur {total} pris.',
    'Dodaj osobę spoza domu (np. mamę): dostanie kod zaproszenia, a jej leki zobaczysz tutaj.': 'Ajoute une personne hors de la maison (par ex. ta maman) : elle recevra un code d’invitation et tu verras ses médicaments ici.',
    '+ Dodaj osobę spoza domu': '+ Ajouter une personne hors de la maison',
    'Każda osoba spoza domu ma własny kod zaproszenia i widzi tylko swoje leki.': 'Chaque personne hors de la maison a son propre code d’invitation et ne voit que ses médicaments.',
    'Ustawienia osoby': 'Réglages de la personne',
    // wspólne listy
    'Kto ma to widzieć': 'Qui peut le voir', 'Wszyscy domownicy': 'Tous les membres de la maison', 'Widzą wszyscy domownicy.': 'Tous les membres de la maison le voient.',
    'Widzą: {names}': 'Voient : {names}', 'Tylko Ty.': 'Seulement toi.', 'Zmień osoby': 'Changer les personnes',
    'Listy z osobą: {name}.': 'Listes avec : {name}.', 'Notatki z osobą: {name}.': 'Notes avec : {name}.',
    'Notatki': 'Notes', 'Nowa notatka': 'Nouvelle note', 'Zmień nazwę notatki': 'Renommer la note', 'Nazwa notatki': 'Nom de la note', 'np. Hasła': 'ex. Mots de passe',
    'Notatka dla wszystkich domowników.': 'Note pour tous les membres de la maison.', 'Notatka tylko dla Ciebie.': 'Note rien que pour toi.',
    'Notatka tylko dla Ciebie i: {name}. Reszta domu, także rodzice, jej nie widzi.': 'Note rien que pour toi et : {name}. Le reste de la maison, parents compris, ne la voit pas.',
    'Notatki tylko dla Ciebie.': 'Notes rien que pour toi.',
    'Notatki tylko dla Ciebie i: {name}. Reszta domu, także rodzice, ich nie widzi.': 'Notes rien que pour toi et : {name}. Le reste de la maison, parents compris, ne les voit pas.',
    'Wspólne notatki domu, np. hasła. Każdy domownik może je czytać i zmieniać.': 'Notes communes de la maison, p. ex. mots de passe. Chaque membre peut les lire et les modifier.',
    'Notatki: {n}': 'Notes : {n}', 'Brak notatek': 'Aucune note', 'Nie ma jeszcze żadnej notatki.': 'Il n’y a encore aucune note.',
    'Zmieniono: {when}': 'Modifiée : {when}', 'Notatka': 'Note', 'Pusta notatka': 'Note vide', '+ Nowa notatka': '+ Nouvelle note',
    'Wpisz tutaj treść notatki…': 'Écris ici le texte de la note…', 'Zapisano': 'Enregistré', 'Ostatnia zmiana: {name}': 'Dernière modification : {name}',
    'Notatka jest pusta.': 'La note est vide.', 'Kopiuj całość': 'Tout copier', 'Usuń notatkę': 'Supprimer la note',
    'Zapisuje się samo. Notatka jest przechowywana w chmurze razem z resztą danych domu, ale nie jest szyfrowana osobnym hasłem.': 'Enregistrement automatique. La note est stockée dans le cloud avec le reste des données de la maison, mais elle n’est pas chiffrée par un mot de passe distinct.',
    'Usunąć notatkę „{name}” razem z całą treścią?': 'Supprimer la note « {name} » avec tout son contenu ?',
    'Listy': 'Listes', 'Nowa lista': 'Nouvelle liste', 'Zmień nazwę listy': 'Renommer la liste', 'Nazwa listy': 'Nom de la liste',
    'np. Zakupy': 'ex. Courses', '+ Nowa lista': '+ Nouvelle liste', 'Nie ma jeszcze żadnej listy.': 'Aucune liste pour le moment.',
    'Wspólne listy domu, np. zakupy. Każdy domownik może dodawać i odhaczać pozycje.': 'Listes communes de la maison, par ex. les courses. Chaque membre peut ajouter et cocher des éléments.',
    'Pusta lista': 'Liste vide', 'Wszystko odhaczone': 'Tout est coché', 'Wszystko odhaczone.': 'Tout est coché.',
    'Lista jest pusta. Dodaj pierwszą pozycję.': 'La liste est vide. Ajoute un premier élément.',
    'Dodaj pozycję…': 'Ajouter un élément…', 'Ilość': 'Quantité', 'Już jest na liście': 'Déjà dans la liste',
    'Odhacz: {name}': 'Cocher : {name}', 'Zrobione: {title}': 'Fait : {title}', 'Wzięte: {title}': 'Pris : {title}', 'Cofnij: {title}': 'Annuler : {title}', 'Cofnij odhaczenie: {name}': 'Décocher : {name}', 'Usuń: {name}': 'Supprimer : {name}',
    'Odhaczone: {name}': 'Coché par : {name}', 'od: {name}': 'de : {name}', 'Odhaczone': 'Cochés', 'Dodaj ponownie:': 'Ajouter de nouveau :',
    'Przytrzymaj pozycję i przesuń, żeby zmienić kolejność.': 'Maintiens un élément et déplace-le pour changer l’ordre.', 'szt.': 'pcs', 'z: {name}': 'avec : {name}', 'Listy: {n}': 'Listes : {n}', 'Brak list': 'Aucune liste', '(ja)': '(moi)',
    'Lista dla wszystkich domowników.': 'Liste pour tous les membres.', 'Lista tylko dla Ciebie.': 'Liste rien que pour toi.',
    'Lista tylko dla Ciebie i: {name}. Reszta domu, także rodzice, jej nie widzi.': 'Liste rien que pour toi et : {name}. Le reste de la maison, parents compris, ne la voit pas.',
    'Listy tylko dla Ciebie.': 'Listes rien que pour toi.',
    'Listy tylko dla Ciebie i: {name}. Reszta domu, także rodzice, ich nie widzi.': 'Listes rien que pour toi et : {name}. Le reste de la maison, parents compris, ne les voit pas.',
    'Usuń odhaczone': 'Supprimer les cochés', 'Zmień nazwę': 'Renommer', 'Usuń listę': 'Supprimer la liste',
    'Usunąć wszystkie odhaczone pozycje z tej listy?': 'Supprimer tous les éléments cochés de cette liste ?',
    'Usunąć listę „{name}” razem ze wszystkimi pozycjami?': 'Supprimer la liste « {name} » avec tous ses éléments ?',
    // konto z e-mailem
    'Konto': 'Compte', 'To konto nie ma adresu e-mail. Jeśli zmienisz telefon albo skasujesz dane aplikacji, dom trzeba będzie dołączać od nowa kodem.': 'Ce compte n’a pas d’adresse e-mail. Si tu changes de téléphone ou effaces les données de l’appli, il faudra rejoindre la maison de nouveau avec le code.',
    'Zabezpiecz konto e-mailem': 'Sécuriser le compte avec un e-mail', 'Zalogowano jako': 'Connecté en tant que',
    'Na nowym telefonie wystarczy zalogować się tym adresem: dostaniesz kod w wiadomości e-mail.': 'Sur un nouveau téléphone, il suffit de se connecter avec cette adresse : tu recevras un code par e-mail.',
    'Zabezpiecz swoje konto': 'Sécurise ton compte', 'adresem e-mail: odzyskasz dom po zmianie telefonu.': 'avec une adresse e-mail : tu retrouveras la maison si tu changes de téléphone.',
    'Zabezpiecz': 'Sécuriser', 'Później': 'Plus tard', 'Masz już konto?': 'Tu as déjà un compte ?', 'Zaloguj się e-mailem': 'Se connecter par e-mail',
    'Zabezpiecz konto': 'Sécuriser le compte', 'Zaloguj się': 'Se connecter', 'Adres e-mail': 'Adresse e-mail', 'np. anna@poczta.pl': 'ex. anna@poste.fr',
    'Wyślemy na ten adres kod z 6 cyframi. Wpiszesz go w następnym kroku. Hasło nie jest potrzebne.': 'Nous enverrons à cette adresse un code à 6 chiffres. Tu le saisiras à l’étape suivante. Pas besoin de mot de passe.',
    'Wyślemy kod na adres, którym zabezpieczono konto. Hasło nie jest potrzebne.': 'Nous enverrons un code à l’adresse qui protège le compte. Pas besoin de mot de passe.',
    'Wyślij kod': 'Envoyer le code', 'Wpisz kod z e-maila': 'Saisis le code reçu par e-mail',
    'Kod wysłaliśmy na adres {email}. Jeśli go nie widzisz, sprawdź folder ze spamem.': 'Nous avons envoyé le code à {email}. Si tu ne le vois pas, regarde dans les courriers indésirables.',
    'Kod z wiadomości': 'Code du message', 'Wyślij ponownie': 'Renvoyer', 'Zmień adres': 'Changer d’adresse', 'Wysłano nowy kod.': 'Nouveau code envoyé.',
    'Kod ma co najmniej 6 cyfr.': 'Le code compte au moins 6 chiffres.', 'Konto zabezpieczone': 'Compte sécurisé',
    'Adres {email} jest teraz przypisany do tego konta. Na nowym telefonie zalogujesz się nim kodem z e-maila.': 'L’adresse {email} est maintenant liée à ce compte. Sur un nouveau téléphone, tu te connecteras avec elle grâce au code reçu par e-mail.',
    'Szukam Twoich domów…': 'Recherche de tes maisons…', 'Brak domów': 'Aucune maison',
    'Do tego konta nie przypisano jeszcze żadnego domu. Załóż dom albo dołącz kodem zaproszenia.': 'Aucune maison n’est encore liée à ce compte. Crée une maison ou rejoins-en une avec un code d’invitation.',
    'Zalogowano': 'Connecté', 'Wszystkie Twoje domy są już na tym telefonie.': 'Toutes tes maisons sont déjà sur ce téléphone.',
    'Ten dom zniknie też z Twojego konta (dołączysz ponownie kodem).': 'Cette maison disparaîtra aussi de ton compte (tu pourras la rejoindre avec le code).',
    'Ten adres ma już konto. Zaloguj się nim na ekranie startowym (najpierw odłącz to urządzenie w Ustawieniach).': 'Cette adresse a déjà un compte. Connecte-toi avec elle depuis l’écran de départ (déconnecte d’abord cet appareil dans les Réglages).',
    'Nie ma konta z tym adresem. Najpierw zabezpiecz konto e-mailem na telefonie, na którym masz dom.': 'Aucun compte n’existe avec cette adresse. Sécurise d’abord le compte par e-mail sur le téléphone où tu as la maison.',
    'Wysłano za dużo wiadomości. Spróbuj ponownie za chwilę.': 'Trop de messages envoyés. Réessaie dans un instant.',
    'Nieprawidłowy adres e-mail.': 'Adresse e-mail invalide.', 'Kod jest nieprawidłowy albo wygasł. Wyślij nowy.': 'Le code est incorrect ou a expiré. Envoie-en un nouveau.',
    'Nie udało się wysłać wiadomości na ten adres. Spróbuj później albo użyj innego adresu.': 'Impossible d’envoyer le message à cette adresse. Réessaie plus tard ou utilise une autre adresse.',
    // dostęp do domu
    'Nowy kod': 'Nouveau code', 'Tak, zmień kod': 'Oui, changer le code', 'Zmiana kodu…': 'Changement du code…',
    'Stary kod przestanie działać dla nowych osób. Osoby, które już są w domu, zostają i nic nie muszą robić.': 'L’ancien code ne fonctionnera plus pour les nouvelles personnes. Celles qui sont déjà dans la maison restent et n’ont rien à faire.',
    'Urządzenia w domu': 'Appareils de la maison', 'to urządzenie': 'cet appareil', 'bez e-maila': 'sans e-mail', 'dziecko': 'enfant',
    'To urządzenie straci dostęp do domu i przestanie dostawać powiadomienia. Dane domu zostają, a dołączyć ponownie można kodem.': 'Cet appareil perdra l’accès à la maison et ne recevra plus de notifications. Les données de la maison restent et on peut rejoindre de nouveau avec le code.',
    'Tak, usuń dostęp': 'Oui, retirer l’accès', 'Usuń dostęp': 'Retirer l’accès',
    'Każdy telefon z aplikacją to osobne urządzenie. Usuń te, których już nie używasz albo które nie powinny mieć dostępu.': 'Chaque téléphone avec l’appli est un appareil distinct. Retire ceux que tu n’utilises plus ou qui ne devraient pas avoir accès.',
    'Listę urządzeń widzi tylko rodzic': 'Seul un parent voit la liste des appareils', 'Dostęp odbiera tylko rodzic': 'Seul un parent peut retirer l’accès',
    'Własny dostęp odłączysz w Ustawieniach (Odłącz to urządzenie)': 'Tu peux déconnecter ton propre accès dans les Réglages (Déconnecter cet appareil)',
    'Nie ma takiego urządzenia w domu': 'Cet appareil n’est pas dans la maison', 'Kody zmienia tylko rodzic': 'Seul un parent change les codes', 'Nieprawidłowy rodzaj kodu': 'Type de code invalide',    // usuwanie domu i konta
    'Dom zostanie usunięty dla WSZYSTKICH: domownicy, zadania, historia, leki, listy i notatki znikną bezpowrotnie, a wszystkie telefony stracą dostęp.': 'La maison sera supprimée pour TOUT LE MONDE : membres, tâches, historique, médicaments, listes et notes disparaîtront définitivement, et tous les téléphones perdront l’accès.',
    'Dalej': 'Continuer', 'Ostatnie pytanie: usunąć ten dom na zawsze? Tego nie da się cofnąć.': 'Dernière question : supprimer cette maison pour toujours ? Cette action est irréversible.',
    'Tak, usuń dom na zawsze': 'Oui, supprimer la maison pour toujours', 'Usuwanie domu…': 'Suppression de la maison…',
    'Konto zostanie usunięte, a ten telefon odłączony od wszystkich Twoich domów. Domy, w których są jeszcze inne osoby, zostają. Domy, w których jesteś sam, zostaną usunięte razem z danymi. Tego nie da się cofnąć.': 'Le compte sera supprimé et ce téléphone déconnecté de toutes tes maisons. Les maisons où il y a encore d’autres personnes restent. Celles où tu es seul seront supprimées avec leurs données. Cette action est irréversible.',
    'Tak, usuń konto': 'Oui, supprimer le compte', 'Usuwanie konta…': 'Suppression du compte…',
    'Jesteś jedynym rodzicem w domu, w którym są jeszcze inne osoby. Usunięcie konta usunie ten dom dla wszystkich. Usunąć też dom?': 'Tu es le seul parent d’une maison où il y a encore d’autres personnes. Supprimer le compte supprimera cette maison pour tout le monde. Supprimer aussi la maison ?',
    'Tak, usuń konto i dom': 'Oui, supprimer le compte et la maison',
    'Usunięcie konta odłącza Cię od wszystkich domów i kasuje Twoje konto. Domy, w których są jeszcze inne osoby, zostają.': 'Supprimer le compte te déconnecte de toutes les maisons et efface ton compte. Les maisons où il y a encore d’autres personnes restent.',
    'Usuń ten dom dla wszystkich': 'Supprimer cette maison pour tout le monde', 'Usuń moje konto': 'Supprimer mon compte',
    'Dom usuwa tylko rodzic': 'Seul un parent peut supprimer la maison',
    'Jesteś jedynym rodzicem w domu, w którym są jeszcze inne osoby. Dodaj drugiego rodzica albo usuń cały dom.': 'Tu es le seul parent d’une maison où il y a encore d’autres personnes. Ajoute un deuxième parent ou supprime toute la maison.',
    // zgoda na dane zdrowotne, drugie potwierdzenie usuwania konta
    'Zgoda na dane o lekach': 'Consentement pour les données de médicaments', 'Zgadzam się': 'J’accepte',
    'Leki to dane o zdrowiu. Zapisujemy je w chmurze razem z resztą danych domu, żeby przypominać o lekach i wysyłać alarmy opiekunowi. Widzą je tylko rodzice i osoba, której dotyczą.': 'Les médicaments sont des données de santé. Nous les enregistrons dans le cloud avec le reste des données de la maison, pour rappeler les prises et envoyer des alertes à l’aidant. Seuls les parents et la personne concernée les voient.',
    'Dodając leki, potwierdzasz, że osoba, której dotyczą, albo jej opiekun wyraża na to zgodę. Zgodę możesz cofnąć, usuwając leki albo konto.': 'En ajoutant des médicaments, tu confirmes que la personne concernée ou son aidant y consent. Tu peux retirer ce consentement en supprimant les médicaments ou le compte.',
    'Ostatnie pytanie: usunąć konto na zawsze? Tego nie da się cofnąć.': 'Dernière question : supprimer le compte pour toujours ? Cette action est irréversible.',
    'Tak, usuń konto na zawsze': 'Oui, supprimer le compte pour toujours',    // komunikaty z serwera
    'Brak zalogowanego użytkownika': 'Aucun utilisateur connecté', 'Nieprawidłowy kod zaproszenia': 'Code d’invitation invalide',
    'Kody widzi tylko rodzic': 'Seul un parent voit les codes', 'Nie ma takiego domownika': 'Ce membre n’existe pas',
    'Brak dostępu do tego domu': 'Pas d’accès à cette maison', 'Konto dziecka może wybrać tylko profil dziecka': 'Un compte enfant ne peut choisir qu’un profil d’enfant',
    'Nie ma takiego zadania do przekazania': 'Cette tâche à passer n’existe pas', 'Tylko osoba, która ma zadanie, może je przekazać': 'Seule la personne qui a la tâche peut la passer',
    'Przekazać można tylko zadania z godziną': 'Seules les tâches avec une heure peuvent être passées', 'Brak dnia przekazania': 'Jour du transfert manquant',
    'Za późno na przekazanie: zostało mniej niż 30 minut do terminu': 'Trop tard pour passer la tâche : il reste moins de 30 minutes avant l’échéance',
    'Nie możesz potwierdzić tego zadania': 'Tu ne peux pas valider cette tâche',
    'Za późno na przejęcie zadania (mniej niż 30 minut do terminu)': 'Trop tard pour reprendre la tâche (moins de 30 minutes avant l’échéance)',
    'To zadanie zostało już wykonane': 'Cette tâche a déjà été faite',
    'Utracono dostęp do domu. Dołącz ponownie kodem.': 'Accès à la maison perdu. Rejoins-la de nouveau avec le code.',
    'Synchronizacja nie jest skonfigurowana': 'La synchronisation n’est pas configurée',
    'sdk: nie udało się pobrać biblioteki': 'sdk : impossible de télécharger la bibliothèque',
  };

  function T(pl, vars) {
    let s = (lang === 'fr' && FR[pl]) || pl;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
    return s;
  }
  function remember() {   // service worker tłumaczy powiadomienia push według tego pliku
    try {
      if ('caches' in window) caches.open(CACHE).then((c) => c.put('lang', new Response(lang))).catch(() => {});
    } catch (e) { /* nic */ }
  }
  function set(next) {
    try { localStorage.setItem(KEY, next); } catch (e) { /* nic */ }
    lang = next;
    try {
      if ('caches' in window) {
        caches.open(CACHE).then((c) => c.put('lang', new Response(next))).catch(() => {}).finally(() => location.reload());
        return;
      }
    } catch (e) { /* nic */ }
    location.reload();
  }

  document.documentElement.lang = lang;
  document.title = T('Misja: Dom');
  const navEl = document.getElementById('nav');
  if (navEl) navEl.setAttribute('aria-label', lang === 'fr' ? 'Navigation principale' : 'Główna nawigacja');
  remember();
  return { lang, locale: lang === 'fr' ? 'fr-FR' : 'pl-PL', LANGS, CACHE, T, set };
})();
const T = I18N.T;
