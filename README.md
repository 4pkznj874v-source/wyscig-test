# WYŚCIG - prototyp gry TV + telefony

## Pliki
- `index.html` - interfejs hosta i telefonu
- `style.css` - wygląd
- `app.js` - logika gry i synchronizacja
- `firebase-config.js` - tutaj wklejasz konfigurację Firebase
- `database.rules.json` - reguły testowe Realtime Database

## Ważne
Reguły w `database.rules.json` są celowo otwarte, żeby prototyp można było szybko uruchomić. Nie używaj ich w produkcji.

## Cel gry
Host tworzy 4-cyfrowy pokój. Gracze dołączają telefonami. Po starcie każdy klika przycisk. Każde kliknięcie przesuwa gracza o jedno pole. Pierwszy gracz na polu 25 wygrywa.
