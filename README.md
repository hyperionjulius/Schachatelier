# SelfChess

Selbstgehosteter Schachtrainer für Docker & Homeserver – kombiniert die Web/PWA-Plattform mit KI-Tutor-, Voice-, MoveFeedback-, Eröffnungs- und Blindschach-Studio.

## Features

- **Spielen & Bots:** 13 Persönlichkeits-Bots (250–3200 Elo) + adaptiver Coach Theo, 2-Spieler lokal, Schachuhr, Live-MoveFeedback („Dein letzter Zug“ mit „Stellung selbst lösen“, „Warum?“, „Tiefer prüfen“ und Zugfolgen-Vorschau).
- **KI- & Voice-Tutor:** Deterministischer lokaler Stockfish-Tutor (offline, 0 €) + optionaler Cloud-AI-Tutor (`OPENAI_API_KEY` / OpenAI-kompatibler Endpoint) mit Anti-Halluzinations-Prüfung gegen Stockfish-Varianten, Kurz/Ausführlich-Modus und Browser-Voice-Tutor (Web Speech API, Deutsch).
- **Eröffnungen & Explorer:** 14 integrierte Kurse mit 68 Linien (inkl. Italienische Partie mit 8 Varianten inkl. Evans-Gambit und Möller-Angriff, Ponziani-Eröffnung mit 3 Linien, klassisches Sizilianisch im Najdorf-Kurs), Repertoire-Editor, SM-2-Line-Trainer, 3.865-Varianten-Offline-ECO-Explorer **plus Lichess Masters Explorer** (mit 7-Tage-SQLite-Cache).
- **Taktik & Endspiele:** 30.854 Offline-Lichess-Aufgaben (26 Rating-Bänder), 60+ Motive, Puzzle Storm, Koordinatentrainer, 11 Endspiel-Lektionen, Partiefehler-SRS.
- **Blindschach & Visualisierung (`/blindfold`):** Verdecktes Spiel gegen Stockfish, DE/EN-SAN-Eingabe, gesprochene Züge, „Kurz zeigen“ (3,5 s), Felder-Abfrage und interaktive Stellungsrekonstruktion.
- **Analyse & Partie-Review:** Varianten-Analysebrett (Stockfish 19 WASM, MultiPV 3), Chess.com-ähnliches Game Review, PGN/Lichess/Chess.com-Import.
- **Lichess-Integration (`/lichess`):** Der Lichess-Bereich ist bewusst schlank – **spielen und Wertungen**: Konto per Lichess-Anmeldung (OAuth/PKCE) oder persönlichem Token verbinden; Wertungen mit Verlauf; echte Partien über die Board-API (Gegnersuche ab Schnellschach, Freunde herausfordern inkl. Blitz, Fernschach) mit Uhr, Remis/Zurücknahme/Aufgabe, Chat und Blind-/Sprachmodus; laufende Partien und Herausforderungen; Lichess-TV mit Stockfish und Sprachkommentar. Alles andere bleibt an seinem Platz und ist dort verknüpft: Lichess-Wertungen erscheinen auf Start, Spielen und Profil; Aufgaben im Training zählen (abschaltbar) für die Lichess-Aufgabenwertung, weil die Offline-Aufgaben echte Lichess-Aufgaben sind; Kurse lassen sich auf der Kursseite als private Lichess-Studie exportieren; Lichess-Partien landen automatisch in „Meine Partien“ und werden ausgewertet (Fehler ins Training, Repertoire-Check). Gegen Computer spielt man mit den Bots des Ateliers. **Fair Play:** Während einer Echtzeitpartie sind Engine, Tutor, Eröffnungsbaum und Training in der ganzen App gesperrt (Browser und Server).
- **Homeserver-Sync & SQLite:** Node-24-Backend mit SQLite (`/data/selfchess.sqlite`, abwärtskompatibel zu bestehenden `schachatelier.sqlite`-Datenbanken), automatischem Geräte-Sync (`/sync/*`), 7-Tage-rollierenden Backups, Online-SQLite-Backup-Download (`/api/backup/download`) und AES-256-GCM-Verschlüsselung für optionale Tokens.

## Schnellstart mit Docker (Homeserver)

```bash
cp .env.example .env
# Optional: OPENAI_API_KEY in .env setzen für Cloud-AI-Tutor (ohne Key läuft der lokale Stockfish-Tutor komplett offline)
docker compose up -d --build
```

Danach erreichbar unter `http://<homeserver-ip>:4848`.
Alle Daten (SQLite-Datenbank, Sync-Stände, Backups, Caches) liegen persistent in `./data` (`/data` im Container).

### Deploy per Paket (ohne Git auf dem Server)

```bash
# auf dem PC
npm run pack                                   # erzeugt selfchess.tar.gz
scp selfchess.tar.gz cs@192.168.178.103:/tmp/

# auf dem Server (im bisherigen SelfChess-Ordner)
cd /opt/docker/selfchess
sudo docker compose down                       # alten Container stoppen, gibt Port 4848 frei
sudo tar -xzf /tmp/selfchess.tar.gz            # ersetzt die App-Dateien, data/ bleibt
sudo docker compose up -d --build --remove-orphans
```

Updates: dieselben Schritte wiederholen – `data/` bleibt erhalten.

**Umstieg von SelfChess:** Beim ersten Start übernimmt der Server den alten Sync-Stand aus `data/` (`state.json`, `backup-*.json`) automatisch in die SQLite-Datenbank. Die Originaldateien bleiben als Sicherung liegen, Vorhandenes wird nie überschrieben. Browser unter derselben Adresse behalten ihren lokalen Stand ohnehin (gleicher Speicherschlüssel).

### Lichess verbinden

In der App unter **Lichess** auf „Bei Lichess anmelden“ tippen. Lichess leitet danach zu `<App-Adresse>/api/lichess/oauth/callback` zurück – eine App-Registrierung ist nicht nötig. Läuft die App hinter einem Reverse Proxy, `PUBLIC_URL` in `.env` setzen. Alternativ einen persönlichen Token mit den Rechten `board:play`, `challenge:read/write`, `puzzle:read/write`, `study:read/write` eintragen. Der Token liegt AES-256-GCM-verschlüsselt in SQLite und verlässt den Server nie; Live-Partien laufen über Server-Sent Events vom Server zum Browser.

> **Sicherheitshinweis:** Wie bei SelfChess ist der Container für den Einsatz im Heimnetzwerk (LAN / VPN / Tailscale) oder hinter einem passwortgeschützten Reverse Proxy (z. B. Caddy, Traefik, Nginx Proxy Manager) gedacht.

## Lokale Entwicklung (Node.js 24)

```bash
npm ci
npm run build
npm run server   # startet http://localhost:4848 (Frontend + API + SQLite)
```

Für Live-Reload im Entwicklungsmodus (2 Terminals):

```bash
npm run server   # Backend auf Port 4848
npm run dev      # Vite Dev Server mit Proxy für /api und /sync
```

## Tests & Prüfungen

```bash
npm run lint       # oxlint
npm run validate   # validiert alle 68 Eröffnungslinien und 11 Endspiele
npm test           # Vitest UI/Sync-Tests + Node-24-Server/SQLite-Tests
npm run build      # TypeScript (tsc -b) + Vite Production Build
```
