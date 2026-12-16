// Automatisch kopiert aus Designregeln/kit (Version 1.3.1) – nicht hier bearbeiten
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './Button.tsx';
import { Dialog } from './Dialog.tsx';
import { Icon, type IconName } from './Icon.tsx';

export interface MenuActionItem {
  type?: 'item';
  label: string;
  icon?: IconName;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export interface MenuSeparator {
  type: 'sep';
}

export interface MenuHeading {
  type: 'label';
  label: string;
}

export type MenuEntry = MenuActionItem | MenuSeparator | MenuHeading;

export interface MenuTriggerProps {
  ref: Ref<HTMLButtonElement>;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
  'aria-controls'?: string;
  onClick: () => void;
}

export interface MenuProps {
  items: readonly MenuEntry[];
  /** Titel für das Sheet auf dem Handy (unter 600 px). */
  title?: string;
  /** Beschriftung des Standard-Auslösers, wenn kein eigenes `trigger` übergeben wird. */
  label?: string;
  /** Symbol des Standard-Auslösers (Standard: 'more'). */
  icon?: IconName;
  /** Eigener Auslöser-Knopf (erhält ref, ARIA-Attribute und onClick). */
  trigger?: (props: MenuTriggerProps) => ReactNode;
  align?: 'start' | 'end';
}

function useIsNarrow(): boolean {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(max-width: 599.98px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 599.98px)');
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  return narrow;
}

export function Menu({
  items,
  title,
  label = 'Weitere Aktionen',
  icon = 'more',
  trigger,
  align = 'end',
}: MenuProps) {
  const menuId = useId();
  const isNarrow = useIsNarrow();
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    setCoords(null);
    if (restoreFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const toggle = useCallback(() => {
    setOpen((prev) => !prev);
  }, []);

  // Desktop-Popover positionieren
  useLayoutEffect(() => {
    if (!open || isNarrow || typeof window === 'undefined') return;
    const triggerEl = triggerRef.current;
    const menuEl = menuRef.current;
    if (!triggerEl || !menuEl) return;

    const gap = 6;
    const margin = 8;
    const tRect = triggerEl.getBoundingClientRect();
    const mRect = menuEl.getBoundingClientRect();

    let top = tRect.bottom + gap;
    if (top + mRect.height > window.innerHeight - margin && tRect.top - gap - mRect.height >= margin) {
      top = tRect.top - gap - mRect.height;
    }
    top = Math.max(margin, Math.min(top, window.innerHeight - mRect.height - margin));

    let left = align === 'end' ? tRect.right - mRect.width : tRect.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - mRect.width - margin));

    setCoords({ top, left });
  }, [open, isNarrow, align, items]);

  // Desktop: Fokus auf ersten Eintrag, Außenklick, Escape und Resize
  useEffect(() => {
    if (!open || isNarrow || typeof document === 'undefined') return;

    const firstButton = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)');
    firstButton?.focus({ preventScroll: true });

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
      }
    };

    const handleResize = () => close(false);

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, isNarrow, close]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'),
    );
    if (buttons.length === 0) return;

    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      buttons[(currentIndex + 1) % buttons.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      buttons[(currentIndex - 1 + buttons.length) % buttons.length].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      buttons[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      buttons[buttons.length - 1].focus();
    } else if (event.key === 'Tab') {
      close(false);
    }
  };

  const renderEntries = (asDialogSheet: boolean) =>
    items.map((entry, index) => {
      if (entry.type === 'sep') {
        return <div key={`sep-${index}`} className="menu-sep" role="separator" />;
      }
      if (entry.type === 'label') {
        return (
          <div key={`lbl-${index}`} className="menu-label">
            {entry.label}
          </div>
        );
      }
      const itemClasses = ['menu-item', entry.danger ? 'is-danger' : ''].filter(Boolean).join(' ');
      return (
        <button
          key={`item-${index}-${entry.label}`}
          type="button"
          role={asDialogSheet ? undefined : 'menuitem'}
          className={itemClasses}
          disabled={entry.disabled}
          onClick={() => {
            close(false);
            entry.onSelect();
          }}
        >
          {entry.icon ? <Icon name={entry.icon} size={20} /> : null}
          <span>{entry.label}</span>
        </button>
      );
    });

  const triggerProps: MenuTriggerProps = {
    ref: triggerRef,
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-controls': open ? menuId : undefined,
    onClick: toggle,
  };

  const popoverStyle: CSSProperties = {
    position: 'fixed',
    top: coords?.top ?? -9999,
    left: coords?.left ?? -9999,
    visibility: coords ? 'visible' : 'hidden',
  };

  return (
    <>
      {trigger ? (
        trigger(triggerProps)
      ) : (
        <IconButton icon={icon} label={label} {...triggerProps} />
      )}

      {open && isNarrow ? (
        <Dialog open onClose={() => close(true)} title={title ?? label}>
          <div id={menuId} className="stack" style={{ '--stack-gap': 'var(--space-2)' } as CSSProperties}>
            {renderEntries(true)}
          </div>
        </Dialog>
      ) : null}

      {open && !isNarrow && typeof document !== 'undefined'
        ? createPortal(
            <div
              id={menuId}
              ref={menuRef}
              className="menu"
              role="menu"
              aria-label={title ?? label}
              style={popoverStyle}
              onKeyDown={handleMenuKeyDown}
            >
              {renderEntries(false)}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
