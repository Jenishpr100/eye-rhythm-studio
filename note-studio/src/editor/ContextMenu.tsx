/** Right-click / long-press menu, kept inside the window. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface Choice {
  label: string;
  title: string;
  active: boolean;
  /** CSS colour: shows a round swatch instead of the text. */
  swatch?: string;
  onSelect: () => void;
}

export type MenuEntry =
  | { kind: 'item'; label: string; hint?: string; disabled?: boolean; danger?: boolean; checked?: boolean; onSelect: () => void }
  | { kind: 'choices'; label: string; choices: Choice[] }
  | { kind: 'separator' };

export function ContextMenu({ x, y, title, entries, onClose }: { x: number; y: number; title: string; entries: MenuEntry[]; onClose: () => void }) {
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: x, top: y });
  const close = useRef(onClose);
  close.current = onClose;
  const pressed = useRef(false);

  useLayoutEffect(() => {
    const el = menu.current!;
    pressed.current = false;
    const keep = (at: number, size: number, room: number) => Math.max(8, Math.min(at, room - size - 8));
    setPlace({ left: keep(x, el.offsetWidth, window.innerWidth), top: keep(y, el.offsetHeight, window.innerHeight) });
    el.focus({ preventScroll: true });
  }, [x, y]);

  useEffect(() => {
    const outside = (e: Event) => {
      if (!menu.current!.contains(e.target as Node)) close.current();
    };
    const away = () => close.current();
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('wheel', outside, true);
    window.addEventListener('resize', away);
    window.addEventListener('blur', away);
    window.addEventListener('hashchange', away);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('wheel', outside, true);
      window.removeEventListener('resize', away);
      window.removeEventListener('blur', away);
      window.removeEventListener('hashchange', away);
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      close.current();
      return;
    }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const buttons = [...menu.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[at < 0 ? (step > 0 ? 0 : buttons.length - 1) : (at + step + buttons.length) % buttons.length]?.focus();
  };

  /** Run an action, then close. */
  const pick = (action: () => void) => (e: React.MouseEvent) => {
    // Lifting the finger after the long-press that opened the menu can send a
    // click to the item underneath. Real clicks start with a press on the menu.
    if (e.detail !== 0 && !pressed.current) return;
    action();
    close.current();
  };

  return (
    <div
      ref={menu}
      role="menu"
      aria-label={title}
      tabIndex={-1}
      data-testid="context-menu"
      className="panel fixed z-40 max-h-[calc(100vh-16px)] w-64 overflow-auto py-1.5 shadow-2xl outline-none select-none"
      style={place}
      onPointerDown={() => (pressed.current = true)}
      onMouseDown={(e) => !pressed.current && e.preventDefault()}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      <p className="truncate px-3 py-1 text-xs font-semibold text-mute">{title}</p>
      {entries.map((entry, i) => {
        if (entry.kind === 'separator') return <div key={i} role="separator" className="my-1 border-t border-line" />;
        if (entry.kind === 'choices') {
          return (
            <div key={i} role="group" aria-label={entry.label} className="px-3 py-1">
              <p className="mb-1 text-xs text-mute">{entry.label}</p>
              <div className="flex flex-wrap gap-1">
                {entry.choices.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    role="menuitemradio"
                    aria-checked={c.active}
                    aria-label={c.title}
                    title={c.title}
                    onClick={pick(c.onSelect)}
                    className={c.swatch
                      ? `size-7 cursor-pointer rounded-full border-2 ${c.active ? 'border-white' : 'border-transparent'}`
                      : `h-7 cursor-pointer rounded-md border px-2 text-xs ${c.active ? 'border-accent bg-accent/15 text-accent' : 'border-line bg-raised hover:border-slate-500'}`}
                    style={c.swatch ? { background: c.swatch } : undefined}
                  >
                    {c.swatch ? null : c.label}
                  </button>
                ))}
              </div>
            </div>
          );
        }
        return (
          <button
            key={i}
            type="button"
            role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={entry.checked}
            disabled={entry.disabled}
            onClick={pick(entry.onSelect)}
            className={`flex h-9 w-full cursor-pointer items-center justify-between gap-3 px-3 text-left text-sm hover:bg-raised focus:bg-raised disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent ${entry.danger ? 'text-rose-300' : ''}`}
          >
            <span>{entry.checked ? '✓ ' : ''}{entry.label}</span>
            {entry.hint && <span className="text-xs text-mute">{entry.hint}</span>}
          </button>
        );
      })}
    </div>
  );
}
