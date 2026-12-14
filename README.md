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
wymagana dla kont, sesji, zgłoszeń, kodów i danych Pro.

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

Testy backendu uruchomisz w katalogu `backend` poleceniami `npm install` i
`npm test`; workflow GitHub Actions uruchamia je automatycznie dla zmian API.

Google sign-in uwierzytelnia konto aplikacji; nie przejmuje sesji ani abonamentu
z konsumenckiej aplikacji Gemini. Gemini API używa serwerowego klucza
`GEMINI_API_KEY`; każde konto ma limit 30 zapytań na godzinę.

## Ręczna weryfikacja Pro

Własne dane są funkcją Pro za jednorazowe 25 PLN. Aplikacja wyświetla tytuł
przelewu i dane właściciela; po ręcznym potwierdzeniu płatności właściciel
tworzy jednorazowy kod przez chroniony endpoint administratora
`POST /api/admin/pro-requests/:requestId/confirm`. Odpowiedź zawiera kod
pokazywany tylko administratorowi — należy przekazać go użytkownikowi ręcznie.
Kod może odblokować tylko konto Google, dla którego utworzono zgłoszenie;
backend oznacza go jako wykorzystany i trwale zapisuje uprawnienie Pro.
Samo kliknięcie przycisku ani powrót z płatności nie odblokowuje funkcji.

Administrator może odrzucić zgłoszenie przez
`POST /api/admin/pro-requests/:requestId/deny`. Jeśli odpowiedź z kodem
zaginie, a kod nie został użyty, administrator może wystawić nowy przez
`POST /api/admin/pro-requests/:requestId/reissue`; stary kod przestanie działać.

Backend przechowuje identyfikator Google, adres e-mail, sesje, status płatności
i dane matrycy Pro w PostgreSQL. Wygenerowane podpowiedzi są wysyłane do Gemini
API. Nie konfiguruj usługi produkcyjnej bez własnego projektu Google, klucza
Gemini i administratora odpowiedzialnego za ręczne potwierdzanie przelewów.
