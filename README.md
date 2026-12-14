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

## API Gemini i Google na Render

`render.yaml` opisuje usługę Node i bazę PostgreSQL. Uruchomienie blueprintu
utworzy zasoby i może generować opłaty; nie zostało wykonane. Trwała baza jest
wymagana dla limitów zapytań Gemini, kont, sesji, zgłoszeń, kodów i danych
synchronizowanych przez Pro.

W Google Cloud utwórz klienta OAuth typu Web. Dodaj dozwolone źródła
JavaScript `https://www.ahmed24.com` i `https://wokthyu.github.io`, a domenę
`ahmed24.com` zweryfikuj zgodnie z wymaganiami Google. Ustaw ten sam publiczny
`GOOGLE_CLIENT_ID` jako zmienną GitHub Actions i zmienną Render.

Po utworzeniu API na Render ustaw zmienną GitHub Actions
`CHRONOMATRYCA_API_BASE_URL` na jego bazowy adres HTTPS. Ustaw w Render
`GEMINI_API_KEY` oraz `ADMIN_API_TOKEN` jako sekrety; `DATABASE_URL` jest
połączony z bazą przez blueprint. Sekrety przechowuj wyłącznie w ustawieniach
Render, nigdy w repozytorium ani konfiguracji frontendowej.
`backend/.env.example` zawiera wyłącznie nazwy zmiennych i placeholdery.

### Bezpłatny backend tylko dla Gemini

Jeśli potrzebujesz wyłącznie generowania Gemini, użyj usługi z konfiguracją
`render-gemini-free.yaml` (albo ustaw ręcznie usługę Web Service: katalog
`backend`, komenda budowania `npm install --omit=dev`, komenda startowa
`npm run start:gemini-free`, plan Free). Ta usługa nie tworzy bazy ani kont
użytkowników i nie obsługuje synchronizacji Pro/Stripe. W Render ustaw sekret
`GEMINI_API_KEY` z Google AI Studio. Klucz pozostaje po stronie serwera.

Po wdrożeniu ustaw zmienną repozytorium GitHub Actions
`CHRONOMATRYCA_API_BASE_URL` na adres HTTPS tej usługi Render i ponownie uruchom
workflow Pages. Darmowa usługa Render może usypiać się po okresie bez ruchu;
limit 10 zapytań na adres na godzinę jest przechowywany tylko w pamięci procesu
i zeruje się po restarcie/usypianiu. Bezpłatny limit Gemini zależy od modelu,
konta i aktualnych limitów Google; sprawdź warunki Google AI Studio. Bezpłatny
plan Render ma również limity transferu i kompilacji, a przekroczenie limitów
może zawiesić usługę lub powodować naliczenia zgodnie z ustawieniami konta.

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
