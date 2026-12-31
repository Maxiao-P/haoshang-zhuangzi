import { useEffect, useRef } from 'react';
import { registerPendingSave } from '../../lib/saveCoordinator';
import { updateReadingPosition } from '../../lib/tauriApi';
import { fail, type Route } from '../../lib/ui';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { Chapter } from '../../types/contracts';

// Store chapter identifiers only. A bookmark alone cannot reconstruct earlier visits.
const visitsKey = 'haoshang.visitedChapters';
export function visitedChapters(): Set<string> {
  try {
    const ids = JSON.parse(localStorage.getItem(visitsKey) ?? '[]');
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return new Set();
  }
}

function rememberChapter(id: string) {
  const visited = visitedChapters();
  if (visited.has(id)) return;
  try {
    localStorage.setItem(visitsKey, JSON.stringify([...visited, id]));
  } catch {
    // Local storage is optional. Never interrupt saving the actual bookmark.
  }
}

export function bookRoute(bookId: string, chapters: Chapter[]): Route {
  const saved = useSettingsStore.getState().settings.book_positions?.[bookId];
  const list = chapters.filter((c) => c.book_id === bookId);
  const chapter = list.find((c) => c.id === saved?.chapter_id);
  return {
    page: 'reader',
    chapter: (chapter ?? list[0])?.id,
    id: chapter ? (saved?.passage_id ?? undefined) : undefined,
  };
}

// Keep the local bookmark current even if the reader changes books within the debounce window.
export function useBookPosition(chapter?: Chapter, passageId?: string) {
  const bookId = chapter?.book_id;
  const chapterId = chapter?.id;
  const pending = useRef<(() => Promise<void>) | undefined>(undefined);
  const saving = useRef(Promise.resolve());
  function flush() {
    const job = pending.current;
    pending.current = undefined;
    if (job) saving.current = saving.current.catch(() => {}).then(job);
    return saving.current;
  }
  useEffect(() => registerPendingSave(flush), []);
  useEffect(() => {
    if (!bookId || !chapterId || !passageId) return;
    rememberChapter(chapterId);
    const position = { chapter_id: chapterId, passage_id: passageId };
    useSettingsStore.setState(({ settings }) => ({
      settings: {
        ...settings,
        last_book_id: bookId,
        last_chapter_id: chapterId,
        last_passage_id: passageId,
        book_positions: { ...settings.book_positions, [bookId]: position },
      },
    }));
    pending.current = () => updateReadingPosition(chapterId, passageId).then(() => {});
    const timer = window.setTimeout(() => void flush().catch(fail), 400);
    return () => clearTimeout(timer);
  }, [bookId, chapterId, passageId]);
  useEffect(
    () => () => {
      void flush().catch(fail);
    },
    [bookId],
  );
  return async () => {
    await flush().catch(fail);
    return true;
  };
}
