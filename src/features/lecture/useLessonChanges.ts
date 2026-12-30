import { useEffect } from 'react';
import { listenLessonChanged } from '../../lib/tauriApi';
import { toast, fail } from '../../lib/ui';
import type { LessonPreview } from '../../types/contracts';
export function activeLessons(all: LessonPreview[]) {
  return all
    .filter((l) => l.status !== 'completed')
    .sort(
      (a, b) =>
        Number(b.status === 'preparing') - Number(a.status === 'preparing') ||
        b.updated_at.localeCompare(a.updated_at),
    );
}
export function useLessonChanges(reload: () => void) {
  useEffect(() => {
    let active = true;
    const off = listenLessonChanged((event) => {
      if (!active) return;
      reload();
      if (event?.source === 'agent' && event.action === 'created')
        toast('外部 AI 已为你准备好一份新课件《' + event.title + '》');
    }).catch(fail);
    return () => {
      active = false;
      void off.then((fn) => fn?.());
    };
  }, [reload]);
}
