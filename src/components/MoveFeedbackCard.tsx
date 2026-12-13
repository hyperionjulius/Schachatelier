import { useState } from 'react';
import Icon from './Icon';
import type { MoveFeedbackData, MoveQuality } from '../lib/moveFeedback';

export interface MoveFeedbackCardProps {
  feedback: MoveFeedbackData | null;
  loading?: boolean;
  deeperLoading?: boolean;
  onRetryPosition?: () => void;
  onAskWhy?: (fb: MoveFeedbackData) => void;
  onDeeper?: () => void;
  onPreviewLine?: (uciMoves: string[], label: string) => void;
}

const QUALITY_BADGE: Record<MoveQuality, string> = {
  good: 'green',
  inaccuracy: 'gold',
  mistake: 'gold',
  blunder: 'red',
};

const QUALITY_BORDER: Record<MoveQuality, string> = {
  good: 'rgba(129, 195, 90, 0.45)',
  inaccuracy: 'rgba(247, 198, 49, 0.45)',
  mistake: 'rgba(255, 164, 89, 0.5)',
  blunder: 'rgba(250, 65, 45, 0.55)',
};

export default function MoveFeedbackCard({
  feedback,
  loading,
  deeperLoading,
  onRetryPosition,
  onAskWhy,
  onDeeper,
  onPreviewLine,
}: MoveFeedbackCardProps) {
  const [expanded, setExpanded] = useState(false);

  if (loading && !feedback) {
    return (
      <div className="card" style={{ padding: 14 }}>
        <div className="spread">
          <span className="small muted" style={{ fontWeight: 650 }}>
            Dein letzter Zug
          </span>
          <span className="badge gray">Prüfe…</span>
        </div>
        <p className="small dim" style={{ marginTop: 6 }}>
          Stockfish bewertet deinen Zug…
        </p>
      </div>
    );
  }

  if (!feedback) return null;

  const isError = feedback.quality !== 'good';
  const playedUcis = feedback.playedLineUci?.length ? feedback.playedLineUci : [feedback.playedUci];
  const bestUcis = feedback.bestLineUci?.length ? feedback.bestLineUci : [feedback.bestUci];

  return (
    <div
      className="card"
      style={{
        padding: 14,
        borderColor: QUALITY_BORDER[feedback.quality],
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div className="spread" style={{ gap: 8 }}>
        <div className="row" style={{ gap: 8, minWidth: 0 }}>
          <span className="small muted" style={{ fontWeight: 650 }}>
            Dein letzter Zug
          </span>
          <strong style={{ fontSize: 15 }}>{feedback.playedSan}</strong>
          {feedback.lossCp >= 35 && (
            <span className="tiny dim">−{(feedback.lossCp / 100).toFixed(1)}</span>
          )}
        </div>
        <span className={`badge ${QUALITY_BADGE[feedback.quality]}`}>
          {loading ? 'Aktualisiere…' : feedback.label}
        </span>
      </div>

      <div className="col" style={{ gap: 4 }}>
        <p className="small" style={{ lineHeight: 1.45 }}>
          {feedback.consequence}
        </p>
        {isError && (
          <p className="small muted" style={{ lineHeight: 1.45 }}>
            <strong style={{ color: 'var(--text)' }}>Besser ({feedback.bestSan}):</strong> {feedback.betterIdea}
          </p>
        )}
      </div>

      {/* Expandable comparison */}
      {(feedback.playedLineSan.length > 0 || feedback.bestLineSan.length > 0) && (
        <div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ padding: '4px 6px', marginLeft: -6 }}
            onClick={() => setExpanded((v) => !v)}
          >
            <Icon name={expanded ? 'left' : 'right'} size={14} />
            {expanded ? 'Varianten ausblenden' : 'Varianten vergleichen'}
          </button>

          {expanded && (
            <div
              className="col"
              style={{
                marginTop: 8,
                gap: 8,
                padding: 10,
                borderRadius: 8,
                background: 'var(--bg-2)',
                border: '1px solid var(--line)',
              }}
            >
              <div className="spread" style={{ gap: 8, alignItems: 'flex-start' }}>
                <div style={{ minWidth: 0 }}>
                  <div className="tiny dim" style={{ fontWeight: 650 }}>
                    Deine Folge
                  </div>
                  <div className="small" style={{ fontFamily: 'ui-monospace, Consolas, monospace', marginTop: 2 }}>
                    {feedback.playedLineSan.join(' ')}
                  </div>
                </div>
                {onPreviewLine && playedUcis.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onPreviewLine(playedUcis, `Deine Folge: ${feedback.playedSan}`)}
                    title="Deine Folge auf dem Brett ansehen"
                  >
                    <Icon name="play" size={12} />
                  </button>
                )}
              </div>

              {isError && feedback.bestLineSan.length > 0 && (
                <>
                  <div className="divider" style={{ margin: '2px 0' }} />
                  <div className="spread" style={{ gap: 8, alignItems: 'flex-start' }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="tiny" style={{ color: 'var(--accent)', fontWeight: 650 }}>
                        Bessere Folge
                      </div>
                      <div className="small" style={{ fontFamily: 'ui-monospace, Consolas, monospace', marginTop: 2 }}>
                        {feedback.bestLineSan.join(' ')}
                      </div>
                    </div>
                    {onPreviewLine && bestUcis.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onPreviewLine(bestUcis, `Bessere Folge: ${feedback.bestSan}`)}
                        title="Bessere Folge auf dem Brett ansehen"
                      >
                        <Icon name="play" size={12} />
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Action buttons */}
      <div className="row wrap" style={{ gap: 6 }}>
        {isError && onRetryPosition && (
          <button type="button" className="btn btn-primary btn-sm" onClick={onRetryPosition}>
            <Icon name="undo" size={14} />
            Stellung selbst lösen
          </button>
        )}

        {onAskWhy && (
          <button type="button" className="btn btn-sm" onClick={() => onAskWhy(feedback)}>
            <Icon name="sparkle" size={14} />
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
            <Icon name="search" size={14} />
            {deeperLoading ? 'Rechnet tiefer…' : 'Tiefer prüfen'}
          </button>
        )}
      </div>
    </div>
  );
}
