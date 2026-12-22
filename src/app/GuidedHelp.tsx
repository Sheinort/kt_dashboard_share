import { useEffect, useState, type ComponentType } from 'react';
import { createPortal } from 'react-dom';
import { useCompactToolbarSlot } from './useCompactToolbarSlot';
import type { GuidedHelpOverlayProps } from './GuidedHelpOverlay';
import './guided-help.css';

export type OutlinePadding = number | { horizontal: number; vertical: number };
export type HelpStep = {
  title: string;
  summary: string;
  target: string;
  /** Optional inner content to frame, excluding a host's asymmetric layout gutters. */
  contentTarget?: string;
  /** Bounds to frame for matched elements; defaults to their content box. */
  targetBounds?: 'content' | 'border-box';
  /** Extra breathing room for broad areas; axis values shrink independently near viewport edges. */
  outlinePadding?: OutlinePadding;
  /** Optional right-edge limit for the outline, measured at the matched element's border box. */
  outlineRightBoundary?: string;
  details: { title: string; text: string; target?: string }[];
};
export type HelpSurface = 'dashboard' | 'calculator';
export type GuidedHelpProps = { surface?: HelpSurface };

// Prepare the tour in the background, not through a fresh Suspense boundary on each click.
let prepared: Promise<typeof import('./GuidedHelpOverlay')> | null = null;
const prepare = () => prepared ??= import('./GuidedHelpOverlay').catch(error => { prepared = null; throw error; });

export default function GuidedHelp({ surface = 'calculator' }: GuidedHelpProps) {
  const [Overlay, setOverlay] = useState<ComponentType<GuidedHelpOverlayProps> | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const dialogId = `guided-help-${surface}`;
  const toolbarSlot = useCompactToolbarSlot('calculator-help-slot', surface === 'calculator');
  useEffect(() => {
    let current = true;
    void prepare().then(module => { if (current) setOverlay(() => module.default); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [attempt]);
  const launcher = <button type="button" aria-label="Help" className={`guided-help-toggle${open ? ' guided-help-toggle--covered' : ''}`}
      disabled={!Overlay && !failed} aria-busy={!Overlay && !failed}
      aria-expanded={open} aria-controls={dialogId} aria-hidden={open ? true : undefined} tabIndex={open ? -1 : undefined}
      onClick={event => {
        event.stopPropagation();
        if (failed) { setFailed(false); setAttempt(value => value + 1); }
        else setOpen(value => !value);
      }}><span className="guided-help-icon" aria-hidden="true" /><span className="guided-help-label">Help</span></button>;
  return <>
    {toolbarSlot ? createPortal(launcher, toolbarSlot) : launcher}
    {failed && <p className="guided-help-load-error" role="alert">Help could not load. Press Help to retry.</p>}
    {open && Overlay && <Overlay surface={surface} dialogId={dialogId} onClose={() => setOpen(false)} />}
  </>;
}
