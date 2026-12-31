import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  LessonChanged,
  Args,
  Commands,
  LivePresentationState,
  ResponseOf,
  UpdateProgress,
} from '../types/contracts';
import { lessonChangedEvent, slideEvent, updateProgressEvent } from '../types/contracts';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function callCommand<K extends keyof Commands>(
  command: K,
  ...rest: Record<string, never> extends Args<K> ? [args?: Args<K>] : [args: Args<K>]
): Promise<ResponseOf<K>> {
  const args = rest[0] as Record<string, unknown> | undefined;
  if (import.meta.env.DEV && !import.meta.env.TEST && !isTauriRuntime()) {
    const { previewCommand } = await import('./browserPreview');
    return previewCommand(command, args) as ResponseOf<K>;
  }
  return invoke<ResponseOf<K>>(command, args);
}

export const listBooks = () => callCommand('list_books');
export const listChapters = (bookId?: string) => callCommand('list_chapters', { bookId });
export const globalSearch = (query: string, bookId?: string) =>
  callCommand('global_search', { query, bookId });

export const listLessonsWithPreview = () => callCommand('list_lessons_with_preview');
export const archiveLessonWithReflection = (values: Args<'archive_lesson_with_reflection'>) =>
  callCommand('archive_lesson_with_reflection', values);
export const getAuditedHandout = (lessonId: string) => callCommand('get_audited_handout', { lessonId });
export const getAgentBridgeStatus = () => callCommand('get_agent_bridge_status');
export const configureAgentBridge = (options: Args<'configure_agent_bridge'>) =>
  callCommand('configure_agent_bridge', options);
export const exportAgentSkillFile = (targetDir?: string) =>
  targetDir
    ? callCommand('export_agent_skill_file', { targetDir })
    : callCommand('export_agent_skill_file');

export function updateReadingPosition(chapterId: string, passageId?: string | null) {
  return callCommand('update_reading_position', { chapterId, passageId });
}

export async function listenLiveSlide(
  handler: (state: LivePresentationState) => void,
): Promise<UnlistenFn> {
  return listen<LivePresentationState>(slideEvent, (event) => {
    handler(event.payload);
  });
}

export async function listenUpdateProgress(
  handler: (progress: UpdateProgress) => void,
): Promise<UnlistenFn> {
  return listen<UpdateProgress>(updateProgressEvent, (event) => {
    handler(event.payload);
  });
}

export function formatError(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  return '操作未能完成，请稍后重试。';
}

export async function listenLessonChanged(handler: (event: LessonChanged) => void): Promise<UnlistenFn> {
  if (isTauriRuntime()) return listen<LessonChanged>(lessonChangedEvent, (e) => handler(e.payload));
  const receive = (e: Event) => handler((e as CustomEvent<LessonChanged>).detail);
  window.addEventListener(lessonChangedEvent, receive);
  return () => window.removeEventListener(lessonChangedEvent, receive);
}
