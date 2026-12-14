# Chronomatryca 24/7

Publiczna aplikacja webowa i instalowalna PWA są publikowane przez GitHub Pages:

- Strona: <https://wokthyu.github.io/7/>
- Pakiet PWA: <https://wokthyu.github.io/7/downloads/Chronomatryca-PWA.zip>

Workflow publikuje wyłącznie zawartość `site/`. ZIP jest tworzony podczas
publikacji i zawiera stronę, konfigurację API, manifest, service worker oraz
ikony. Lokalna wersja aplikacji działa w trybie obliczeń matrycy; logowanie
Google, Gemini i synchronizacja danych Pro wymagają skonfigurowanego API.

## Konfiguracja API na Render

`render.yaml` opisuje usługę Node i osobną bazę PostgreSQL. Nie tworzyłem
żadnych usług. Uruchomienie blueprintu w Render utworzy usługę i bazę; trwała
baza danych jest wymagana dla kont, zgłoszeń płatności, jednorazowych kodów i
danych Pro. Wybrany plan bazy może wiązać się z opłatami.

W Google Cloud utwórz identyfikator klienta OAuth typu Web i dodaj
`https://wokthyu.github.io` jako dozwolone źródło JavaScript. Ustaw ten sam
`GOOGLE_CLIENT_ID` w środowisku Render i w `site/api-config.js`. Po utworzeniu
usługi Render wpisz jej bazowy adres w `apiBaseUrl` w `site/api-config.js`.

W Render ustaw sekrety `GEMINI_API_KEY` i `ADMIN_API_TOKEN` oraz automatycznie
połączone `DATABASE_URL`. Sekrety przechowuj wyłącznie w ustawieniach Render,
nigdy w repozytorium lub w publicznym `api-config.js`.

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

Backend przechowuje identyfikator Google, adres e-mail, sesje, status płatności
i dane matrycy Pro w PostgreSQL. Wygenerowane podpowiedzi są wysyłane do Gemini
API. Nie konfiguruj usługi produkcyjnej bez własnego projektu Google, klucza
Gemini i administratora odpowiedzialnego za ręczne potwierdzanie przelewów.
