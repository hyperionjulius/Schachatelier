# Design-Dokumentation – Schachatelier

Schachatelier baut vollständig auf dem gemeinsamen Designsystem **Museion (Version 1.1.0)** auf.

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
| App-Hülle | `src/App.tsx` | Museion `AppShell` (mit `sidebarCollapsible`), `ToastRegion`, Keep-Alive-Tabs, Stockfish-Status in der Seitenleisten-Fußzeile, Fair-Play-Sperre |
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

## App-spezifische Bereiche

- **Schachbrett (`src/components/Board.tsx`):** Chessground-Integration mit Bauernumwandlung, Pfeilen, Wisch-/Mausrad-Navigation, automatischer Größenanpassung über `ResizeObserver` + `.sa-board-fit` (`container-type: size`) und Blindmodus (`.board-blind`).
- **Einklappbares 3-Spalten-Schachstudio (`.page-studio` / `.desk`):** Gemeinsame Arbeitsfläche für `Game`, `Analysis`, `PuzzleTrainer` und `LineTrainer` (links KI-Tutor, Mitte Brett-Bühne, rechts Zugliste & Steuerung). App-Seitenleiste, Tutor und rechte Leiste sind unabhängig einklappbar (`panelLeft` / `panelRight`), sodass das Brett automatisch wächst; bei eingeklappter rechter Leiste bietet `.sa-stage-quickbar` direkte Schnellaktionen unter dem Brett.
- **Scrollfreie Vollbild-Brettseiten (`.sa-board-page` & `.page-studio`):** Alle 16 Brettansichten (`Game`, `PuzzleTrainer`, `Analysis`, `LineTrainer`, `Review`, `LichessGame`, `LocalGame`, `EndgamePlay`, `Storm`, `Mistakes`, `Coordinates`, `Explorer`, `RepertoireEditor`, `LichessTv`, `Blindfold`, `Onboarding` Schritt 2) sperren auf `100dvh` ohne vertikales Scrollen:
  - **Handy & Hochformat-iPad (`< 1024 px`):** Kompakte einzeilige `.sa-mobile-topbar`, maximal großes Brett in `.sa-board-fit`, feste `.sa-mobile-dock` unten (auf `< 600 px` reine 44-px-Symbolknöpfe für Nebenaktionen wie Tipp/Lösung unten links; zentrale Weiter-Aktion direkt sichtbar). Sekundäre Inhalte (Zuglisten, Einstellungen, Verlauf, Tipps, Chat, KI-Tutor) öffnen sich als Sheet (`Dialog`).
  - **iPad-Querformat (`1024–1359 px`):** App-Seitenleiste startet auf Fokus-Seiten automatisch eingeklappt (jederzeit per Klick wieder einblendbar); rechte Leiste ebenfalls einklappbar.
- **Bewertungsbalken & Auswertung (`src/components/ui.tsx`, `src/pages/Review.tsx`):** Eval-Bar, Eval-Graph, Genauigkeitsboxen, Zug-Klassifikationen und „Aus Fehlern lernen“.
- **Schachuhr (`src/pages/ChessClock.tsx`):** Vollbild-Zweispieler-Uhr (gedrehte obere Hälfte, Touch-optimiert, Fokus-Modus).

## Abweichungen von Museion

1. **Zusätzlicher Studio-Breakpoint `1360px` (`.desk`):** Museion definiert Standard-Breakpoints bei `600px`, `1024px` und `1440px`. Das 3-Spalten-Schachstudio (KI-Tutor + Schachbrett + Zugliste) schaltet erst ab `1360px` auf drei Spalten um; zwischen `1024px` und `1359.98px` zeigt es eine 2-Spalten-Ansicht (großes Brett + einklappbare Steuerleiste) und öffnet den KI-Tutor als Drawer, damit das Schachbrett auch auf iPads im Querformat maximal groß bleibt.
2. **Vollbild-Brettansichten ohne Seiten-Scroll (`100dvh`):** `.page-studio` und `.sa-board-page` nutzen die exakt verfügbare Viewport-Höhe (`100dvh`, `overflow: hidden`) ohne unteren Scroll-Puffer von `.app-main`, damit das Schachbrett und alle Kernaktionen jederzeit ohne Scrollen im Blick bleiben.
3. **Feste Aktionsleiste am unteren Rand im mobilen Fokus-Modus (`< 1024px`):** Auf Fokus-Brettseiten blendet Museion `AppShell` die Tab-Leiste aus; an ihrer Stelle sitzt `.sa-mobile-dock` als fester Flex-Fuß mit `safe-area-inset-bottom`.
4. **Feste Spielerseiten-Kontrastfarben (`--sa-side-white-*` / `--sa-side-black-*`):** Bewertungsbalken, Spielerseiten-Indikatoren und die Genauigkeitsboxen verwenden auch im Hellmodus klare Weiß/Schwarz-Töne, weil Weiß und Schwarz hier fachliche Schachparteien repräsentieren.
5. **Echtfarben auf dem Schachbrett (`BRUSHES` & `CLS_HEX`):** Chessground-SVG-Pfeile und Brett-Glyphen benötigen direkte Hex-Farben für die SVG-Rendering-API von Chessground (`Board.tsx`, `Review.tsx`).
