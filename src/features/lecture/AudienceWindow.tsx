import { useEffect, useState } from 'react';
import { callCommand, listenLiveSlide } from '../../lib/tauriApi';
import { isPublicBlock } from '../../lib/handoutExport';
import type { LivePresentationState } from '../../types/contracts';
import { ART } from '../../assets/art/manifest';
import { SlideRenderer } from './SlideRenderer';
export function Waiting({ title }: { title?: string }) {
  return (
    <div className="boat" style={{ backgroundImage: 'url(' + ART.waitingBoat + ')' }}>
      <h1>{title || '庄子'}</h1>
      <p>濠上 · 静候开讲</p>
    </div>
  );
}
export function AudienceWindow() {
  const [state, set] = useState<LivePresentationState>();
  useEffect(() => {
    let live = true,
      received = false,
      stop: (() => void) | undefined;
    function apply(s: LivePresentationState) {
      if (!live) return;
      document.documentElement.dataset.theme = s.theme;
      set(s);
    }
    async function connect() {
      const off = await listenLiveSlide((s) => {
        received = true;
        apply(s);
      });
      if (!live) {
        off();
        return;
      }
      stop = off;
      const initial = await callCommand('get_live_presentation_state');
      if (!received) apply(initial);
    }
    connect().catch(() => {
      /* Keep the quiet opening page if the desktop host is unavailable. */
    });
    return () => {
      live = false;
      stop?.();
    };
  }, []);
  const valid = (b: LivePresentationState['visible_blocks'][number]) =>
    isPublicBlock(b) && (!state?.compact_20min || b.priority === 'must');
  const current = state?.visible_blocks[state.current_index];
  return (
    <main className="shared">
      {!state || state.is_masked || !current || !valid(current) ? (
        <Waiting title={state?.lesson_title} />
      ) : (
        <SlideRenderer block={current} showRuby={state.show_ruby} scale={state.font_scale || 1} />
      )}
    </main>
  );
}
