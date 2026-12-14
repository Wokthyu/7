# Chronomatryca 24/7

Docelowy adres strony i instalowalnej PWA:

- Strona: <https://www.ahmed24.com>
- Pakiet PWA: <https://www.ahmed24.com/downloads/Chronomatryca-PWA.zip>

Workflow publikuje wyłącznie zawartość `site/` i tworzy ZIP PWA z gotowego
artefaktu. Zmienne repozytorium GitHub Actions `CHRONOMATRYCA_API_BASE_URL` i
`GOOGLE_CLIENT_ID` generują publiczną konfigurację frontendu przy budowaniu.
Nie umieszczaj w nich żadnych kluczy serwerowych.

## Domena i GitHub Pages

Po potwierdzeniu kontroli nad domeną dodaj u operatora DNS rekord CNAME:
`www` wskazujący na `wokthyu.github.io`. Następnie ustaw zmienną repozytorium
Actions `PAGES_CUSTOM_DOMAIN` na `www.ahmed24.com`, uruchom Pages workflow,
ustaw tę samą domenę w GitHub Pages i włącz wymuszanie HTTPS po weryfikacji
DNS. Zmienne Actions skonfigurujesz w repozytorium: Settings > Secrets and
variables > Actions > Variables. Obecnie rekord DNS dla `www.ahmed24.com` nie
istnieje, więc domeny nie można jeszcze bezpiecznie aktywować ani potwierdzić
jej własności. Po opublikowaniu kodu adresem zapasowym będzie
<https://wokthyu.github.io/7/>.

## Bezpłatne API Gemini na Render

Domyślny `render.yaml` (tak samo jak `render-gemini-free.yaml`) definiuje
wyłącznie usługę Web Service w planie Free; nie tworzy bazy, logowania ani
funkcji Pro/Stripe. Usługa nie została utworzona ani wdrożona. W Render ustaw
`GEMINI_API_KEY` jako sekret. Klucz pozostaje po stronie serwera.

Po wdrożeniu ustaw zmienną repozytorium GitHub Actions
`CHRONOMATRYCA_API_BASE_URL` na bazowy adres HTTPS usługi Render i ponownie
uruchom workflow Pages. `backend/.env.example` zawiera tylko nazwy zmiennych i
placeholdery — nie umieszczaj tam prawdziwych kluczy.

Usługa nie tworzy bazy ani kont użytkowników i nie obsługuje synchronizacji
Pro/Stripe. Limit to 10 zapytań na adres na godzinę i jest przechowywany tylko
w pamięci procesu, więc zeruje się po restarcie lub uśpieniu. Darmowy Render
może usypiać usługę; limity Gemini zależą od modelu, konta i aktualnych zasad
Google AI Studio. Limity Render mogą zawiesić usługę lub powodować opłaty
zgodnie z ustawieniami konta.

## Pełny backend: synchronizacja Pro i płatności

`backend/server.js` obsługuje konta, synchronizację danych Pro i Stripe, ale
wymaga PostgreSQL. Ta konfiguracja nie jest domyślnym Blueprintem i może
generować opłaty; w tym zadaniu nie utworzono ani nie wdrożono tych zasobów.
Pełny backend wymaga osobnego skonfigurowania `DATABASE_URL`,
`GOOGLE_CLIENT_ID` i `ADMIN_API_TOKEN` w Render. Klient OAuth typu Web w Google
Cloud musi dopuszczać źródła `https://www.ahmed24.com` i
`https://wokthyu.github.io`; `GOOGLE_CLIENT_ID` należy też ustawić jako zmienną
GitHub Actions. Sekrety przechowuj wyłącznie w ustawieniach dostawcy.

## Płatność Stripe

Zalogowany użytkownik może rozpocząć jednorazową płatność kartą za Pro przez
Stripe Checkout. Backend tworzy sesję za 25 PLN powiązaną z zalogowanym kontem;
klucz Stripe nie trafia do przeglądarki. Ustaw w Render sekrety
`STRIPE_SECRET_KEY` oraz `STRIPE_WEBHOOK_SECRET`, a `PUBLIC_APP_URL` ustaw na
HTTPS-owy adres frontendu z poprawną ścieżką, np.
`https://wokthyu.github.io/7/` albo `https://www.ahmed24.com/`. Adres ten musi
być również ujęty w `ALLOWED_ORIGINS`.

W panelu Stripe dodaj webhook kierujący na
`https://<adres-api-render>/api/stripe/webhook` i włącz zdarzenie
`checkout.session.completed`. Wartość podpisu endpointu (`whsec_…`) ustaw jako
`STRIPE_WEBHOOK_SECRET`; używaj klucza live wyłącznie po skonfigurowaniu konta
Stripe i webhooka produkcyjnego. Backend weryfikuje podpis webhooka, kwotę,
walutę, sesję i powiązanie z użytkownikiem, a następnie aktywuje Pro; sam powrót
z Checkout nigdy nie odblokowuje funkcji. PostgreSQL trwale przechowuje sesję
płatności oraz identyfikatory odebranych webhooków. Przelew ręczny pozostaje
dostępną alternatywą, ale użytkownik może mieć tylko jedną oczekującą metodę
płatności na raz.

Testy backendu uruchomisz w katalogu `backend` poleceniami `npm install` i
`npm test`; workflow GitHub Actions uruchamia je automatycznie dla zmian API.

Gemini działa bez logowania. API używa serwerowego klucza `GEMINI_API_KEY`;
anonimowe zapytania są limitowane do 30 na godzinę z jednego adresu sieciowego.
Serwer zapisuje w PostgreSQL wyłącznie HMAC adresu IP, licznik i godzinę limitu,
a stare liczniki usuwa po 24 godzinach. Google sign-in uwierzytelnia konto
aplikacji wyłącznie dla synchronizacji Pro; nie przejmuje sesji ani abonamentu
z konsumenckiej aplikacji Gemini.

## Dostęp Pro i przelew ręczny

Własne dane można bezpłatnie edytować i zapisywać lokalnie na urządzeniu, bez
konta. Synchronizacja w chmurze jest opcjonalną funkcją Pro za jednorazowe
25 PLN. Płatność można wykonać przez Stripe Checkout albo przelewem. Stripe
aktywuje Pro po potwierdzonym webhooku; przelew wymaga ręcznego potwierdzenia,
po którym właściciel tworzy jednorazowy kod przez chroniony
endpoint administratora `POST /api/admin/pro-requests/:requestId/confirm`.
Odpowiedź zawiera kod pokazywany tylko administratorowi — należy przekazać go
użytkownikowi ręcznie. Kod może odblokować tylko konto Google, dla którego
utworzono zgłoszenie; backend oznacza go jako wykorzystany i trwale zapisuje
uprawnienie Pro. Samo kliknięcie przycisku ani powrót z płatności nie
odblokowuje synchronizacji.

Administrator może odrzucić zgłoszenie przez
`POST /api/admin/pro-requests/:requestId/deny`. Jeśli odpowiedź z kodem
zaginie, a kod nie został użyty, administrator może wystawić nowy przez
`POST /api/admin/pro-requests/:requestId/reissue`; stary kod przestanie działać.

Backend przechowuje identyfikator Google, adres e-mail, sesje, status płatności
i dane matrycy Pro w PostgreSQL. Wygenerowane podpowiedzi są wysyłane do Gemini
API. Nie konfiguruj usługi produkcyjnej bez własnego projektu Google, klucza
Gemini i administratora odpowiedzialnego za ręczne potwierdzanie przelewów.
