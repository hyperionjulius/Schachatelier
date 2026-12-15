# Schachatelier Design- und App-Logik-Vertrag

Gemeinsamer Vertrag mit Klangraum (`klangraum/docs/DESIGN.md`). Beide Apps teilen die Palette-Mathematik, die zwei Achsen der Darstellung und das Muster der Einstellungen. Eigenständig bleiben Schachatelier: AppBar, Studio-Arbeitsfläche und Brett.

## Prinzipien

Brett, Zugfolge und Tutor stehen im Vordergrund. Die Oberfläche bleibt ruhig, damit Figuren und Bewertungen die stärksten Farbsignale sind. Die Darstellung gilt pro Gerät. Ein Wechsel von Modus, Design oder Akzent lässt laufende Partien, Analysen und Trainingssitzungen unverändert.

## Darstellung: zwei Achsen

| Achse | Feld | Werte | Standard |
|---|---|---|---|
| Erscheinungsbild | `colorScheme` | `system`, `light` (Hell), `dark` (Dunkel) | `dark` |
| Design-Preset | `uiTheme` | `atelier`, `klangraum`, `nacht`, `papier`, `ozean`, `glut` | `atelier` |
| Akzentfarbe | `accent` | `preset`, `sage`, `emerald`, `ocean`, `amber`, `violet`, `coral` | `preset` |
| Eigene Farbe | `customAccent` | `#rrggbb` oder `null` | `null` |

- Jedes Preset definiert eine Saat aus `canvas` und `accent` für Hell und Dunkel (`UI_PRESETS` in `src/lib/appearance.ts`). Alle weiteren Farben werden aus diesen Werten abgeleitet.
- `System` folgt `prefers-color-scheme` live. Ohne `matchMedia` gilt Dunkel.
- Die Akzent-Saat wird in dieser Reihenfolge gewählt: zuerst `customAccent`, dann die kuratierte Farbe in der Variante des aktiven Modus, sonst die Signaturfarbe des Presets.
- Migration in `normalizeState`: `system` wird zu System + Schachatelier. `paper` und `sand` werden zu Hell + Papier. `slate` und `midnight` werden zu Dunkel + Nacht. `forest` wird zu Dunkel + Schachatelier. Unbekannte Werte fallen auf den Standard zurück, eine ungültige `customAccent` auf `null`.

| Preset | Charakter |
|---|---|
| Schachatelier | Salbei auf Schiefer bzw. kühlem Papier |
| Klangraum | Koralle auf Graphit bzw. warmem Hell |
| Nacht | OLED-Schwarz bzw. kühles Blau |
| Papier | Creme und Ocker, dunkel warmes Braun |
| Ozean | Eisblau und Petrol |
| Glut | Rosé und Pflaumenrot |

## Palette-Engine

`derivePalette(preset, scheme, seed)` portiert `mix()`, `luminance()`, `contrastRatio()` und `fitContrast()` unverändert aus Klangraum. `fitContrast` verschiebt eine Farbe per binärer Suche so wenig wie möglich zum Textpol, bis sie auf **allen** übergebenen Flächen den Mindestkontrast erreicht.

- **Flächen:** `--bg` ist die Leinwand. `--bg-2`, `--panel`, `--panel-2`, `--panel-3` und `--surface-composer` entstehen aus der Leinwand und der akzentgetönten Textfarbe. Im Hellmodus werden Karten zu Weiß angehoben, das ist die einzige Abweichung von Klangraum. Klangraum-Aliase: `--surface`, `--surface-2`, `--surface-3`.
- **Text ≥ 4,5:1** auf jeder Fläche: `--text`, `--text-2` (`--muted`), `--text-3`, `--accent`, Statusfarben (`--gold`, `--red`, `--blue`, `--orange`, `--purple`, `--teal`, `--signal`) und Zugbewertungen (`--brilliant` … `--miss`). Akzent und Statusfarben werden zusätzlich auf ihrer eigenen getönten Fläche geprüft (`--accent-soft`, `--gold-soft`).
- **Akzentpaar:** `--accent-ink` ist Schwarz oder Weiß, je nachdem, was stärker kontrastiert. `--accent-2` dient als Hover-Ton des Hauptknopfs und hält zu `--accent-ink` ebenfalls 4,5:1.
- **Bediengrenzen ≥ 3:1:** `--control-border` für Eingaben, Segmentschalter, Auswahllisten und Schalter. `--line` und `--line-2` sind dekorative Trenner ohne Kontrastpflicht.
- **Weitere Rollen:** `--focus`, `--accent-wash`, `--danger`/`--danger-surface`/`--danger-ink`, `--warning`/`--warning-surface`/`--warning-ink`, `--success`, `--shadow`, `--shadow-color`, `--scrim`.
- `applyUiAppearance` schreibt alle Variablen auf `<html>`. Dazu setzt es `data-mode`, `data-theme`, `data-density`, `data-scale` und `data-reduced-motion`. `<meta name="theme-color">` erhält die AppBar-Fläche `--panel`.
- Ein Regressionstest prüft alle Presets in Hell und Dunkel, jede Akzentfarbe und mehrere eigene Farben (`tests/sync.test.ts`).

Neue Oberflächen beziehen ihre Farben nur aus diesen Rollen. Feste Hex-Werte sind ausschließlich für Brettfarben, Figurensets und Pfeil-Pinsel zulässig.

## Typografie, Raster, Dichte

- Schrift: `--font` (DM Sans, Manrope, System oder Serif), Überschriften `--font-display`. Textgröße 92 / 100 / 108 / 115 % über `--ui-scale` und die Wurzelschriftgröße.
- Grundraster 4 px. Abstände, Kartenpolster und Zeilenhöhen sind Vielfache von 4.
- Dichte: Kompakt, Standard oder Luftig über `--density`, `--page-pad`, `--card-pad`, `--row-pad` und `--grid-gap`.
- Eckenradius: Scharf (4/4 px), Atelier (10/8 px) oder Weich (16/12 px) über `--radius` und `--radius-sm`.
- Touch-Ziele mindestens 44 × 44 px. Dazu zählen Farbtöpfe, Segmente bei grobem Zeiger, die Trefferfläche der Schalter, Zurück-Knöpfe und Listenzeilen.
- **Reduzierte Bewegung** begrenzt CSS-Übergänge, Animationen und Smooth-Scroll. Am Brett erhält Chessground `animation: { enabled: false, duration: 0 }`.

## Layout

- **AppBar:** 52 px (`--appbar-h`), Marke links, fünf Text-Tabs mittig und ein gruppiertes Menü „Mehr“. Rechts stehen „Neu“, Profil und das Zahnrad. Ein Klick auf das Zahnrad in den Einstellungen führt zur erhaltenen Sitzung zurück.
- **Studio (`.desk`):** Ab 1180 px drei bündige Spalten ohne Außenabstand. Links Tutor, in der Mitte das Brett, rechts Züge und Steuerung. Die Seitenspalten sind `--panel` mit Haarlinie und scrollen jeweils für sich. Die Fußleiste rechts bleibt sichtbar. `data-focus` verbreitert Chat oder Zugliste.
- **Handy:** Brett-Seiten im Fokusmodus ohne untere Leiste. Sonst stehen vier Haupt-Tabs und „Mehr“ unten. Die Kopfzeile zeigt Titel und Zurück.

## Einstellungen

- Adressen: `/einstellungen` (Übersicht) und `/einstellungen/<bereich>` mit den Bereichen `darstellung`, `training`, `tutor`, `sync` und `daten`. `/settings` bleibt als Alias erhalten. Alle drei Pfade sind auch während der Fair-Play-Sperre erreichbar.
- **Sitzungserhalt:** Eine offene Nicht-Tab-Seite wie Partie, Analyse oder Training bleibt gerendert, solange die Einstellungen offen sind. „← Zurück zu …“ und das Zahnrad kehren in denselben Zustand zurück.
- **Ab 760 px:** Zwei Spalten. Links eine klebende Rail mit Live-Suche und Bereichen (Icon, Titel, kurze Unterzeile). Rechts gruppierte Abschnitte. Der Bereichswechsel ersetzt die Adresse und erzeugt keinen Verlaufseintrag.
- **Unter 760 px:** Liste (`/einstellungen`) und Bereich (`/einstellungen/<bereich>`) sind getrennte Ansichten. Der Bereich wird auf den Verlauf gelegt. „‹ Alle Einstellungen“ führt zur Liste zurück.
- **Suche:** Sie durchsucht Titel, Unterzeile, Stichwörter und Bereich. Ein Treffer öffnet den Bereich und scrollt zur Option (`#opt-<id>`), bei reduzierter Bewegung ohne Animation.
- **Bedienelemente** (`src/components/SettingsControls.tsx`): Bis zu vier Optionen erscheinen als Segmentschalter aus nativen Radios, mehr als vier als native `<select>`. An/Aus nutzt `role="switch"`. Erscheinungsbild und Designs erscheinen als Mini-Fenster-Karten aus AppBar, drei Spalten und Brett. Der Akzent wird über runde Farbtöpfe gewählt, ergänzt um ein natives `<input type="color">` mit „Zurücksetzen“. Bretter und Figuren sind Radio-Karten. „Standard wiederherstellen“ setzt nur die Darstellung zurück.
- Darstellung gliedert sich in „Farbe & Design“, „Typografie & Layout“ und „Schachbrett & Figuren“. Zur letzten Gruppe gehören 8 Bretter, 8 Figurensets, Koordinaten, mögliche Züge, Animation und Notation.

## Zustände

- Auswahl, Fehler und Status werden neben der Farbe auch durch Form oder Text gekennzeichnet: Ring, Häkchen, Beschriftung oder `aria-checked`.
- Der Tastaturfokus ist immer sichtbar (`--focus`, 2 px).
- Deaktivierte Knöpfe sind zu 45 % deckend und zeigen `cursor: not-allowed`.
