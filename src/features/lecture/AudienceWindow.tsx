import { useEffect, useState } from 'react';
import { callCommand, listenLiveSlide } from '../../lib/tauriApi';
import { isPublicBlock } from '../../lib/handoutExport';
import type { LivePresentationState } from '../../types/contracts';
import { ART } from '../../assets/art/manifest';
import { SlideRenderer } from './SlideRenderer';
export function Projection({ state }: { state?: LivePresentationState }) {
  const current = state?.visible_blocks[state.current_index];
  const show =
    state &&
    !state.is_masked &&
    current &&
    isPublicBlock(current) &&
    (!state.compact_20min || current.priority === 'must');
  return (
    <div className="projection">
      {show && (
        <SlideRenderer
          pageIndex={state.current_index}
          block={current}
          showRuby={state.show_ruby}
          scale={state.font_scale || 1}
        />
      )}
      <div
        className="boat"
        aria-hidden={!!show}
        style={{ backgroundImage: 'url(' + ART.waitingBoat + ')' }}
      >
        <h1>{state?.lesson_title || '庄子'}</h1>
        <p>
          <i className="seal">濠上</i>静候开讲
        </p>
      </div>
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
  return (
    <main className="shared">
      <Projection state={state} />
    </main>
  );
}
