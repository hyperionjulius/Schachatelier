import Icon from './Icon';
import type { MoveFeedbackData, MoveQuality } from '../lib/moveFeedback';

export interface MoveFeedbackCardProps {
  feedback: MoveFeedbackData | null;
  loading?: boolean;
  deeperLoading?: boolean;
  onRetryPosition?: () => void;
  onAskWhy?: (fb: MoveFeedbackData) => void;
  onDeeper?: () => void;
  onPreviewLine?: (uciMoves: string[], label: string, startFen: string) => void;
}

const QUALITY_BADGE: Record<MoveQuality, string> = {
  good: 'green',
  inaccuracy: 'gold',
  mistake: 'gold',
  blunder: 'red',
};

function fmtDePawns(cp: number): string {
  return (Math.abs(cp) / 100).toFixed(2).replace('.', ',');
}

export default function MoveFeedbackCard({
  feedback,
  loading,
  deeperLoading,
  onRetryPosition,
  onAskWhy,
  onDeeper,
  onPreviewLine,
}: MoveFeedbackCardProps) {
  if (loading && !feedback) {
    return (
      <div className="move-feedback">
        <div className="spread" style={{ gap: 8 }}>
          <span className="small muted" style={{ fontWeight: 650 }}>
            Dein letzter Zug
          </span>
          <span className="badge gray">Prüfe…</span>
        </div>
        <p className="small dim" style={{ margin: '6px 0 0' }}>
          Stockfish bewertet deinen Zug…
        </p>
      </div>
    );
  }

  if (!feedback) return null;

  const isError = feedback.quality !== 'good';
  const playedUcis = feedback.playedLineUci?.length ? feedback.playedLineUci : [feedback.playedUci];
  const bestUcis = feedback.bestLineUci?.length ? feedback.bestLineUci : [feedback.bestUci];
  const hasDiff = feedback.lossCp >= 35 && feedback.bestSan && feedback.bestUci !== feedback.playedUci;
  const deltaSummary = hasDiff
    ? `${feedback.bestSan} liegt um ${fmtDePawns(feedback.lossCp)} vorn`
    : 'Genau gespielt';

  return (
    <div className="move-feedback" data-tone={feedback.quality}>
      <div className="spread" style={{ gap: 8, alignItems: 'center' }}>
        <div className="row" style={{ gap: 8, minWidth: 0 }}>
          <span className="small muted" style={{ fontWeight: 650 }}>
            Dein letzter Zug
          </span>
          <strong style={{ fontSize: 15, fontVariantNumeric: 'tabular-nums' }}>{feedback.playedSan}</strong>
        </div>
        <span className={`badge ${QUALITY_BADGE[feedback.quality]}`}>
          {loading ? 'Aktualisiere…' : feedback.label}
        </span>
      </div>

      <div className="tiny muted" style={{ fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
        {deltaSummary}
      </div>

      <div className="col" style={{ gap: 4, marginTop: 8 }}>
        <p className="small" style={{ margin: 0, lineHeight: 1.45 }}>
          {feedback.consequence}
        </p>
        {isError && (
          <p className="small muted" style={{ margin: 0, lineHeight: 1.45 }}>
            <strong style={{ color: 'var(--text)' }}>Besser ({feedback.bestSan}):</strong> {feedback.betterIdea}
          </p>
        )}
      </div>

      {/* Expandable comparison */}
      {(feedback.playedLineSan.length > 0 || feedback.bestLineSan.length > 0) && (
        <details style={{ marginTop: 8 }}>
          <summary
            className="tiny muted"
            style={{
              cursor: 'pointer',
              userSelect: 'none',
              fontWeight: 600,
              padding: '4px 0',
            }}
          >
            Varianten vergleichen
          </summary>

          <div
            className="col"
            style={{
              marginTop: 6,
              gap: 8,
              padding: '8px 10px',
              borderRadius: 6,
              background: 'var(--bg-2)',
              border: '1px solid var(--line)',
            }}
          >
            <div className="spread" style={{ gap: 8, alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}>
                  <span className="tiny dim" style={{ fontWeight: 650 }}>
                    Dein Zug
                  </span>
                  <span className="tiny muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {feedback.lossCp >= 35 ? `−${fmtDePawns(feedback.lossCp)}` : '0,00'}
                  </span>
                </div>
                <div
                  className="small"
                  style={{ fontFamily: 'ui-monospace, Consolas, monospace', marginTop: 2 }}
                >
                  {feedback.playedLineSan.join(' · ')}
                </div>
              </div>
              {onPreviewLine && playedUcis.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    onPreviewLine(playedUcis, `Deine Folge: ${feedback.playedSan}`, feedback.beforeFen)
                  }
                  title="Deine Folge auf dem Brett ansehen"
                >
                  <Icon name="play" size={11} />
                  Deine Folge
                </button>
              )}
            </div>

            {feedback.bestLineSan.length > 0 && (
              <>
                <div className="divider" style={{ margin: '2px 0' }} />
                <div className="spread" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span className="tiny" style={{ color: 'var(--accent)', fontWeight: 650 }}>
                        Alternative
                      </span>
                      <span className="tiny muted" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {hasDiff ? `+${fmtDePawns(feedback.lossCp)}` : 'Referenz'}
                      </span>
                    </div>
                    <div
                      className="small"
                      style={{ fontFamily: 'ui-monospace, Consolas, monospace', marginTop: 2 }}
                    >
                      {feedback.bestLineSan.join(' · ')}
                    </div>
                  </div>
                  {onPreviewLine && bestUcis.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        onPreviewLine(bestUcis, `Bessere Folge: ${feedback.bestSan}`, feedback.beforeFen)
                      }
                      title="Bessere Folge auf dem Brett ansehen"
                    >
                      <Icon name="play" size={11} />
                      Bessere Folge
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </details>
      )}

      {/* Action buttons */}
      <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
        {isError && onRetryPosition && (
          <button type="button" className="btn btn-primary btn-sm" onClick={onRetryPosition}>
            <Icon name="target" size={13} />
            Stellung selbst lösen
          </button>
        )}

        {onAskWhy && (
          <button type="button" className="btn btn-sm" onClick={() => onAskWhy(feedback)}>
            <Icon name="sparkle" size={13} />
            Warum?
          </button>
        )}

        {onDeeper && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={deeperLoading}
            onClick={onDeeper}
          >
            <Icon name="search" size={13} />
            {deeperLoading ? 'Rechnet tiefer…' : 'Tiefer prüfen'}
          </button>
        )}
      </div>
    </div>
  );
}
