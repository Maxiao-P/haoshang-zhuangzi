import { registerPendingSave } from './saveCoordinator';
import { useEffect, useRef, useState } from 'react';
import { fail } from './ui';
// Keep writes in input order. Flush the latest pending edit before leaving a view.
export function useDraftSave() {
  const [status, show] = useState('已自动保存 ✓');
  const queue = useRef(Promise.resolve()),
    timer = useRef(0),
    pending = useRef<(() => Promise<unknown>) | undefined>(undefined),
    revision = useRef(0);
  function flush() {
    clearTimeout(timer.current);
    const write = pending.current,
      version = revision.current;
    if (!write) return queue.current;
    pending.current = undefined;
    const next = queue.current.then(write).then(() => {
      if (version === revision.current) show('已自动保存 ✓');
    });
    queue.current = next.catch((e) => {
      if (version === revision.current) {
        pending.current = write;
        show('保存失败，点击重试');
      }
      fail(e);
    });
    return queue.current;
  }
  function schedule(write: () => Promise<unknown>, now = false) {
    revision.current++;
    pending.current = write;
    show('正在保存…');
    clearTimeout(timer.current);
    if (now) return flush();
    timer.current = window.setTimeout(flush, 1000);
  }
  useEffect(() => {
    const unregister = registerPendingSave(settled);
    const leave = () => {
      void flush();
    };
    window.addEventListener('pagehide', leave);
    return () => {
      unregister();
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, []);
  async function settled() {
    let version;
    do {
      version = revision.current;
      await flush();
    } while (version !== revision.current);
    return !pending.current;
  }
  return { status, schedule, flush, settled };
}
