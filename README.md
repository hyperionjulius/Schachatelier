# Schachatelier

Private Windows-Desktop-App für Eröffnungstraining, Partienanalyse und Wiederholungen.

## Start

Das gepackte Programm liegt unter release/0.5.1/Schachatelier-win32-x64/Schachatelier.exe. Den ganzen Ordner zusammenlassen. Stockfish 19 und die Oberfläche werden lokal geladen.

Im Quellprojekt mit Node.js 24: npm ci, npm run build, npm start. Für das tragbare Windows-Paket danach npm run package.

## Training und Gespräch in 0.5.1

- Die Kennung **0.5.1** neben dem Namen zeigt die aktive Version. Eine bereits geöffnete ältere Instanz muss vor dem Wechsel regulär beendet werden.
- **Voice-Tutor** startet erst nach einem Klick. War der Tutor pausiert, aktiviert derselbe Klick das Gespräch. Die Windows-Spracherkennung läuft auch während der Antwort und zeigt vorläufige Wörter an. Eine neue erkannte Frage ersetzt die vorherige. „Stopp“ oder **Unterbrechen** beendet nur die Ausgabe. **Beenden**, der Wechsel der Seite oder der Fokusverlust schließen die Sprachsitzung. Bei Lautsprecherecho empfiehlt sich ein Headset.
- **Stockfish · lokal** gibt kurze Hinweise zur Stellung. Bei verbundenem ChatGPT-Tutor kann direkt am Mikrofon **ChatGPT · Sol** gewählt werden. Dabei gehen der erkannte Text, Stellung und kurzer Verlauf an OpenAI. Die Spracherkennung und Ausgabe bleiben unter Windows. Es ist kein Audio-Stream zur OpenAI Realtime API. Die Zeit bis zur Antwort hängt im ChatGPT-Modus auch von der Verbindung ab.
- Die Stopptaste im Chat bricht eine laufende Anfrage ab. Ein neues Gespräch legt die bisherige Unterhaltung im Verlauf ab. Gespeichert werden die letzten 40 Nachrichten. Im Abruf ohne Hilfe bleiben Chat und Lösungsvarianten verborgen.
- Die Stellung nach **1. e4 e5 2. Sf3 Sc6 3. c3** wird als Ponziani erkannt. Für eine Wiederholung stehen drei Linien bereit. Auf der rechten Seite kannst du eine Variante mit der Maus zeigen, anklicken und auf dem Brett nachspielen.
- Die Anzeige rechts trennt den Vergleich vor deinem Zug von der jetzigen Stellung. **Warum?** fragt den aktiven Tutor. **Tiefer prüfen** rechnet die aktuelle Stellung mit einem längeren Zeitlimit. Plus bedeutet Vorteil für Weiß, Minus Vorteil für Schwarz. Kurze Suchen können sich mit höherer Tiefe ändern.
- **Fortschritt** zeigt die letzten 7 oder 30 Tage mit selbst gelösten, unterstützten und verfehlten Versuchen. Über einen Tag erreichst du die Einzelzahlen. Der Lichess-Graph erscheint bei vorhandenen Ratingdaten.
- Die Bibliothek zählt große Puzzlebestände im Hintergrund. Bei unvollständigen Sitzungen erscheint ein Ersatzbrett. Der alte Entwurf bleibt in diesem Modus erhalten, bis du die Übernahme der neuen Stellung auswählst.

## Training seit 0.4.0

- **Variante auswählen** startet rechts einen Abruf ohne sichtbare Lösung. Die Italienische Partie enthält acht Linien. Die neuen Speziallinien sind einzeln spielbar. Ihr Gewicht in der gemischten Auswahl startet bei null, damit vorhandene Trainingspläne gleich bleiben. Die Gewichte stehen in Einstellungen → Training → Varianten gewichten.
- Bei einer Abweichung im Abruf bleibt die Stellung stehen. Die Glühbirne zeigt auf Wunsch den gesuchten Zug. Nach der Runde kannst du wiederholen oder gegen Stockfish weiterspielen.
- **Stellung selbst lösen** springt bei einer Ungenauigkeit oder einem Fehler vor den eigenen Zug. **Deine Folge** und **Bessere Folge** zeigen die berechneten Varianten. **Zurück zur Partie** oder Esc stellt die ursprüngliche Übung wieder her. Beim Blättern startet **Ab hier spielen** eine getrennte Fortsetzung.
- Rechtsklick markiert ein Feld. Ziehe mit der rechten Maustaste für Pfeile. Linksklick löscht Markierungen. Die Pfeiltasten links und rechts blättern durch Züge, Pos1 und Ende springen an die Enden.
- Bei aktiven Hinweisen erstellt das Atelier aus Fehlern im freien Spiel und gemischten Eröffnungstraining Wiederholungen ab 90 Centipawns Bewertungsverlust. Die kurze Stockfish-Suche ist eine Einschätzung. Ein vom Repertoire abweichender Zug kann schachlich gut sein. Mattwerte gehen nicht in den Centipawn-Durchschnitt ein.
- **Auswertung** zeigt in importierten Partien den Verlauf, Fehler und Aufgaben je Farbe. Prüfen lässt sich die Eröffnung bis zu 32 Halbzügen oder die ganze Partie. Die Suche erfasst auch ältere Einträge und zeigt bis zu 200 Partien pro Suchbegriff. Beendete freie Partien werden automatisch lokal archiviert.
- **Fortschritt** bündelt bis zu fünf fällige oder unsichere Stellungen, einschließlich Blindschach. Ältere Blindkarten werden aus der in ihrer Kennung gespeicherten FEN ergänzt. Die Trefferquote beschreibt die beobachteten Versuche. Sie ist keine Elo-Schätzung.
- Der Tutor behält den Gesprächskontext pro Runde. Ältere Nachrichten sind über die Uhr sichtbar. Die kurze lokale Antwort läuft auch ohne ChatGPT-Anmeldung.

## Training

Das Fenster öffnet direkt die Italienische Partie. Ziehen geht per Klick oder Drag-and-drop. Der Gegner ist Stockfish. Die Eröffnungsübung kann seine Antworten auf gewichtete Repertoirezüge einschränken. Im freien Spiel berechnet er die Antworten selbst.

Nach der Anmeldung beantwortet links GPT‑6.2 Sol Fragen zur aktuellen Brettstellung mit Reasoning-Stufe Medium. Über **Mit ChatGPT anmelden** bestätigst du einmal im Browser die Nutzung deines vorhandenen ChatGPT-Tarifs. Die App speichert die Verbindung getrennt von deinen Trainingsdaten im geschützten Windows-Benutzerprofil. Eine GPT-Anfrage enthält die aktuelle Frage, die Brettstellung mit geprüften Stockfish-Linien und bis zu sechs vorherige Chatnachrichten. Das Fenster zeigt, ob die Erklärung von Sol oder ein lokaler Stockfish-Hinweis ist. Der lokale Tutor-Modus steht unter Einstellungen → Tutor zur Auswahl.

Eigene ausgeführte Züge lösen einen kurzen Klang, einen Impuls am Zielfeld und bei einem kompatiblen, aktiven Controller eine kurze Vibration aus. Lautstärke und Controller-Haptik stehen in **Einstellungen → Darstellung**. Kurze Tutor-Antworten sind voreingestellt. Während ChatGPT antwortet, erscheint bereits ein lokaler Stockfish-Hinweis.

**Voice-Tutor** schaltet einen Gesprächsmodus ein, der Deutsch über die installierte Windows-Spracherkennung verarbeitet und über die lokale Windows-Stimme antwortet. Das Mikrofon wird beim Stoppen oder Verlassen des Trainingsfensters freigegeben. Der schnelle Sprachmodus nutzt Stockfish. Unter **Einstellungen → Tutor → Voice-Tutor** lässt sich auch der gewählte Tutor verwenden. Mit aktiviertem ChatGPT-Tutor gehen erkannte Frage und Brettstellung als Text an OpenAI.

Tutor und Zugliste lassen sich über die Vergrößern-Schaltflächen am Panel-Kopf fokussieren. Die Zugliste wächst im Fenster und zeigt Weiß und Schwarz in eigenen Spalten. **Neue Partie** bietet eine Startstellung, Farbe, Stockfish-Stärke und Zeitlimit pro Durchgang. Die Einstellungen bieten eine durchsuchbare Kategorienavigation, Brettvorschauen und Session-Vorlagen. Die Bibliothek akzeptiert PGN und FEN. In einer geladenen Partie findet die Hintergrundanalyse Fehlerstellungen für Wiederholungen. In Fortschritt erscheinen Lösungsversuche, fällige Aufgaben und nach Lichess-Synchronisierung der Ratingverlauf.

Neue Profile beginnen mit vier CC0-Beispielrätseln. Der vollständige Lichess-Puzzle-Export lässt sich als CSV oder CSV.ZST importieren und offline nach Rating, Motiv oder Eröffnung filtern. Die Bibliothek zeigt den tatsächlich lokalen Bestand. Der Meisterexplorer ist ohne Konto abrufbar. Gewertete Lichess-Partien und der Import eigener abgeschlossener Partien und Ratinghistorie verwenden einen persönlichen API-Token ohne Spielberechtigungen. Der erste Abruf eigener Partien beginnt mit den neuesten 250. Der Token liegt verschlüsselt im Windows-Benutzerprofil.

Blindschach unterstützt Eingabe in deutscher und internationaler algebraischer Notation, Figurenabfrage, komplette Rekonstruktion und zeitweises Anzeigen des Bretts. Zugansagen per Systemstimme sind optional. Das Kompetenzmodell nutzt nachvollziehbare Lösungs- und Hilfesignalwerte und einfache Wiederholungsintervalle. Backups der lokalen SQLite-Datenbank sind in den Einstellungen verfügbar.

## Prüfung und Ausbaustand

npm test startet die Kernprüfungen und native Playwright-Abläufe auf einem eigenen synthetischen Profil. Die Modellvertragsprüfung simuliert die ChatGPT-Anmeldung und die Responses-Schnittstelle. Ein Live-Test setzt die Autorisierung des persönlichen ChatGPT-Zugangs voraus. Das ungepackte Programm und das portable Windows-Paket verwenden dieselben Produktpfade.

Geräteübergreifende Synchronisation, diktierte Brettzüge, ein vollständiger lokaler Lichess-Eröffnungsindex und ein langfristig kalibriertes Kompetenzmodell sind spätere Ausbauschritte. Eröffnungsstatistiken bereits abgerufener Stellungen liegen im lokalen Cache.
