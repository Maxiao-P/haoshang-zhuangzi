import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { B, useTask, toast } from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import type { AIAction, Reference, BuiltinReference } from '../../types/contracts';
const actions: Partial<Record<AIAction, string>> = {
  explain_terms: '帮我解释字词',
  compare_references: '对比参考异同',
  check_omissions: '看看有没有漏掉原意',
  polish_oral: '帮我说得更口语自然',
  audience_questions: '讲给没读过庄子的人听',
};
export function Assistant({
  original,
  builtins = [],
  entries,
  value,
  adopt,
  append,
  saveNote,
}: {
  original: string;
  builtins?: BuiltinReference[];
  entries: Reference[];
  value: string;
  append: (text: string) => void;
  saveNote: (text: string) => Promise<void>;
  adopt: (v: string) => void;
}) {
  const { run, busy } = useTask(), saving = useTask(),
    [answer, set] = useState<{ text: string; action: AIAction; before?: string; error?: boolean; noted?: boolean; added?: boolean }>();
  async function ask(action: AIAction) {
    if (['polish_oral', 'check_omissions'].includes(action) && !value.trim())
      return toast('先写几句自己的白话吧。');
    const permitted = builtins.filter((r) => r.ai_allowed === true && r.kind !== 'scholar_translation');
    const references = [
      ...permitted.map((r) => r.content),
      ...entries.map((r) => r.book_title + '：' + r.content),
    ];
    if (action === 'compare_references' && !references.length) return toast('这一节还没有可供助教对照的资料。可以先在「我的书摘」里添一则。');
    const content =
      action === 'compare_references'
        ? references.join('\n')
        : action === 'explain_terms'
          ? original
          : action === 'audience_questions'
            ? '请用初读者听得懂的口语解释这段话，再提出讨论问题。' + value
            : value;
    const blocked = builtins.filter((r) => r.ai_allowed !== true || r.kind === 'scholar_translation');
    const normalize = (s: string) => s.normalize('NFKC').replace(/[\s\p{P}\p{Cf}]/gu, '');
    const outgoing = normalize(content + '\n' + original);
    // Also catch pasted excerpts with altered spacing or punctuation.
    if (blocked.some((r) => {
      const local = normalize(r.content);
      if (!local) return false;
      if (outgoing.includes(local)) return true;
      for (let i = 0; i + 8 <= local.length; i++)
        if (outgoing.includes(local.slice(i, i + 8))) return true;
      return false;
    }))
      return toast('包含仅供本机研读的文字，已取消发送。请用自己的话改写后再试。');
    set(undefined);
    const r = await callCommand('invoke_ai_assistant', {
      request: {
        action,
        content,
        context: action === 'explain_terms' ? undefined : '原文：' + original,
      },
    });
    set(
      !r.ok
        ? {
            action, error: true, text:
              r.code === 'missing_api_key'
                ? '需要时，可在右上角「设置」中配置密钥。离线研读不受影响。'
                : r.message,
          }
        : { action, text: r.content.trim() || '没有收到正文，请再试一次。', error: !r.content.trim(), before: value },
    );
  }
  const polish = answer?.action === 'polish_oral';
  const stale = answer?.before !== value;
  return (
    <section className="stack tutor">
      <h3 className="rule">按需 AI 助教</h3>
      <p className="quiet">点选后发送原文及所需的白话或资料。学者译文仅在本机研读。</p>
      <div className="row actions">
        {Object.entries(actions).map(([k, v]) => (
          <B key={k} aria-pressed={answer?.action === k} disabled={busy || saving.busy}
            onClick={() => run(() => ask(k as AIAction))}>{v}</B>
        ))}
      </div>
      {(busy || answer) && (
        <article className="study-slip stack">
          <div className="row between">
            <strong role="status">{busy ? '正在研读…' : answer && actions[answer.action]}</strong>
            {answer && <B icon={X} aria-label="收起笺批" disabled={saving.busy} onClick={() => set(undefined)} />}
          </div>
          {busy ? <i className="ink-wait" aria-hidden /> : answer && <>
            <div className="slip-body" tabIndex={0}>
              {polish && !answer.error && <details><summary>对照原话</summary>{answer.before}</details>}
              {!answer.error && <small>助教笺批 · 仅供参考</small>}
              <p>{answer.text}</p>
            </div>
            {!answer.error && <div className="row actions">
              {polish && <B icon={Check} kind="soft" disabled={stale || saving.busy}
                onClick={() => { adopt(answer.text); set(undefined); }}>
                {stale ? '白话已改，请重新润色' : '采用建议 · 保留原版'}
              </B>}
              <B disabled={answer.added || saving.busy} onClick={() => {
                append(answer.text);
                set({ ...answer, added: true });
              }}>{answer.added ? '已添入要点' : '添入要点'}</B>
              <B disabled={answer.noted || saving.busy} onClick={() => saving.run(async () => {
                await saveNote(answer.text);
                set({ ...answer, noted: true });
              })}>{answer.noted ? '已存手记' : saving.busy ? '正在保存' : '存为手记'}</B>
            </div>}
          </>}
        </article>
      )}
    </section>
  );
}
