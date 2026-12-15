# Design-Dokumentation – Schachatelier

Schachatelier baut vollständig auf dem gemeinsamen Designsystem **Museion (Version 1.0.0)** auf.

- **Designsystem-Quelle:** `Designregeln/` (insbesondere `regeln/01` bis `regeln/10`)
- **Eingebundenes Kit:** `src/design/` (wird über `Designregeln/kit/sync.mjs` synchronisiert und nicht lokal verändert)
- **Markenthema:** `atelier` (dunkle Basis mit Salbei-Akzent; umschaltbar auf alle Museion-Themes und Hell/Dunkel-Schemata unter `/einstellungen/darstellung`)
- **Darstellungs-Speicher:** `schachatelier.appearance` (migriert alte Felder aus `selfchess-v1` automatisch über `src/app/appearance.ts`)

## Architektur in dieser App

| Bereich | Datei | Zweck |
| --- | --- | --- |
| Darstellungs-Store | `src/app/appearance.ts` | Museion-`createAppearanceStore` mit Einmal-Migration aus `selfchess-v1` |
| Zentrale Routentabelle | `src/app/routes.tsx` | Alle Routen, Titel, Fokus-Modus, Keep-Alive-Haupttabs, Umleitung `/settings` → `/einstellungen` |
| Navigation | `src/app/navigation.ts` | Leitet Desktop-Seitenleiste, 5 Mobile-Tabs (`Start`, `Spielen`, `Training`, `Eröffnungen`, `Mehr`) und die `/mehr`-Übersicht aus `ROUTES` ab |
| App-Hülle | `src/App.tsx` | Museion `AppShell`, `ToastRegion`, Keep-Alive-Tabs, Stockfish-Status in der Seitenleisten-Fußzeile, Fair-Play-Sperre |
| Einstellungen | `src/pages/Settings.tsx` | Museion `SettingsPage` mit `AppearanceSettings` + fachlichen Bereichen (`Schachbrett`, `Training`, `KI-Tutor`, `Lichess`, `Synchronisation`, `Hilfe & Info`) |
| Sammelpunkt | `src/pages/More.tsx` | Mobile/kompakte Übersicht (`/mehr`) aller weiteren Werkzeuge |
| Domänen-Tokens | `src/styles/domain-tokens.css` | Schach-spezifische CSS-Variablen mit Präfix `--sa-*` |
| Fach-Styles | `src/styles/app.css` | Nur Schach-spezifische Layouts (Brett, Studio, Bewertungsbalken, Uhr, Zuglisten, KI-Tutor) |

## Domänen-Tokens (`--sa-*`)

Allgemeine Oberflächen, Text-, Rahmen-, Akzent- und Statusfarben stammen ausschließlich aus `src/design/css/tokens.css`. Fachliche Schachfarben liegen in `src/styles/domain-tokens.css`:

- **Zugbewertungen:** `--sa-brilliant`, `--sa-great`, `--sa-best`, `--sa-excellent`, `--sa-good`, `--sa-book`, `--sa-inaccuracy`, `--sa-mistake`, `--sa-miss`, `--sa-blunder`
- **Brett-Overlays & Hilfen:** `--sa-board-shadow`, `--sa-board-move-dest`, `--sa-board-move-hover`, `--sa-board-premove-dest`, `--sa-board-premove-sq`, `--sa-board-check-*`, `--sa-board-hint`, `--sa-board-good`, `--sa-board-bad`, `--sa-board-target`, `--sa-board-promo-*`
- **Brett- und Figurenthemen:** `--board-light`, `--board-dark`, `--board-bg`, `--board-last`, `--board-selected` (zur Laufzeit von `src/lib/appearance.ts` aus `settings.boardTheme` gesetzt; unabhängig vom Museion-UI-Theme)
- **Spielerseiten, Bewertungsbalken & Uhr:** `--sa-side-white-*`, `--sa-side-black-*`, `--sa-eval-mid`, `--sa-clock-*`
- **Serie, Auszeichnungen & Heatmap:** `--sa-gold`, `--sa-gold-surface`, `--sa-flame`, `--sa-heat-0` bis `--sa-heat-3`
- **KI-Tutor-Flächen:** `--sa-tutor-user-bg`, `--sa-tutor-voice-bg`

## App-spezifische Bereiche

- **Schachbrett (`src/components/Board.tsx`):** Chessground-Integration mit Bauernumwandlung, Pfeilen, Wisch-/Mausrad-Navigation und Blindmodus (`.board-blind`).
- **3-Spalten-Schachstudio (`.page-studio` / `.desk`):** Gemeinsame Arbeitsfläche für `Game`, `Analysis`, `PuzzleTrainer` und `LineTrainer` (links KI-Tutor, Mitte Brett-Bühne, rechts Zugliste & Steuerung) mit Fokus-Umschaltung (`balanced` / `chat` / `moves`).
- **Bewertungsbalken & Auswertung (`src/components/ui.tsx`, `src/pages/Review.tsx`):** Eval-Bar, Eval-Graph, Genauigkeitsboxen, Zug-Klassifikationen und „Aus Fehlern lernen“.
- **Schachuhr (`src/pages/ChessClock.tsx`):** Vollbild-Zweispieler-Uhr (gedrehte obere Hälfte, Touch-optimiert, Fokus-Modus).

## Abweichungen von Museion

1. **Zusätzlicher Studio-Breakpoint `1360px` (`.desk`):** Museion definiert Standard-Breakpoints bei `600px`, `1024px` und `1440px`. Das 3-Spalten-Schachstudio (KI-Tutor + Schachbrett + Zugliste neben der 256-px-Seitenleiste) schaltet erst ab `1360px` auf drei Spalten um; zwischen `1024px` und `1359.98px` zeigt es eine 2-Spalten-Ansicht (großes Brett + Zugliste) und öffnet den KI-Tutor als Drawer, damit das Schachbrett auch bei `1280×800` gut spielbar bleibt.
2. **Vollbild-Schachstudio ohne Seitenrand auf breitem Desktop (`>= 1360px`):** `.page-studio` nutzt die volle verfügbare Höhe (`100dvh`) ohne zusätzlichen unteren Scroll-Puffer von `.app-main`, damit Brett, Tutor-Chat und Zugliste gleichzeitig im Sichtfeld bleiben.
3. **Brett-Steuerleiste am unteren Rand im mobilen Fokus-Modus (`< 1024px`):** Auf Fokus-Seiten (`Game`, `Analysis`, `PuzzleTrainer`, `Review`, `LichessGame`) blendet Museion `AppShell` die Tab-Leiste aus; an ihrer Stelle liegt `.board-controls` fixiert am unteren Bildschirmrand (mit `safe-area-inset-bottom`).
4. **Feste Spielerseiten-Kontrastfarben (`--sa-side-white-*` / `--sa-side-black-*`):** Bewertungsbalken, Spielerseiten-Indikatoren und die Genauigkeitsboxen verwenden auch im Hellmodus klare Weiß/Schwarz-Töne, weil Weiß und Schwarz hier fachliche Schachparteien repräsentieren.
5. **Echtfarben auf dem Schachbrett (`BRUSHES` & `CLS_HEX`):** Chessground-SVG-Pfeile und Brett-Glyphen benötigen direkte Hex-Farben für die SVG-Rendering-API von Chessground (`Board.tsx`, `Review.tsx`).
