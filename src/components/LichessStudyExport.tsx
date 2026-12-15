// Eröffnungskurs oder eigenes Repertoire als private Lichess-Studie anlegen (jede Linie = ein Kapitel).
import { useId, useState } from 'react';
import { Button, Dialog, Spinner, Switch, toast } from '../design/react/index.ts';
import { parseCoursePgn } from '../lib/coursePgn';
import { lichessApi, useLichessReady } from '../lib/lichess';
import { lineKey, useStore } from '../lib/store';
import type { Course } from '../lib/types';

/** Kurslinien als PGN-Kapitel mit Kommentaren */
export function courseChapters(course: Course, onlyLearned: boolean, learned: (lineId: string) => boolean) {
  return course.lines
    .filter((l) => !onlyLearned || course.custom || learned(l.id))
    .map((l) => {
      const parsed = parseCoursePgn(l.pgn);
      let text = '';
      parsed.moves.forEach((m, i) => {
        if (i % 2 === 0) text += `${i / 2 + 1}. `;
        text += m.san + ' ';
        if (m.comment) text += `{ ${m.comment.replace(/[{}]/g, '')} } ${i % 2 === 0 ? `${Math.floor(i / 2) + 1}... ` : ''}`;
      });
      const intro = parsed.intro ? `{ ${parsed.intro.replace(/[{}]/g, '')} } ` : '';
      const pgn = `[Event "${course.name} – ${l.name}"]\n[Site "Schachatelier"]\n[Result "*"]\n\n${intro}${text.trim()} *`;
      return { name: l.name.slice(0, 100), pgn, orientation: course.side };
    });
}

/** Knopf + Dialog; erscheint nur, wenn Lichess verbunden ist */
export default function LichessStudyExport({ course }: { course: Course }) {
  const ready = useLichessReady();
  const lines = useStore((s) => s.lines);
  const [open, setOpen] = useState(false);
  const [onlyLearned, setOnlyLearned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; imported: number; failed: number } | null>(null);
  const learnedId = useId();
  if (!ready) return null;

  const exportNow = async () => {
    const chapters = courseChapters(course, onlyLearned, (id) => !!lines[lineKey(course.id, id)]?.learned);
    if (!chapters.length) {
      toast({ icon: 'alert', tone: 'danger', title: 'Keine Linien', text: 'In diesem Kurs ist noch keine Linie gelernt.' });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const r = await lichessApi.study({ name: `${course.name} (Schachatelier)`.slice(0, 100), chapters, visibility: 'private' });
      setResult({ url: r.url, imported: r.imported, failed: r.failed.length });
      toast({ icon: 'checkCircle', title: 'Studie angelegt', text: `${r.imported} Kapitel exportiert` });
    } catch (e) {
      toast({ icon: 'alert', tone: 'danger', title: 'Export fehlgeschlagen', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="lg" icon="upload" onClick={() => setOpen(true)}>
        Als Lichess-Studie
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Als Lichess-Studie exportieren"
        actions={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Schließen
            </Button>
            <Button variant="primary" icon={busy ? undefined : 'upload'} onClick={() => void exportNow()} disabled={busy}>
              {busy ? <Spinner /> : null}
              Exportieren
            </Button>
          </>
        }
      >
        <div className="stack">
          <p className="text-sm muted">
            Legt auf Lichess eine private Studie „{course.name}“ an – jede Linie wird ein Kapitel, Kommentare bleiben erhalten.
          </p>
          {!course.custom ? (
            <div className="spread">
              <label htmlFor={learnedId} className="text-label">
                Nur gelernte Linien
              </label>
              <Switch id={learnedId} checked={onlyLearned} onChange={setOnlyLearned} />
            </div>
          ) : null}
          {result ? (
            <div className="notice is-success">
              <div className="notice-body">
                {result.imported} Kapitel exportiert{result.failed ? `, ${result.failed} fehlgeschlagen` : ''} ·{' '}
                <a className="text-link" href={result.url} target="_blank" rel="noreferrer">
                  Studie öffnen
                </a>
              </div>
            </div>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
