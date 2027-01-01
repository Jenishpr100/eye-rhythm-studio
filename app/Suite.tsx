/** One app, two views. Both stay loaded, so nothing is lost when you switch. */
import { Activity, useEffect, useState } from 'react';
import { chartEnd } from '@shared/chart-schema.ts';
import { IconButton, Toasts, useToasts } from '@shared/ui.tsx';
import { EyeRenderer } from '../eye-renderer/src/EyeRenderer.tsx';
import { NoteStudio } from '../note-studio/src/NoteStudio.tsx';
import { useProject } from './project.ts';
import { secureAddress } from './secure.ts';

export type ViewName = 'studio' | 'renderer';
const VIEWS = [['studio', 'Note Studio'], ['renderer', 'Eye Renderer']] as const;

const viewFromAddress = (): ViewName => (window.location.hash === '#renderer' ? 'renderer' : 'studio');

function useView() {
  const [view, setView] = useState<ViewName>(viewFromAddress);
  useEffect(() => {
    const onHash = () => setView(viewFromAddress());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const go = (next: ViewName) => {
    setView(next);
    try {
      window.location.hash = next; // so reload and the Back button keep the view
    } catch {
      /* sandboxed frame */
    }
  };
  return [view, go] as const;
}

/** Shown when the page was opened over plain http from another device. */
function InsecureNotice() {
  const [open, setOpen] = useState(!window.isSecureContext);
  if (!open) return null;
  const address = secureAddress();
  return (
    <div role="status" className="mx-auto mt-3 flex max-w-[1600px] items-start gap-3 px-3">
      <p className="flex-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
        Video export needs a secure address.{' '}
        {address ? (
          <>
            <a className="font-semibold underline" href={address}>Switch to {new URL(address).origin}</a> and accept the certificate warning once. Do it before you start, because work saved here does not move over.
          </>
        ) : (
          'Open the app on localhost or over https to export. Editing works here.'
        )}
      </p>
      <IconButton icon="close" tip="Hide this message" onClick={() => setOpen(false)} />
    </div>
  );
}

export function Suite() {
  const project = useProject();
  const { toasts, notify, dismiss } = useToasts();
  const [view, setView] = useView();
  const [exportStatus, setExportStatus] = useState('');
  const { transport, chart } = project;

  useEffect(() => transport.pause(), [view, transport]);
  useEffect(() => {
    document.title = `${view === 'studio' ? 'Note Studio' : 'Eye Renderer'} · Eye Rhythm Studio`;
  }, [view]);
  transport.setMinDuration(view === 'studio' ? Math.max(10, chartEnd(chart) + 2) : chartEnd(chart) + 1);

  const switcher = (
    <div className="mr-2 flex items-center gap-2">
      <span className="flex gap-1" aria-hidden="true"><i className="size-3 rounded-full bg-lane-left" /><i className="size-3 rounded-full bg-lane-right" /></span>
      <nav aria-label="Switch view" className="flex gap-0.5 rounded-xl border border-line bg-ink p-0.5">
        {VIEWS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`view-${id}`}
            aria-current={view === id ? 'page' : undefined}
            onClick={() => setView(id)}
            className={`h-8 cursor-pointer rounded-lg px-3 text-sm font-semibold whitespace-nowrap ${view === id ? 'bg-accent text-ink' : 'text-mute hover:text-white'}`}
          >
            {label}
            {id === 'renderer' && view !== 'renderer' && exportStatus && <span className="ml-1.5 text-xs text-emerald-400">{exportStatus}</span>}
          </button>
        ))}
      </nav>
    </div>
  );

  return (
    <>
      <InsecureNotice />
      <Activity mode={view === 'studio' ? 'visible' : 'hidden'}>
        <NoteStudio project={project} notify={notify} switcher={switcher} />
      </Activity>
      <Activity mode={view === 'renderer' ? 'visible' : 'hidden'}>
        <EyeRenderer project={project} notify={notify} switcher={switcher} onExportStatus={setExportStatus} />
      </Activity>
      <Toasts toasts={toasts} dismiss={dismiss} />
    </>
  );
}
