import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { chapterArt } from '../../assets/art/manifest';
import { callCommand } from '../../lib/tauriApi';
import { useLoad } from '../../lib/ui';
import type { Commands } from '../../types/contracts';

type ChapterDetail = Commands['get_chapter_detail']['result'];

function createLibrary() {
  const chapterDetailCache = new Map<string, ChapterDetail>();
  const pending = new Map<string, Promise<ChapterDetail>>();
  function read(chapterId: string) {
    const hit = chapterDetailCache.get(chapterId);
    if (hit) return Promise.resolve(hit);
    const loading = pending.get(chapterId);
    if (loading) return loading;
    const request = callCommand('get_chapter_detail', { chapterId })
      .then((detail) => {
        if (pending.get(chapterId) === request) chapterDetailCache.set(chapterId, detail);
        return detail;
      })
      .finally(() => {
        if (pending.get(chapterId) === request) pending.delete(chapterId);
      });
    pending.set(chapterId, request);
    return request;
  }
  return {
    read,
    cached: (id: string) => chapterDetailCache.get(id),
    invalidate(id: string) {
      pending.delete(id);
      chapterDetailCache.delete(id);
    },
  };
}

export function useChapter(chapter: string | undefined, id: string | undefined, revision: number) {
  const [library] = useState(createLibrary);
  const catalog = useLoad(async () => {
    const [books, chapters] = await Promise.all([
      callCommand('list_books'),
      callCommand('list_chapters'),
    ]);
    return { books, chapters };
  });
  const position = useLoad(async () => {
    if (chapter) return undefined;
    if (id) {
      const studio = await callCommand('get_passage_studio', { passageId: id });
      return { chapter: studio.passage.chapter_id, id };
    }
    const home = await callCommand('get_home_summary');
    return { chapter: home.last_chapter.id, id: home.last_passage.id };
  }, [!!chapter, chapter ? undefined : id]);
  const destination = chapter ? { chapter, id } : position.data;
  const key = destination?.chapter;
  const target = destination?.id;
  const [shown, setShown] = useState<{ detail: ChapterDetail; target?: string }>();
  const [attempt, retry] = useState(0);
  const [error, setError] = useState<unknown>();
  const current = shown?.detail.chapter.id;
  const reload = useCallback(() => {
    if (current) library.invalidate(current);
    retry((n) => n + 1);
  }, [current, library]);
  useLayoutEffect(() => {
    if (current) library.invalidate(current);
  }, [revision, library]);

  useLayoutEffect(() => {
    if (!key) return;
    let live = true;
    setError(undefined);
    const hit = library.cached(key);
    if (hit) setShown({ detail: hit, target });
    else
      library.read(key).then(
        (detail) => {
          if (live) setShown({ detail, target });
        },
        (reason) => {
          if (live) setError(reason);
        },
      );
    return () => {
      live = false;
    };
  }, [key, target, revision, attempt, library]);

  const bookId = shown?.detail.chapter.book_id;
  const chapters = useMemo(
    () => catalog.data?.chapters.filter((c) => c.book_id === bookId),
    [catalog.data, bookId],
  );
  const at = chapters?.findIndex((c) => c.id === current) ?? -1;
  useEffect(() => {
    if (!chapters || at < 0 || key !== current) return;
    for (const adjacent of [chapters[at - 1], chapters[at + 1]]) {
      if (!adjacent) continue;
      new Image().src = chapterArt(adjacent.id, adjacent.book_id);
      void library.read(adjacent.id).catch(() => {}); // Retry on navigation.
    }
  }, [chapters, at, key, current, library]);

  const data =
    shown && chapters && catalog.data
      ? {
          ...shown.detail,
          books: catalog.data.books,
          catalog: catalog.data.chapters.map((c) => library.cached(c.id)?.chapter ?? c),
          chapters: chapters.map((c) => library.cached(c.id)?.chapter ?? c),
          target: shown.target,
        }
      : undefined;
  return { data, reload, error, pending: catalog.error ? catalog.pending : position.pending };
}
