import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright';
import { installVoiceFixture } from './fixtures/voice.mjs';
import { installChatGPTFixture } from './fixtures/chatgpt.mjs';

let app, page, profile;
const errors = [];
const screenshotDir = process.env.SCHACH_SCREENSHOT_DIR;

async function launch() {
  const running = await _electron.launch({
    ...(process.env.SCHACH_PACKED_EXE ? { executablePath: process.env.SCHACH_PACKED_EXE } : { args: ['.'] }),
    env: { ...process.env, SCHACH_TEST_DATA: profile },
  });
  await installChatGPTFixture(running);
  try {
    const window = await running.firstWindow({ timeout: 18000 });
    await running.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.setAudioMuted(true);
    });
    window.on('pageerror', error => errors.push(error.message));
    return { running, window };
  } catch (error) {
    await running.close().catch(() => {});
    throw error;
  }
}

before(async () => {
  const packed = process.env.SCHACH_PACKED_EXE;
  if (!packed) execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], { stdio: 'pipe' });
  const proof = process.env.SCHACH_PACKED_PROOF
    ? JSON.parse(await fs.readFile(process.env.SCHACH_PACKED_PROOF, 'utf8')) : null;
  if (proof) assert.equal(path.resolve(packed), path.resolve(proof.executable));
  const expectedHash = proof?.sha256 || process.env.SCHACH_PACKED_BUNDLE_HASH;
  if (packed && expectedHash) {
    const bundle = path.join(path.dirname(packed), 'resources', 'app.asar');
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(bundle)) hash.update(chunk);
    assert.equal(hash.digest('hex'), expectedHash);
  }
  profile = await fs.mkdtemp(path.join(os.tmpdir(), 'atelier-audit-'));
  const { running, window } = await launch();
  app = running; page = window;
});

after(async () => {
  await app?.close();
});

const button = (name, exact = true) => page.getByRole('button', { name, exact });
const heading = name => page.getByRole('heading', { name, exact: true });
const square = name => page.locator('.workbench [data-square="' + name + '"]');
async function move(from, to) { await square(from).click(); await square(to).click(); }
async function waitForText(selector, text) {
  await page.locator(selector).filter({ hasText: text }).first().waitFor({ timeout: 18000 });
}

test('Native App startet in einer Italienisch-Übung mit eindeutigen Stockfish-Kandidaten', async () => {
  await heading('Italienische Partie').waitFor();
  await waitForText('.engine-panel .panel-title p', /Tiefe/);
  const variants = await page.locator('.pv-row > span').allTextContents();
  assert.ok(variants.length >= 2 && variants.length <= 3);
  assert.equal(new Set(variants.map(text => text.split(' ')[0])).size, variants.length);
  assert.equal(await page.locator('.workbench [data-square]').count(), 64);
  assert.equal(await page.getByRole('textbox', { name: 'Nachricht an den Tutor' }).count(), 1);
  assert.deepEqual(errors, []);
  if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'desktop.png'), animations:'disabled'});
});

test('Tutor und Züge sind größer und lassen sich unabhängig fokussieren', async () => {
  const tutor = page.locator('.tutor');
  const moves = page.locator('.side');
  const field = page.getByRole('textbox', { name: 'Nachricht an den Tutor' });
  const width = locator => locator.evaluate(element => element.getBoundingClientRect().width);
  const oldChatWidth = await width(tutor);
  const oldMovesWidth = await width(moves);
  assert.ok(oldChatWidth > 320 && oldMovesWidth > 320);
  assert.ok(await field.evaluate(element => element.clientHeight >= 72));
  await button('Tutor vergrößern').click();
  assert.ok(await width(tutor) > oldChatWidth + 25);
  assert.equal(await button('Tutor verkleinern').getAttribute('aria-pressed'), 'true');
  await button('Zugliste vergrößern').click();
  assert.ok(await width(moves) > oldMovesWidth + 25);
  await page.getByRole('table', { name: 'Zugliste' }).getByRole('columnheader', { name: 'Schwarz' }).waitFor();
  await button('Zugliste verkleinern').click();
  assert.equal(await width(tutor), oldChatWidth);
  if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'arbeitsplatz.png'), animations:'disabled'});
  const size = await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    const previous = window.getSize();
    window.setSize(970, 710);
    return previous;
  });
  const horizontalFit = () => page.evaluate(() => {
    const root = document.documentElement, tabs = document.querySelector('.panel-tabs');
    const labelsFit = Array.from(tabs.querySelectorAll('button')).every(button => {
      const label = document.createRange();
      label.selectNodeContents(button);
      const text = label.getBoundingClientRect();
      const bounds = button.getBoundingClientRect();
      return text.left >= bounds.left && text.right <= bounds.right;
    });
    return root.scrollWidth === root.clientWidth && tabs.scrollWidth === tabs.clientWidth && labelsFit;
  });
  try {
    await page.waitForFunction(() => window.innerWidth < 1000);
    await button('Tutor vergrößern').click();
    assert.equal(await horizontalFit(), true);
    if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'arbeitsplatz-kompakt.png'), animations:'disabled'});
    await button('Zugliste vergrößern').click();
    assert.equal(await horizontalFit(), true);
  } finally {
    const restoreFocus = button('Zugliste verkleinern').or(button('Tutor verkleinern'));
    if (await restoreFocus.count()) await restoreFocus.click();
    await app.evaluate(({ BrowserWindow }, previous) => BrowserWindow.getAllWindows()[0].setSize(...previous), size);
  }
});

test('Illegale Brettzüge werden abgewiesen, Stockfish zieht die gewählte Eröffnungsantwort', async () => {
  await move('e2','e5');
  assert.match(await square('e2').getAttribute('aria-label'), /Bauer/);
  assert.equal(await square('e5').getAttribute('aria-label'), 'e5');
  await move('e2','e4');
  await page.locator('.move-row').getByRole('button', { name: 'e5', exact: true }).waitFor({ timeout: 18000 });
  assert.match(await square('e4').getAttribute('aria-label'), /Bauer/);
  assert.match(await square('e5').getAttribute('aria-label'), /Bauer/);
  await waitForText('.move-feedback-status', 'Guter Zug');
  assert.equal(await page.locator('.move-feedback-san').textContent(), 'e4');
});

async function askTutor(text) {
  await page.getByRole('textbox', { name: 'Nachricht an den Tutor' }).fill(text);
  await button('Nachricht senden').click();
}

test('Einstellungen haben Kategorien, Direktzugriffe und erhalten die laufende Partie', async () => {
  const draft = page.getByRole('textbox', { name: 'Nachricht an den Tutor' });
  await draft.fill('Noch nicht gesendete Frage');
  await button('Session konfigurieren').click();
  await page.getByRole('main', { name: 'Einstellungen' }).waitFor();
  await heading('Training').waitFor();
  const measured = await page.evaluate(() => {
    const panel = document.querySelector('.settings-scroll');
    return { viewport: innerHeight, outside: document.documentElement.scrollHeight, inside: panel.scrollHeight, panel: panel.clientHeight };
  });
  assert.equal(measured.outside, measured.viewport);
  assert.ok(measured.inside > measured.panel);
  const nav = page.getByRole('navigation', { name: 'Einstellungskategorien' });
  assert.equal(await nav.getByRole('button').count(), 6);
  assert.equal(await nav.getByRole('button', { name: 'Training', exact: true }).getAttribute('aria-current'), 'page');
  assert.equal(await page.getByRole('dialog', { name: 'Einstellungen' }).count(), 0);
  if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'settings-training.png'), animations:'disabled'});
  const search = page.getByRole('searchbox', { name: 'Einstellungen suchen' });
  await search.fill('zugnotation');
  await page.locator('.settings-result').filter({ hasText: 'Zugnotation' }).click();
  assert.equal(await nav.getByRole('button', { name: 'Darstellung', exact: true }).getAttribute('aria-current'), 'page');
  assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-setting]')?.dataset.setting), 'Zugnotation');
  assert.equal(await button('Salbeigrün').getAttribute('aria-pressed'), 'true');
  await button('Warmes Holz').click();
  assert.equal(await button('Warmes Holz').getAttribute('aria-pressed'), 'true');
  const tutorPanel = page.getByRole('switch', { name: 'Tutor links' });
  const analysisPanel = page.getByRole('switch', { name: 'Varianten rechts' });
  await tutorPanel.click();
  await analysisPanel.click();
  assert.equal(await page.locator('.desk').isVisible(), false);
  await tutorPanel.click();
  await analysisPanel.click();
  if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'settings-appearance.png'), animations:'disabled'});
  await page.keyboard.press('Escape');
  await heading('Italienische Partie').waitFor();
  assert.equal(await page.locator('.workbench .theme-wood').count(), 1);
  assert.match(await square('e4').getAttribute('aria-label'), /Bauer/);
  assert.equal(await draft.inputValue(), 'Noch nicht gesendete Frage');
  await draft.clear();

  await button('Bibliothek').click();
  await button('Lichess verbinden').click();
  await heading('Daten & Konten').waitFor();
  await page.getByLabel('API-Token', { exact: true }).waitFor();
  await button('Zur Bibliothek').click();
  await heading('Bibliothek').waitFor();
  await button('Trainieren').click();
});

test('Vorlagen laden die gespeicherte Eröffnung und Suchlimit-Schalter zeigen die passende Option', async () => {
  await button('Einstellungen').click();
  await button('Vorlagen').click();
  await page.getByLabel('Vorlagenname', { exact: true }).fill('Italienisch Test');
  await button('Vorlage speichern').click();
  await button('Italienisch Test laden').waitFor();
  await button('Training').click();
  await page.getByLabel('Eröffnung', { exact: true }).selectOption('sicilian');
  await button('Vorlagen').click();
  await button('Italienisch Test laden').click();
  assert.equal(await page.getByLabel('Eröffnung', { exact: true }).inputValue(), 'italian');
  await button('Stockfish').click();
  await button('Tiefe').click();
  assert.equal(await page.getByRole('slider', { name: 'Suchtiefe', exact: true }).count(), 1);
  assert.equal(await page.getByRole('slider', { name: 'Rechenzeit', exact: true }).count(), 0);
  await button('Zeit').click();
  await button('Zum Brett').click();
  await heading('Italienische Partie').waitFor();
});

test('Ohne Zustimmung bleibt der Tutor lokal und eine abgelehnte Anmeldung ist wiederholbar', async () => {
  await askTutor('Was droht in dieser Stellung?');
  await waitForText('.chat-source', 'Stockfish-Hinweis · lokal');
  assert.equal((await app.evaluate(() => globalThis.chessTutorFixture.observe())).requests, 0);
  await app.evaluate(() => globalThis.chessTutorFixture.decline());
  await button('Mit ChatGPT anmelden').click();
  await page.locator('.toast').waitFor();
  await button('Mit ChatGPT anmelden').waitFor();
  assert.equal((await app.evaluate(() => globalThis.chessTutorFixture.observe())).badStateStatus, 400);
});

test('ChatGPT-Anmeldung nutzt verschlüsselte Zugangsdaten und fordert Sol mit Medium an', async () => {
  await app.evaluate(() => globalThis.chessTutorFixture.accept());
  await button('Mit ChatGPT anmelden').click();
  await waitForText('.tutor-title p', /GPT.6.2 Sol.*Medium/);
  const credentials = await fs.readdir(path.join(profile, 'chatgpt'), { withFileTypes: true });
  const persisted = await Promise.all(credentials.filter(file => file.isFile()).map(file => fs.readFile(path.join(profile, 'chatgpt', file.name), 'utf8')));
  assert.ok(persisted.length >= 2);
  assert.ok(persisted.every(file => !/synthetic-only-(?:access|refresh)-token/.test(file)));

  await askTutor('Welche Idee hat die Stellung?');
  await waitForText('.chat-entry.assistant .bubble', 'Prüfe zuerst die Aktivität der Figuren.');
  const { lastRequest, requests } = await app.evaluate(() => globalThis.chessTutorFixture.observe());
  assert.equal(requests, 1);
  assert.equal(lastRequest.model, 'gpt-6.2-sol');
  assert.deepEqual(lastRequest.reasoning, { effort: 'medium' });
  assert.equal(lastRequest.store, false);
  assert.equal(lastRequest.stream, true);
  assert.equal(lastRequest.tools, undefined);
  const turn = JSON.parse(lastRequest.input.at(-1).content);
  assert.equal(turn.stellung.pov, 'Weiß');
  assert.ok(turn.stellung.lines[0].uci.length);
  assert.equal(turn.lernstand, undefined);
  await waitForText('.chat-source', /GPT.6.2 Sol.*medium/);
  if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'sol-tutor.png'), animations:'disabled'});
});

test('Der Tutor zeigt einen Stockfish-Hinweis während ChatGPT arbeitet und begrenzt die Antwort', async () => {
  const long = 'Prüfe zuerst die Aktivität deiner Figuren. Überlege dann, welche Drohung sich konkret aus der Stellung ergibt. Danach kannst du deine Figuren koordinieren, weitere Kandidaten vergleichen und am Brett zusätzliche Pläne durchrechnen.';
  await app.evaluate((_, text) => globalThis.chessTutorFixture.prepareLong(text), long);
  try {
    await askTutor('Worauf soll ich achten?');
    await page.getByLabel('Vorläufiger Stockfish-Hinweis', { exact: true }).waitFor();
    assert.equal(await page.getByText('ChatGPT antwortet', { exact: true }).count(), 1);
    assert.ok((await page.locator('.tutor-preview p').textContent()).split(/\s+/).length <= 28);
  } finally { await app.evaluate(() => globalThis.chessTutorFixture.release()); }
  const reply = page.locator('.chat-entry.assistant .bubble p').last();
  await page.locator('.tutor-preview').waitFor({ state: 'hidden' });
  assert.match(await reply.textContent(), /Aktivität deiner Figuren/);
  assert.ok((await reply.textContent()).split(/\s+/).length <= 28);
  assert.doesNotMatch(await reply.textContent(), /Danach kannst du/);
  assert.equal(await page.locator('.tutor-preview').count(), 0);
});

test('Zugfeedback prüft sofort, erklärt einen Mattfehler und bleibt bei Stockfish', async () => {
  const requestCount = (await app.evaluate(() => globalThis.chessTutorFixture.observe())).requests;
  await button('Bibliothek').click(); await button('PGN oder FEN').click();
  await button('FEN').click();
  await page.getByRole('textbox', { name: 'FEN' }).fill('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3');
  await button('Importieren').click();
  await square('g8').waitFor();
  await page.evaluate(() => {
    window.sawMoveFeedbackPending = false;
    const observer = new MutationObserver(() => {
      if (document.querySelector('.move-feedback[data-tone="pending"]')) {
        window.sawMoveFeedbackPending = true;
        observer.disconnect();
      }
    });
    observer.observe(document.querySelector('.side'), { subtree: true, childList: true, attributes: true });
  });
  const feedback = page.getByRole('region', { name: 'Zugfeedback' });
  await move('g8', 'f6');
  await waitForText('.move-feedback-status', 'Klarer Fehler');
  assert.equal(await page.evaluate(() => window.sawMoveFeedbackPending), true);
  assert.equal(await feedback.locator('.move-feedback-san').textContent(), 'Sf6');
  await feedback.getByText('Erlaubt Matt mit Dxf7#').waitFor();
  await feedback.getByText('Stärkere Alternative').click();
  await feedback.getByText('Sf6 Dxf7#').waitFor();
  if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'zugfeedback.png'), animations:'disabled'});

  await button('Anfang').click();
  assert.equal(await feedback.count(), 0);
  await button('Letzter Zug').click();
  await feedback.getByText('Klarer Fehler').waitFor();
  await move('h5', 'f7');
  await feedback.getByText('Guter Zug').waitFor();
  assert.equal(await feedback.locator('.move-feedback-san').textContent(), 'Dxf7#');
  assert.equal((await app.evaluate(() => globalThis.chessTutorFixture.observe())).requests, requestCount);

  await button('Einstellungen').click();
  await button('Darstellung').click();
  await page.getByRole('switch', { name: 'Varianten rechts' }).click();
  await button('Zum Brett').click();
  await page.locator('.workbench .move-feedback').getByText('Guter Zug').waitFor();
  await button('Einstellungen').click();
  await button('Darstellung').click();
  await page.getByRole('switch', { name: 'Varianten rechts' }).click();
  await button('Zum Brett').click();
  await page.locator('.mode-tabs').getByRole('button', { name: 'Eröffnung', exact: true }).click();
  assert.equal(await feedback.count(), 0);
});

test('Bei ChatGPT-Limit und im lokalen Modus bleiben Stockfish-Hinweise nutzbar', async () => {
  await app.evaluate(() => globalThis.chessTutorFixture.fail());
  await askTutor('Was ist jetzt meine Priorität?');
  await waitForText('.tutor-notice', /Nutzungslimit/);
  assert.equal((await app.evaluate(() => globalThis.chessTutorFixture.observe())).requests, 3);
  await button('Einstellungen').click();
  await button('Tutor').click();
  await button('Stockfish-Hinweise · lokal').click();
  await button('Zum Brett').click();
  await askTutor('Gib mir einen lokalen Hinweis.');
  await waitForText('.tutor-title p', /Lokale Engine-Hinweise/);
  await page.locator('.chat-entry.assistant').last().getByText('Stockfish-Hinweis · lokal').waitFor();
  assert.equal((await app.evaluate(() => globalThis.chessTutorFixture.observe())).requests, 3);
});

test('Abgeschlossene PGN-Datei und ihre Nebenvariante sind am Brett navigierbar', async () => {
  await button('Bibliothek').click(); await button('PGN oder FEN').click();
  await button('PGN').click();
  await page.getByRole('textbox', { name: 'PGN' }).fill('[Event "Test"]\n[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n\n1. e4 e5 (1... c5 2. Nf3) 2. Nf3 Nc6 1-0');
  await button('Importieren').click();
  await heading('Alice – Bob').waitFor();
  await page.locator('.branches').getByRole('button', { name: 'c5', exact: true }).click();
  assert.match(await square('c5').getAttribute('aria-label'), /Bauer/);
  assert.match(await square('e7').getAttribute('aria-label'), /Bauer/);
});

test('Eine lange Zugliste wächst mit der Partie und scrollt nur mit dem Fenster', async () => {
  const size = await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    const original = window.getSize();
    window.setSize(970, 710);
    return original;
  });
  try {
    await button('Bibliothek').click();
    await button('PGN oder FEN').click();
    await page.getByRole('textbox', { name: 'PGN' }).fill([
      '[White "Lange Partie"]', '[Black "Test"]', '[Result "1-0"]', '',
      '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6',
      '7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7',
      '12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0',
    ].join('\n'));
    await button('Importieren').click();
    await heading('Lange Partie – Test').waitFor();
    assert.equal(await page.locator('.engine-panel').getByText('lokal', { exact: true }).count(), 0);
    const list = page.locator('.moves-list');
    const rows = list.locator('.move-row');
    assert.equal(await rows.count(), 17);
    const layout = await list.evaluate(element => ({
      innerHeight: element.clientHeight,
      fullHeight: element.scrollHeight,
      overflow: getComputedStyle(element).overflowY,
    }));
    assert.equal(layout.fullHeight, layout.innerHeight);
    assert.ok(layout.innerHeight > 320);
    assert.equal(layout.overflow, 'visible');

    const lastMove = rows.last().getByRole('button', { name: 'Td8#', exact: true });
    await lastMove.click();
    assert.equal(await page.evaluate(() => document.scrollingElement.scrollTop > 0), true);
    assert.equal(await list.evaluate(element => element.scrollTop), 0);
    assert.match(await square('d8').getAttribute('aria-label'), /Turm/);
    if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'zugliste.png'), animations:'disabled'});
  } finally {
    await app.evaluate(({ BrowserWindow }, previous) => BrowserWindow.getAllWindows()[0].setSize(...previous), size);
  }
});

test('FEN und Mattbewertung funktionieren im lokalen Analysemodus', async () => {
  await button('Bibliothek').click(); await button('PGN oder FEN').click();
  await button('FEN').click();
  await page.getByRole('textbox', { name: 'FEN' }).fill('7k/5Q2/6K1/8/8/8/8/8 w - - 0 1');
  await button('Importieren').click();
  await waitForText('.pv-row strong', /M1/);
  assert.match(await square('f7').getAttribute('aria-label'), /Dame/);
});

test('Neue Partie übernimmt eigene Startstellung, Farbe und Stärke getrennt von Standardwerten', async () => {
  await button('Neue Partie').click();
  const setup = page.getByRole('dialog', { name: 'Neue Partie' });
  await setup.getByLabel('Deine Farbe').selectOption('b');
  await setup.getByLabel('Stockfish-Stärke').selectOption('1000');
  await setup.getByLabel('Zeitlimit für die Session').fill('5');
  await setup.getByLabel('Analysehilfen und Zugfeedback').uncheck();
  await setup.getByLabel('Startstellung').selectOption('custom');
  await setup.getByRole('textbox', { name: 'FEN', exact: true }).fill('invalid');
  await setup.getByRole('button', { name: 'Partie starten' }).click();
  await setup.getByRole('alert').waitFor();
  await setup.getByRole('textbox', { name: 'FEN', exact: true }).fill('8/8/4k3/8/4K3/4P3/8/8 b - - 0 1');
  if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'neue-partie.png'), animations:'disabled'});
  await setup.getByRole('button', { name: 'Partie starten' }).click();
  await heading('Gegen Stockfish').waitFor();
  await waitForText('.bench-header p', '1000 Elo · Schwarz');
  await waitForText('.engine-panel', 'Hinweise ausgeblendet');
  assert.match(await square('e6').getAttribute('aria-label'), /König/);
  assert.equal(await page.locator('.board-grid [data-square]').first().getAttribute('data-square'), 'h1');
  assert.match(await page.locator('.timer').textContent(), /^(?:5:00|4:5[0-9])$/);
  await button('Neu starten').click();
  await waitForText('.bench-header p', '1000 Elo · Schwarz');
  assert.match(await square('e6').getAttribute('aria-label'), /König/);
  await button('Session konfigurieren').click();
  assert.equal(await page.getByRole('combobox', { name: 'Spielstärke' }).inputValue(), '1400');
  assert.equal(await page.getByRole('switch', { name: 'Analysehilfen im Training' }).isChecked(), true);
  await button('Zum Brett').click();
});

test('Meisterexplorer funktioniert ohne Konto und zählt lokale Daten transparent', async () => {
  await page.locator('.mode-tabs').getByRole('button', { name: 'Analyse', exact: true }).click();
  await page.locator('.panel-tabs').getByRole('button', { name: 'Eröffnung', exact: true }).click();
  const data = page.getByLabel('Datenquelle', { exact: true });
  assert.equal(await data.inputValue(), 'masters');
  await button('Stellung im Explorer suchen').click();
  await waitForText('.explorer-results', '1.000 Partien in dieser Stellung');
  await button('Stellung im Explorer suchen').click();
  await waitForText('.explorer-results', 'Cache');
  const fixture = await app.evaluate(() => globalThis.chessTutorFixture.observe());
  assert.equal(fixture.mastersRequests, 1);
  await data.selectOption('lichess');
  assert.equal(await page.locator('.explorer-results').count(), 0);
  await button('Lichess verbinden').waitFor();
  await data.selectOption('masters');
  await page.locator('.explorer-results .pv-row').click();
  assert.match(await square('e4').getAttribute('aria-label'), /Bauer/);
  assert.equal(await page.locator('.explorer-results').count(), 0);
  await page.locator('.panel-tabs').getByRole('button', { name: 'Züge', exact: true }).click();
  await button('Bibliothek').click();
  const coverage = page.getByRole('region', { name: 'Lichess-Datenbestand' });
  await coverage.getByText('Meisterexplorer frei verfügbar').waitFor();
  assert.equal(await coverage.locator('dd').first().textContent(), '4');
  await coverage.locator('dd').last().filter({ hasText: '1' }).waitFor();
  if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'bibliothek-daten.png'), animations:'disabled'});
  await button('Trainieren').click();
});

test('Italienische CC0-Taktikaufgabe startet nach dem Einleitungszug und erfasst die Lösung', async () => {
  await button('Taktik').click();
  await page.getByLabel('Eröffnung', { exact: true }).selectOption('Italian_Game');
  await button('Aufgabe laden').click();
  await heading('Taktik').waitFor();
  assert.match(await square('d7').getAttribute('aria-label'), /König/);
  await move('a2','e6');
  await move('f7','f8');
  await waitForText('.board-footer', /gelöst/);
  await button('Fortschritt').click();
  await waitForText('.skill-row', 'Taktik');
});

test('Blindschach akzeptiert Notation, blendet Figuren aus und bietet Rekonstruktion', async () => {
  await button('Trainieren').click();
  await button('Blindschach').click();
  await page.getByText('Brett ausgeblendet', { exact: true }).waitFor();
  assert.equal(await page.locator('.workbench .board-grid img').count(), 0);
  await page.getByRole('textbox', { name: 'Zugnotation' }).fill('e4');
  await button('Spielen').click();
  await page.locator('.move-row').getByRole('button', { name: 'e4', exact: true }).waitFor();
  await button('Rekonstruieren').click();
  await page.getByRole('dialog', { name: 'Stellung rekonstruieren' }).waitFor();
  await button('Stellung prüfen').click();
  await waitForText('.modal-scroll', /Felder mit Abweichungen/);
});

test('Partie, Trainingsergebnis und Darstellung überleben den Electron-Neustart', async () => {
  await button('Schließen').click();
  await button('Einstellungen').click();
  await button('Darstellung').click();
  await button('Schieferblau').click();
  await button('Zum Brett').click();
  await app.close();
  const restarted = await launch();
  app = restarted.running; page = restarted.window;
  await heading('Blindschach').waitFor();
  assert.equal(await page.locator('.workbench .theme-blue').count(), 1);
  await button('Bibliothek').click();
  await page.getByRole('button', { name: /Alice – Bob/ }).waitFor();
  await button('Fortschritt').click();
  await waitForText('.skill-row', 'Visualisierung');
  assert.deepEqual(errors, []);
  if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'progress.png'), animations:'disabled'});
});

test('Eigene legale Züge haben sofort einen Brettimpuls, Ton und kurze Controller-Haptik', async () => {
  await button('Trainieren').click();
  await page.locator('.mode-tabs').getByRole('button', { name: 'Eröffnung', exact: true }).click();
  await page.evaluate(() => {
    const start = OscillatorNode.prototype.start;
    const feedback = window.moveFxFixture = { rumble: [], tones: 0, pulses: [] };
    OscillatorNode.prototype.start = function (...args) { feedback.tones++; return start.apply(this, args); };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [{
      vibrationActuator: { effects: ['dual-rumble'],
        playEffect(name, data) { feedback.rumble.push({ name, duration: data.duration }); return Promise.resolve('complete'); },
      },
    }] });
    new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
      if (node instanceof HTMLElement && node.matches('.move-impact')) feedback.pulses.push(node.parentElement.dataset.square);
    }))).observe(document.querySelector('.board-grid'), { childList: true, subtree: true });
  });
  const state = () => page.evaluate(() => window.moveFxFixture);
  await move('e2', 'e5');
  assert.deepEqual(await state(), { rumble: [], tones: 0, pulses: [] });
  await move('e2', 'e4');
  await page.locator('.move-row').getByRole('button', { name: 'e5', exact: true }).waitFor();
  assert.deepEqual(await state(), { rumble: [{ name: 'dual-rumble', duration: 44 }], tones: 2, pulses: ['e4'] });
  await button('Anfang').click();
  await button('Letzter Zug').click();
  assert.equal((await state()).rumble.length, 1);
});

test('Voice-Tutor hört eine deutsche Frage, spricht eine kurze lokale Antwort und stoppt beim Ansichtwechsel', async () => {
  await installVoiceFixture(app);
  const initial = await app.evaluate(() => globalThis.chessTutorFixture.observe().requests);
  await button('Voice-Tutor starten').click();
  await waitForText('.chat-entry.user .bubble', 'Wie war mein letzter Zug?');
  await page.waitForFunction(() => document.querySelectorAll('.chat-entry.assistant .bubble p').length > 0);
  await waitForText('.voice-status', 'Hört zu');
  await page.waitForFunction(() => document.querySelector('.chat-entry.assistant:last-child .chat-source')?.textContent === 'Stockfish-Hinweis · lokal');
  const observed = () => app.evaluate(() => globalThis.voiceFixture.calls());
  let calls = await observed();
  assert.deepEqual(calls.map(call => call.op), ['listen', 'speak', 'listen']);
  assert.ok(calls[1].text.length > 10 && calls[1].text.length <= 270);
  assert.doesNotMatch(calls[1].text, /Rechne mit/);
  assert.match(calls[1].text, /Prüfe jetzt/);
  if (screenshotDir) await page.screenshot({path: path.join(screenshotDir,'voice-tutor.png'), animations:'disabled'});
  await button('Einstellungen').click();
  await heading('Training').waitFor();
  calls = await observed();
  assert.equal(calls.at(-1).op, 'stop');
  await button('Zum Brett').click();
  await button('Voice-Tutor starten').waitFor();
  assert.equal((await app.evaluate(() => globalThis.chessTutorFixture.observe())).requests, initial);
});

const modeButton = name => page.locator('.mode-tabs').getByRole('button',{name,exact:true});
const tabButton = name => page.locator('.panel-tabs').getByRole('button',{name,exact:true});
const readyToPlay = () => page.waitForFunction(() => document.querySelector('.board-footer')?.innerText.includes('Spiele') && !document.querySelector('.player .turn')?.innerText.includes('denkt'),null,{timeout:8000});
const saveView = async name => screenshotDir && page.screenshot({path:path.join(screenshotDir,name + '.png'),animations:'disabled'});

test('Variantenabruf ohne Lösung, Fehlversuch, gezielter Hinweis und komplette italienische Runde', async () => {
  await modeButton('Eröffnung').click();
  await page.getByLabel('Variante direkt üben').selectOption({value:'Giuoco Piano'});
  await waitForText('.engine-panel','Hinweise ausgeblendet');
  assert.equal(await page.locator('.pv-row,.eval-bar,.arrow-layer').count(),0);
  await move('d2','d4');
  await waitForText('.toast','Legal');
  assert.match(await square('d2').getAttribute('aria-label'),/Bauer/);
  assert.equal(await page.locator('.move-row').count(),0);
  await button('Hinweis anzeigen').click();
  await page.locator('[data-vector="e2e4"]').waitFor({timeout:3000});
  for (const [from,to,reply] of [['e2','e4','e5'],['g1','f3','Sc6'],['f1','c4','Lc5'],['c2','c3','Sf6'],['d2','d4','exd4']]) {
    await move(from,to);
    await page.locator('.move-row').getByRole('button',{name:reply,exact:true}).waitFor({timeout:8000});
    assert.equal(await page.locator('[data-vector="e2e4"]').count(),0);
  }
  await waitForText('.board-footer','Eröffnung abgeschlossen');
  await waitForText('.recall-summary','4 ohne Hilfe');
  assert.equal(await page.locator('.move-row').count(),5);
  await saveView('abruf');
  await button('Wiederholen').click();
  assert.equal(await page.locator('.move-row').count(),0);
  assert.equal(await page.getByLabel('Variante direkt üben').inputValue(),'Giuoco Piano');
});

test('Enginevorschau und Navigation bewahren Live-Stellung, Blickrichtung und Zugrecht', async () => {
  await modeButton('Eröffnung').click();
  await move('e2','e4'); await readyToPlay();
  await button('Brett drehen').click();
  await page.locator('.live-chart svg').waitFor({timeout:8000});
  await waitForText('.engine-panel .panel-title p',/Tiefe/);
  await page.locator('.engine-lines .pv-row').first().click();
  await button('Zurück zur Partie').waitFor({timeout:5000});
  await button('Ausgangsstellung').click();
  assert.match(await square('e5').getAttribute('aria-label'), /Bauer/);
  await page.keyboard.press('Escape');
  await heading('Italienische Partie').waitFor({timeout:5000});
  assert.equal(await page.locator('.board-grid [data-square]').first().getAttribute('data-square'),'h1');
  await button('Ein Zug zurück').click();
  await move('c7','c5');
  assert.match(await square('c7').getAttribute('aria-label'), /Bauer/);
  await button('Zur Live-Stellung').click();
  assert.match(await square('e5').getAttribute('aria-label'), /Bauer/);
  await button('Brett drehen').click();
  await saveView('rueckkehr');
  await button('Anfang').click();
  await button('Ab hier spielen').click();
  await move('d2','d4');
  await button('Zurück zur Partie').click();
  assert.match(await square('d2').getAttribute('aria-label'), /Bauer/);
  assert.match(await square('e5').getAttribute('aria-label'), /Bauer/);
});

test('Mattfehler lässt sich sofort vom Ausgangsfeld selbst lösen und zur Originalstellung zurücknehmen', async () => {
  await button('Bibliothek').click(); await button('PGN oder FEN').click();
  await button('FEN').click();
  await page.getByRole('textbox',{name:'FEN'}).fill('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3');
  await button('Importieren').click();
  await move('g8','f6');
  await waitForText('.move-feedback','Erlaubt Matt mit Dxf7#');
  await button('Stellung selbst lösen').click();
  await heading('Wiederholung').waitFor({timeout:4000});
  assert.match(await square('g8').getAttribute('aria-label'), /Springer/);
  assert.equal(await page.locator('.pv-row,.eval-bar,.arrow-layer').count(),0);
  await move('g8','f6');
  await waitForText('.toast','anderen Plan');
  await button('Hinweis anzeigen').click();
  const best = await page.locator('[data-vector]').getAttribute('data-vector',{timeout:4000});
  assert.notEqual(best,'g8f6');
  await move(best.slice(0,2),best.slice(2,4));
  await waitForText('.board-footer','Wiederholung gelöst');
  await button('Zurück zur Partie').click();
  await heading('Analyse').waitFor({timeout:5000});
  assert.match(await square('f6').getAttribute('aria-label'),/Springer/);
});

test('Partieanalyse zeigt Fehler je Farbe und erzeugt eine Aufgabe vor dem Fehler', async () => {
  await button('Bibliothek').click(); await button('PGN oder FEN').click();
  await button('PGN').click();
  await page.getByRole('textbox',{name:'PGN'}).fill('[White "Testspieler"]\n[Black "Gegenprobe"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1');
  await button('Importieren').click();
  await heading('Testspieler – Gegenprobe').waitFor();
  await tabButton('Auswertung').click();
  const side = page.getByLabel('Züge auswerten für');
  await side.selectOption('w');
  await button('Ganze Partie').click();
  await waitForText('.eval-chart','2 Züge');
  const error = page.locator('.mistake-list > div').filter({hasText:'g4'});
  await error.filter({hasText:'Mattfehler'}).waitFor({timeout:5000});
  await error.waitFor({timeout:5000});
  await side.selectOption('b');
  assert.equal(await error.count(),0);
  await side.selectOption('w');
  await saveView('partieanalyse');
  await error.getByRole('button',{name:'Selbst lösen'}).click();
  await heading('Wiederholung').waitFor({timeout:4000});
  assert.match(await square('g2').getAttribute('aria-label'),/Bauer/);
  assert.match(await square('f3').getAttribute('aria-label'),/Bauer/);
  await button('Zurück zur Partie').click();
  await heading('Testspieler – Gegenprobe').waitFor();
});

test('Bibliothek durchsucht Partien und startet eine einzelne Variante ohne Überschreiben des Standards', async () => {
  await button('Bibliothek').click();
  const filter = page.getByRole('searchbox',{name:'Partien durchsuchen'});
  await filter.fill('gegenprobe');
  assert.equal(await page.locator('.library-panel').first().locator('.game-row').count(),1);
  await filter.fill('nichtvorhanden');
  await waitForText('.blank','Keine Partie');
  await filter.clear();
  await saveView('suche');
  await page.getByLabel('Eröffnung gezielt üben').selectOption('spanish');
  await button('Berliner Verteidigung',false).click();
  await heading('Spanische Partie').waitFor({timeout:4000});
  assert.equal(await page.getByLabel('Variante direkt üben').inputValue(),'Berliner Verteidigung');
  await modeButton('Eröffnung').click();
  await heading('Italienische Partie').waitFor({timeout:4000});
});

test('Eine Blindschach-Wiederholung zeigt die Stellung zum Einprägen und verdeckt sie zur Abfrage', async () => {
  await button('Fortschritt').click();
  await page.locator('.game-row').filter({hasText:'Komplette Stellung'}).first().click();
  await heading('Wiederholung').waitFor({timeout:4000});
  assert.ok(await page.locator('.workbench .board-grid img').count() > 0);
  await button('Abfrage starten').click();
  assert.equal(await page.locator('.workbench .board-grid img').count(),0);
  await button('Stellung prüfen').click();
  await waitForText('.modal-scroll','Abweichungen');
  await button('Zum Brett').click();
  await button('Abfrage starten').waitFor({timeout:4000});
});

test('Eine frei gespielte Mattpartie bleibt analysierbar in der Bibliothek', async () => {
  await button('Neue Partie').click();
  const setup = page.getByRole('dialog',{name:'Neue Partie'});
  await setup.getByLabel('Deine Farbe').selectOption('w');
  await setup.getByLabel('Startstellung').selectOption('custom');
  await setup.getByRole('textbox',{name:'FEN'}).fill('7k/5Q2/6K1/8/8/8/8/8 w - - 0 1');
  await button('Partie starten').click();
  await move('f7','g7');
  await waitForText('.board-footer','Schachmatt');
  await button('Partie analysieren').click();
  await heading('Du – Stockfish').waitFor({timeout:5000});
  await button('Letzter Zug').click();
  assert.match(await square('g7').getAttribute('aria-label'),/Dame/);
  await button('Bibliothek').click();
  await page.locator('.game-row').filter({hasText:'Du – Stockfish'}).filter({hasText:'1-0'}).waitFor({timeout:4000});
  await button('Trainieren').click();
});

test('Eigene Pfeile und Feldmarkierungen lassen sich setzen und löschen, kompakte Modusnamen bleiben getrennt', async () => {
  await modeButton('Eröffnung').click();
  const point = async field => {
    const box = await square(field).boundingBox();
    return [box.x+box.width/2,box.y+box.height/2];
  };
  await page.mouse.move(...await point('g1')); await page.mouse.down({button:'right'});
  await page.mouse.move(...await point('f3'),{steps:5}); await page.mouse.up({button:'right'});
  await page.locator('[data-vector="g1f3"]').waitFor({timeout:3000});
  await square('e5').click({button:'right'});
  assert.equal(await page.locator('.marked-square').count(),1);
  await saveView('markierungen');
  await square('a4').click();
  assert.equal(await page.locator('.marked-square,[data-vector]').count(),0);
  const old = await app.evaluate(({BrowserWindow}) => {const w=BrowserWindow.getAllWindows()[0]; const s=w.getSize(); w.setSize(970,710); return s;});
  try {
    await page.waitForFunction(() => innerWidth<1000);
    for(const label of ['Tutor vergrößern','Zugliste vergrößern','Zugliste verkleinern']) {
      await button(label).click();
      assert.equal(await page.evaluate(() => {
        const tabs = [...document.querySelectorAll('.mode-tabs button span')].map(e => e.getBoundingClientRect());
        const nav = document.querySelector('.mode-tabs');
        return nav.scrollWidth <= nav.clientWidth && tabs.every((r,i) => !i || tabs[i-1].right < r.left)
          && document.documentElement.scrollWidth === document.documentElement.clientWidth;
      }),true);
    }
    await saveView('kompakt-final');
  } finally { await app.evaluate(({BrowserWindow},s)=>BrowserWindow.getAllWindows()[0].setSize(...s),old); }
  assert.deepEqual(errors,[]);
});

import { buildLine } from '../src/training/library.mjs';
async function restoreStudio(patch) {
  await page.evaluate(async data=>{
    const api=window.atelier;
    if(data.settings) await api.settings({...((await api.bootstrap()).settings), ...data.settings});
    if(data.chat) await api.chat(data.chat);
    if(data.draft) await api.draft(data.draft);
  },patch);
  await page.reload();
  await page.locator('.board-grid').first().waitFor();
}

test('Studio · alte Sitzung zeigt Ponziani und gibt Zugriff auf Gespräch und deaktivierten Tutor',async()=>{
  const {tree,cursor}=buildLine('e4 e5 Nf3 Nc6 c3 Nge7 d4 Ng6 dxe5 Be7');
  const draft={tree,cursor,tip:cursor,mode:'train',side:'w',started:Date.now(),annotations:[],mistakes:0};
  await restoreStudio({draft,settings:{opening:'italian',tutor:false,help:true,showTutor:true,showMoves:true,blind:false,plies:10,minutes:0,voiceProvider:'stockfish',tutorProvider:'stockfish'},
    chat:[{role:'user',text:'Wie komme ich in diese Eröffnung?'}]});
  await heading('Ponziani-Eröffnung').waitFor();
  await button('Chat fortsetzen').click();
  await button('Frühere Nachrichten').click();
  await waitForText('.chat-entry.user','Wie komme ich in diese Eröffnung?');
  await button('Zurück zum Chat').click();
  await askTutor('Welche Eröffnung ist das?');
  await waitForText('.chat-entry.assistant .bubble','Mit c3 bereitest du d4 vor');
  await button('Wiederholen').click();
  await heading('Ponziani-Eröffnung').waitFor();
  assert.equal(await page.getByLabel('Variante direkt üben').locator('option[value^="Ponziani"]').count(),3);
  assert.equal(await page.locator('.move-row').count(),0);
});

test('Studio · Variantenpfeil ist reversibel und Vertiefung erhält die sichtbare Analyse',async()=>{
  await waitForText('.engine-panel .panel-title p',/Tiefe/);
  const option=page.locator('.engine-lines .pv-row').first();
  await option.hover();
  await page.locator('[data-vector]').first().waitFor();
  await page.locator('.brand').hover();
  await page.locator('[data-vector]').waitFor({state:'detached'});
  const before=await page.locator('.move-row').count();
  await button('Tiefer prüfen').click();
  await waitForText('.engine-panel .panel-title p',/rechnet/);
  assert.ok(await page.locator('.pv-row').count()>0);
  await waitForText('.engine-panel .panel-title p',/Tiefe/);
  assert.equal(await page.locator('.move-row').count(),before);
  await waitForText('.position-glance','Weiß am Zug');
  await saveView('analyse-neu');
});

test('Studio · Gesprächswechsel und Abbruch verhindern verspätete Antworten',async()=>{
  await restoreStudio({settings:{tutor:true,tutorProvider:'chatgpt'}});
  await app.evaluate(()=>globalThis.chessTutorFixture.accept());
  if(await button('Mit ChatGPT anmelden').count())await button('Mit ChatGPT anmelden').click();
  await waitForText('.tutor-title p',/GPT.6.2 Sol/);
  await app.evaluate(()=>globalThis.chessTutorFixture.prepareLong('Veraltete Antwort aus dem Test.'));
  try{
    await askTutor('Warum c3?');
    await page.locator('.tutor-preview').waitFor();
    await button('Antwort stoppen').click();
    await button('Nachricht senden').waitFor();
  }finally{await app.evaluate(()=>globalThis.chessTutorFixture.release())}
  await button('Neues Gespräch').click();
  await askTutor('Welche Figur zuerst?');
  await page.locator('.chat-entry.assistant .chat-source').waitFor();
  const request = await app.evaluate(()=>globalThis.chessTutorFixture.observe().lastRequest);
  assert.equal(request.input.length,1);
  assert.equal(await page.getByText('Veraltete Antwort aus dem Test.').count(),0);
  await saveView('chat-neu');
});

test('Studio · offenes Voice-Gespräch zeigt Live-Text, hört beim Sprechen weiter und lässt sich unterbrechen',async()=>{
  await app.evaluate(()=>{
    const cp=process.getBuiltinModule('node:child_process'),spawn=cp.spawn;
    const {EventEmitter}=process.getBuiltinModule('node:events');
    const {Writable,PassThrough}=process.getBuiltinModule('node:stream');
    const calls=[];
    cp.spawn=function(file,args,opts){
      if(!file.toLowerCase().endsWith('powershell.exe'))return spawn(file,args,opts);
      const child=new EventEmitter();
      child.stdout=new PassThrough();
      const push=p=>child.stdout.write(JSON.stringify(p)+'\n');
      child.stdin=new Writable({write(raw,enc,done){
        const m=JSON.parse(String(raw));calls.push(m.op);done();
        if(m.op==='listen')push({streaming:true,id:m.id});
      }});
      child.kill=()=>{calls.push('stop');child.stdout.destroy();child.emit('exit',0);return true};
      globalThis.liveSpeech={push,calls};
      return child;
    };
    process.getBuiltinModule('node:module').syncBuiltinESMExports();
  });
  const inject=(kind,text)=>app.evaluate((_,p)=>globalThis.liveSpeech.push(p),{kind,text});
  await button('Tutor pausieren').click();
  await button('Voice-Tutor starten').click();
  await waitForText('.voice-status','Hört zu');
  await inject('partial','Was ist der');
  await waitForText('.live-transcript','Was ist der');
  await inject('final','Was ist der beste zog?');
  await waitForText('.chat-entry.user','Was ist der beste Zug?');
  await waitForText('.voice-status','Spricht');
  await inject('partial','Welche Eröffnung');
  await waitForText('.live-transcript','Welche Eröffnung');
  await inject('final','Welche Eröffnung ist das?');
  await waitForText('.chat-entry.user','Welche Eröffnung ist das?');
  await waitForText('.voice-status','Spricht');
  await saveView('voice-live');
  await button('Unterbrechen').click();
  await waitForText('.voice-status','Hört zu');
  await button('Voice-Tutor stoppen').click();
  await button('Voice-Tutor starten').waitFor();
  const calls=await app.evaluate(()=>globalThis.liveSpeech.calls);
  assert.deepEqual(calls,['listen','speak','cut','speak','cut','stop']);
});

test('Studio · Tagesverlauf wechselt zwischen sieben und dreißig Tagen mit echten Versuchen',async()=>{
  await page.evaluate(()=>window.atelier.attempt({id:'studio-sample',kind:'abruf',topic:'Ponziani',payload:{},outcome:'independent',frequency:'normal'}));
  await button('Fortschritt').click();
  await waitForText('.skill-row','Ponziani');
  assert.equal(await page.locator('.chart-day').count(),7);
  await button('30 Tage').click();
  assert.equal(await page.locator('.chart-day').count(),30);
  assert.match(await page.locator('.chart-values').textContent(),/[1-9]\d* ohne Hilfe/);
  await page.locator('.chart-day').first().click();
  assert.equal(await page.locator('.chart-day').first().getAttribute('aria-pressed'),'true');
  await button('7 Tage').click();
  await saveView('verlauf');
  await button('Trainieren').click();
});

test('Studio · unvollständiger Entwurf startet mit Rückfallbrett ohne die alte Stellung zu überschreiben',async()=>{
  const invalid={mode:'review',tree:buildLine('e4').tree,cursor:1,tip:1,started:123};
  await restoreStudio({draft:invalid});
  await waitForText('.safe-mode','bleibt erhalten');
  assert.equal(await page.locator('.board-grid [data-square]').count(),64);
  assert.equal(await page.evaluate(async()=>(await window.atelier.bootstrap()).draft.started),123);
  await button('Aktuelle Runde stattdessen speichern').click();
  await page.waitForFunction(async()=>(await window.atelier.bootstrap()).draft.started!==123);
  assert.deepEqual(errors,[]);
});

test('Studio · große Schachbibliothek lädt separat, wichtige Brettaktionen bleiben im sichtbaren Fenster',async()=>{
  await app.close();
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(path.join(profile,'schachatelier.sqlite'));
  const initial=db.prepare('SELECT COUNT(*) AS n FROM puzzles').get().n;
  try {
    db.exec("WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<60000) INSERT INTO puzzles SELECT 'sample-'||i,1500,' ',' ','{}' FROM n");
  } finally {db.close()}
  const restarted=await launch(); app=restarted.running; page=restarted.window;
  await square('e2').waitFor();
  assert.equal(await page.evaluate(async()=>(await window.atelier.bootstrap()).stats.puzzleCount),null);
  for(const [width,height] of [[1920,1119],[2560,1431],[1512,980]]) {
    await app.evaluate(({BrowserWindow},s)=>BrowserWindow.getAllWindows()[0].setSize(...s), [width,height]);
    await page.waitForFunction(w=>Math.abs(innerWidth-w)<50,width);
    const layout=await page.evaluate(()=>{
      const rect=sel=>document.querySelector(sel).getBoundingClientRect();
      return {bottom:rect('.board-footer').bottom, height:innerHeight,
        width:rect('.board-grid').width, overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
    });
    assert.ok(layout.bottom<=layout.height+1,JSON.stringify(layout));
    assert.equal(layout.overflow,0);
    if(width===2560)assert.ok(layout.width>900);
  }
  await button('Bibliothek').click();
  const count=initial+60000;
  await page.getByRole('region',{name:'Lichess-Datenbestand'}).locator('dd').first().filter({hasText:count.toLocaleString('de-DE')}).waitFor();
  assert.equal(await page.evaluate(async()=>(await window.atelier.bootstrap()).stats.puzzleCount),count);
  assert.deepEqual(errors,[]);
});
