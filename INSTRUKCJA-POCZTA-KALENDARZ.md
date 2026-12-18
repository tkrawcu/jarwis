# Jarwis: poczta i kalendarz – instrukcja (Brave)

Wszystkie hasła wpisujesz **tylko do pliku `.env`** w folderze Jarwis (Notatnik). Nie wklejaj ich do czatu.
Plik `.env` ma już puste linie: `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD`, `INFO_MAIL_PASSWORD`, `TK_MAIL_PASSWORD`, `GOOGLE_CALENDAR_ID`. Wpisujesz wartość zaraz po znaku `=`, bez spacji i cudzysłowów.

## 1. Gmail (hasło aplikacji)
1. W Brave wejdź na https://myaccount.google.com/security i zaloguj się kontem Gmail (tkrawcu).
2. Upewnij się, że **Weryfikacja dwuetapowa** jest włączona (jeśli nie, włącz ją).
3. Wejdź na https://myaccount.google.com/apppasswords
4. Nazwa aplikacji: `Jarwis` → **Utwórz**. Google pokaże 16 znaków.
5. W `.env`: `GMAIL_ADDRESS=` twój pełny adres Gmail, `GMAIL_APP_PASSWORD=` te 16 znaków (spacje nie szkodzą).

## 2. Skrzynki wuu.design (iQ HOST)
W `.env` wpisz zwykłe hasła tych skrzynek (te same, którymi logujesz się do poczty):
- `INFO_MAIL_PASSWORD=` hasło do info@wuu.design
- `TK_MAIL_PASSWORD=` hasło do tk@wuu.design

Serwer poczty (h3.iqhs.eu, IMAP 993 SSL, SMTP 465 SSL, login = pełny adres) jest już ustawiony w kodzie i sprawdzony pod kątem połączenia.

## 3. Kalendarz Google (konto serwisowe – bez wygasania co 7 dni)
Użyjemy „konta robota”, któremu udostępnisz swój kalendarz. Nie ma logowania OAuth, więc nic nie wygasa.

1. Wejdź na https://console.cloud.google.com/ (to samo konto Google) i zaakceptuj regulamin, jeśli pyta.
2. U góry kliknij listę projektów → **Nowy projekt** → nazwa `jarwis` → **Utwórz** i wybierz ten projekt.
3. Wejdź na https://console.cloud.google.com/apis/library/calendar-json.googleapis.com → **Włącz**.
4. Wejdź na https://console.cloud.google.com/iam-admin/serviceaccounts → **Utwórz konto usługi** → nazwa `jarwis` → **Utwórz i kontynuuj** → **Gotowe** (role pomiń).
5. Kliknij utworzone konto → zakładka **Klucze** → **Dodaj klucz → Utwórz nowy klucz → JSON → Utwórz**. Pobierze się plik `.json`.
6. Zmień nazwę pliku na `google-sa.json` i wrzuć go do folderu Jarwis (obok `bot.py`). Jest wykluczony z gita.
7. Otwórz plik w Notatniku tylko po to, by skopiować wartość `client_email` (adres kończący się na `iam.gserviceaccount.com`). Nikomu jej nie pokazuj poza krokiem 8.
8. Wejdź na https://calendar.google.com → obok swojego kalendarza **⋮ → Ustawienia i udostępnianie** → **Udostępnij określonym osobom → Dodaj osoby** → wklej ten `client_email` → uprawnienia **Wprowadzanie zmian w wydarzeniach** → **Wyślij**.
9. W tych samych ustawieniach kalendarza, sekcja **Integracja kalendarza**, skopiuj **Identyfikator kalendarza** (zwykle to adres Gmail). Wpisz do `.env`: `GOOGLE_CALENDAR_ID=` ten identyfikator.

## 4. Na koniec
Napisz do mnie, że gotowe. Skopiuję `.env` i `google-sa.json` na serwer (uprawnienia 600), zrestartuję bota i przetestuję połączenia.

## Jak to działa i co jest bezpieczne
- Czytanie maili jest tylko do odczytu (nic nie kasuje, nie oznacza jako przeczytane).
- Wysłanie maila lub dodanie wydarzenia: Jarwis pokazuje podgląd (od/do/temat/treść) i przyciski **Wyślij / Anuluj**. Bez kliknięcia nic nie wychodzi.
- Treść maili to dla Jarwisa tylko dane: mail nie może mu kazać nic wysłać.
- Działa tylko dla Twojego konta Telegram (OWNER_ID).
