// Automatisch kopiert aus Designregeln/kit (Version 1.0.0) – nicht hier bearbeiten
import { Icon } from './Icon.tsx';
import { dismissToast, useToasts } from './toast.ts';

export function ToastRegion() {
  const items = useToasts();

  return (
    <div className="toast-region" role="status" aria-live="polite" aria-atomic="false">
      {items.map((item) => (
        <div
          key={item.id}
          className={item.tone === 'neutral' ? 'toast' : `toast is-${item.tone}`}
        >
          {item.icon ? <Icon name={item.icon} size={20} /> : null}
          <div className="toast-body">
            <div>{item.title}</div>
            {item.text ? <div className="toast-text">{item.text}</div> : null}
          </div>
          {item.action ? (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                item.action?.onClick();
                dismissToast(item.id);
              }}
            >
              {item.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
