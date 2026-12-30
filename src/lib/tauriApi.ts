import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  Args,
  Commands,
  LivePresentationState,
  ResponseOf,
  UpdateProgress,
} from '../types/contracts';
import { slideEvent, updateProgressEvent } from '../types/contracts';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function callCommand<K extends keyof Commands>(
  command: K,
  ...rest: Record<string, never> extends Args<K> ? [args?: Args<K>] : [args: Args<K>]
): Promise<ResponseOf<K>> {
  const args = rest[0] as Record<string, unknown> | undefined;
  return invoke<ResponseOf<K>>(command, args);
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
