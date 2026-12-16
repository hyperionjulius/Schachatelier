# Design-Dokumentation – Schachatelier

Schachatelier baut vollständig auf dem gemeinsamen Designsystem **Museion (Version 1.3.1)** auf.

- **Designsystem-Quelle:** `Designregeln/` (insbesondere `regeln/01` bis `regeln/10`)
- **Eingebundenes Kit:** `src/design/` (wird über `Designregeln/kit/sync.mjs` synchronisiert und nicht lokal verändert)
- **Markenthema:** `atelier` (dunkle Basis mit Salbei-Akzent; umschaltbar auf alle Museion-Themes und Hell/Dunkel-Schemata unter `/einstellungen/darstellung`)
- **Darstellungs-Speicher:** `schachatelier.appearance` (migriert alte Felder aus `selfchess-v1` automatisch über `src/app/appearance.ts`)

## Architektur in dieser App

| Bereich | Datei | Zweck |
| --- | --- | --- |
| Darstellungs-Store | `src/app/appearance.ts` | Museion-`createAppearanceStore` mit Einmal-Migration aus `selfchess-v1` |
| Zentrale Routentabelle | `src/app/routes.tsx` | Alle Routen, Titel, Fokus-Modus, Keep-Alive-Haupttabs, Umleitung `/settings` → `/einstellungen` |
| Navigation | `src/app/navigation.ts` | Leitet Desktop-Top-Leiste („Mehr“-Menü), 5 Mobile-Tabs (`Start`, `Spielen`, `Training`, `Eröffnungen`, `Mehr`) und die `/mehr`-Übersicht aus `ROUTES` ab |
| App-Hülle | `src/App.tsx` | Eigene 52-px-Top-Leiste `.sa-topbar` (Desktop-Hülle, nach Museion-Muster `desktopNav="topbar"`), Kit-Tab-Leiste in der Touch-Hülle, `ToastRegion`, Keep-Alive-Tabs, Stockfish-Status, Fair-Play-Sperre mit „Zurück zur Partie“ |
| Touch/Desktop-Hülle | `src/lib/useMedia.ts`, `src/lib/useBoardLayout.ts` | `useIsMobile()` = Kit-`useTouchUi()`; Studio-Breakpoints nur mit `hover: hover` |
| Brett-Layout-Store | `src/lib/useBoardLayout.ts` | Persistenter Einklapp-Zustand für App-Seitenleiste, KI-Tutor-Spalte, rechte Steuerleiste, Zen-/Fokusmodus (`Z`) sowie Tastenkürzel (`H`, `S`, `T`, `R`, `F`) |
| Einstellungen | `src/pages/Settings.tsx` | Museion `SettingsPage` mit `AppearanceSettings` + fachlichen Bereichen (`Schachbrett`, `Training`, `KI-Tutor`, `Lichess`, `Synchronisation`, `Hilfe & Info`) |
| Sammelpunkt | `src/pages/More.tsx` | Mobile/kompakte Übersicht (`/mehr`) aller weiteren Werkzeuge |
| Domänen-Tokens | `src/styles/domain-tokens.css` | Schach-spezifische CSS-Variablen mit Präfix `--sa-*` |
| Fach-Styles | `src/styles/app.css` | Nur Schach-spezifische Layouts (Brett, Studio, Bewertungsbalken, Uhr, Zuglisten, KI-Tutor, scrollfreie `100dvh`-Brettansichten) |

## Domänen-Tokens (`--sa-*`)

Allgemeine Oberflächen, Text-, Rahmen-, Akzent- und Statusfarben stammen ausschließlich aus `src/design/css/tokens.css`. Fachliche Schachfarben liegen in `src/styles/domain-tokens.css`:

- **Zugbewertungen:** `--sa-brilliant`, `--sa-great`, `--sa-best`, `--sa-excellent`, `--sa-good`, `--sa-book`, `--sa-inaccuracy`, `--sa-mistake`, `--sa-miss`, `--sa-blunder`
- **Brett-Overlays & Hilfen:** `--sa-board-shadow`, `--sa-board-move-dest`, `--sa-board-move-hover`, `--sa-board-premove-dest`, `--sa-board-premove-sq`, `--sa-board-check-*`, `--sa-board-hint`, `--sa-board-good`, `--sa-board-bad`, `--sa-board-target`, `--sa-board-promo-*`
- **Brett- und Figurenthemen:** `--board-light`, `--board-dark`, `--board-bg`, `--board-last`, `--board-selected` (zur Laufzeit von `src/lib/appearance.ts` aus `settings.boardTheme` gesetzt; unabhängig vom Museion-UI-Theme)
- **Spielerseiten, Bewertungsbalken & Uhr:** `--sa-side-white-*`, `--sa-side-black-*`, `--sa-eval-mid`, `--sa-clock-*`
- **Serie, Auszeichnungen & Heatmap:** `--sa-gold`, `--sa-gold-surface`, `--sa-flame`, `--sa-heat-0` bis `--sa-heat-3`
- **KI-Tutor-Flächen:** `--sa-tutor-user-bg`, `--sa-tutor-voice-bg`

## Übersichtsseiten (Muster „Schnellzugriff statt Kachelwand“)

| Tab | Kennzahlenzeile (`StatLine`) | Schnellzugriff (`QuickAccess`) | Darunter |
| --- | --- | --- | --- |
| Start (`Home.tsx`) | Wertungen, Serie, Fälliges | Nächste Aufgaben aus dem Tagesplan | Lernpfad; Desktop-Nebenspalte: Lichess, Tagesaufgabe, letzte Partien, Aktivität |
| Spielen (`Play.tsx`) | Partien, Bilanz, Bot-Elo | Coach Theo (passt sich an) + Revanche / nächste Herausforderung / Lichess | „Eigene Partie“: gruppierte Gegnerliste + Elo-Feld (Zahl + Regler), Farbe, Zeit, Lernmodus; „Mehr zum Spielen“-Liste |
| Training (`Puzzles.tsx`) | Taktikwertung, gelöst, Serie | Taktik auf deinem Niveau + Partiefehler / Wiederholung / Tagesaufgabe / Baustelle | „Gezielt trainieren“: Motiv-Auswahl + schwache Motive als Chips; Spezialtraining-Liste |
| Eröffnungen (`Openings.tsx`) | Kurse, fällig, gelernt | Fällige Wiederholung → Weiterlernen → Empfehlung (aktive Kurse ausblendbar) | Werkzeugzeile, Kurszeilen mit einem Knopf |

Die letzte Auswahl in „Eigene Partie“ bleibt in `schachatelier.playSetup` gespeichert.

## App-spezifische Bereiche

- **Schachbrett (`src/components/Board.tsx`):** Chessground-Integration mit Bauernumwandlung, Pfeilen, Wisch-/Mausrad-Navigation, automatischer Größenanpassung über `ResizeObserver` + `.sa-board-fit` (`container-type: size`) und Blindmodus (`.board-blind`).
- **Einklappbares 3-Spalten-Schachstudio (`.page-studio` / `.desk`):** Gemeinsame Arbeitsfläche für `Game`, `Analysis`, `PuzzleTrainer` und `LineTrainer` (links KI-Tutor, Mitte Brett-Bühne, rechts Zugliste & Steuerung). App-Seitenleiste, Tutor und rechte Leiste sind unabhängig einklappbar (`panelLeft` / `panelRight`), sodass das Brett automatisch wächst; bei eingeklappter rechter Leiste bietet `.sa-stage-quickbar` direkte Schnellaktionen unter dem Brett.
- **Partiefehler als Zugfolge (`src/pages/Mistakes.tsx`):** Start ist die Stellung vor dem eigenen Fehler (der Gegnerzug davor wird vorgespielt), dann bis zu 3 eigene Züge der besten Fortsetzung; der Gegner antwortet. Gleichwertige Alternativen prüft Stockfish (≤ 4 % Gewinnchance Verlust) und rechnet die Fortsetzung neu. Neue Karten speichern `line`, `refute`, `evalBefore`, `evalAfter` (`autoReview.ts`); alte Karten nutzen die gespeicherte Partieanalyse oder verlängern per Stockfish. Danach „Warum?“: Partiezug vs. beste Folge mit Bewertung, was gedroht hätte, Vorschau am Brett.
- **Taktik-Rückblick (`src/pages/PuzzleTrainer.tsx`):** Erledigte Aufgaben der Sitzung lassen sich über „Vorherige Aufgabe“ (Desktop-Leiste, Brett-Kopf, Handy-Kopfzeile) oder die Sitzungspunkte öffnen – als Lese-Ansicht der Lösungsfolge mit ‹ › zwischen Aufgaben und „Zur aktuellen“. Die laufende Aufgabe bleibt unverändert.
- **Analyse in der Touch-Hülle (`src/pages/Analysis.tsx`, `.sa-analysis`, `.sa-an-panel`):** Kopfzeile nur Zurück · Eröffnung · Laden · ⋯; Engine-Zeile (antippen = bester Zug); Brett in voller Breite; darunter fester Bereich mit Reitern **Züge · Engine · Buch · Partien** (Bewertungsverlauf im Reiter Züge); Dock: Tutor, Engine, Drehen, Navigation. Querformat (iPad/Handy quer): Brett links in voller Höhe, Engine-Zeile + Bereich rechts.
  - **Hochformat:** Bewertungsbalken waagerecht unter dem Brett (`EvalBarH`), damit das Brett die volle Breite hat. Gilt genauso in der Partieanalyse (`/review`, Klasse `.sa-hbar`): Brett oben, Balken direkt darunter, Zugleiste unten.
  - **Freie Analyse** (keine Partie geladen – `gameMode` false; Partie-Laden per Link/PGN/Liste oder `?moves=` setzt ihn): statt Reiterbereich
    nur Zugleiste + die **drei besten Stockfish-Züge** als große Knöpfe unter dem Brett (antippen = spielen), die Engine-Zeile oben entfällt.
    Partien und Eröffnungsbuch öffnen sich über das Buch-Symbol oben als Fenster. Mit geladener Partie bleibt der Reiterbereich.
  - **Partien-Liste (Reiter bzw. Fenster):** Ein Klick öffnet – wie „Meine Partien“ – die Partieanalyse `/review/<id>` mit Zugbewertungen (die Partie wird dafür gespeichert und automatisch ausgewertet), nicht das freie Brett.
- **Scrollfreie Vollbild-Brettseiten (`.sa-board-page` & `.page-studio`):** Alle 16 Brettansichten (`Game`, `PuzzleTrainer`, `Analysis`, `LineTrainer`, `Review`, `LichessGame`, `LocalGame`, `EndgamePlay`, `Storm`, `Mistakes`, `Coordinates`, `Explorer`, `RepertoireEditor`, `LichessTv`, `Blindfold`, `Onboarding` Schritt 2) sperren auf `100dvh` ohne vertikales Scrollen:
  - **Touch-Hülle (Handy, iPad hoch und quer):** Kompakte einzeilige `.sa-mobile-topbar`, maximal großes Brett in `.sa-board-fit`, feste `.sa-mobile-dock` unten (auf `< 600 px` reine 44-px-Symbolknöpfe für Nebenaktionen wie Tipp/Lösung unten links; zentrale Weiter-Aktion direkt sichtbar). Sekundäre Inhalte (Einstellungen, Tipps, Chat, KI-Tutor) öffnen sich als Sheet (`Dialog`); Ausnahme Analyse (fester Bereich, s. o.).
  - **Desktop-Hülle `1024–1359 px` (Maus):** 2-Spalten-Studio (Brett + einklappbare rechte Leiste), KI-Tutor als Drawer. Ab `1360 px` drei Spalten.
  - Höhe in der Desktop-Hülle: `calc(100dvh - var(--sa-topbar-height))`, damit die Top-Leiste keinen Scroll-Überlauf erzeugt.
- **Bewertungsbalken & Auswertung (`src/components/ui.tsx`, `src/pages/Review.tsx`):** Eval-Bar, Eval-Graph, Genauigkeitsboxen, Zug-Klassifikationen und „Aus Fehlern lernen“.
- **Schachuhr (`src/pages/ChessClock.tsx`):** Vollbild-Zweispieler-Uhr (gedrehte obere Hälfte, Touch-optimiert, Fokus-Modus).

## Abweichungen von Museion

1. **Zusätzlicher Studio-Breakpoint `1360px` (`.desk`, nur mit `hover: hover`):** Museion definiert Standard-Breakpoints bei `600px`, `1024px` und `1440px`. Das 3-Spalten-Schachstudio (KI-Tutor + Schachbrett + Zugliste) schaltet erst ab `1360px` auf drei Spalten um; zwischen `1024px` und `1359.98px` zeigt es eine 2-Spalten-Ansicht (großes Brett + einklappbare Steuerleiste) und öffnet den KI-Tutor als Drawer, damit das Schachbrett auch in schmalen Desktop-Fenstern maximal groß bleibt. iPads bekommen seit Museion 1.3 die Touch-Hülle.
2. **Vollbild-Brettansichten ohne Seiten-Scroll (`100dvh`):** `.page-studio` und `.sa-board-page` nutzen die exakt verfügbare Viewport-Höhe (`100dvh`, `overflow: hidden`) ohne unteren Scroll-Puffer von `.app-main`, damit das Schachbrett und alle Kernaktionen jederzeit ohne Scrollen im Blick bleiben.
3. **Feste Aktionsleiste am unteren Rand im Fokus-Modus der Touch-Hülle:** Auf Fokus-Brettseiten blendet Museion `AppShell` die Tab-Leiste aus; an ihrer Stelle sitzt `.sa-mobile-dock` als fester Flex-Fuß mit `safe-area-inset-bottom`.
4. **Feste Spielerseiten-Kontrastfarben (`--sa-side-white-*` / `--sa-side-black-*`):** Bewertungsbalken, Spielerseiten-Indikatoren und die Genauigkeitsboxen verwenden auch im Hellmodus klare Weiß/Schwarz-Töne, weil Weiß und Schwarz hier fachliche Schachparteien repräsentieren.
5. **Echtfarben auf dem Schachbrett (`BRUSHES` & `CLS_HEX`):** Chessground-SVG-Pfeile und Brett-Glyphen benötigen direkte Hex-Farben für die SVG-Rendering-API von Chessground (`Board.tsx`, `Review.tsx`).
6. **Eigene Desktop-Top-Leiste statt `AppShell desktopNav="topbar"`:** `.sa-topbar` in `App.tsx` folgt dem Museion-Aufbau (Marke · ≤ 5 Ziele + „Mehr“ · Status, „Neu“, Profil, Zahnrad), bindet aber laufende Lichess-Partien direkt in die Leiste ein.
7. **Analyse-Arbeitsbereich unter dem Brett:** Statt Zuglisten-Sheet ein fester Reiterbereich (Museion 1.3 „Arbeitsbereich mit Reitern“) – in Schachatelier zuerst umgesetzt.
