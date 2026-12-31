import { useState } from 'react';
import { Sparkles, Check, X } from 'lucide-react';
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
}: {
  original: string;
  builtins?: BuiltinReference[];
  entries: Reference[];
  value: string;
  adopt: (v: string) => void;
}) {
  const { run, busy } = useTask(),
    [answer, set] = useState<{ text: string; before?: string }>();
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
    if (blocked.some((r) => r.content && (content.includes(r.content) || original.includes(r.content))))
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
            text:
              r.code === 'missing_api_key'
                ? '需要时，可在右上角「设置」中配置密钥。离线研读不受影响。'
                : r.message,
          }
        : { text: r.content, before: action === 'polish_oral' ? value : undefined },
    );
  }
  return (
    <section className="stack">
      <h3>按需 AI 助教</h3>
      <p className="quiet">点选后将相关原文、白话或参考资料发给已配置的服务。</p>
      <div className="row actions">
        {Object.entries(actions).map(([k, v]) => (
          <B key={k} icon={Sparkles} disabled={busy} onClick={() => run(() => ask(k as AIAction))}>
            {v}
          </B>
        ))}
      </div>
      {busy && '正在请教…'}
      {answer && (
        <div className="wash stack">
          {answer.before && (
            <>
              <strong>你的原话</strong>
              <p className="prose">{answer.before}</p>
              <strong>建议这样说 · AI 建议</strong>
            </>
          )}
          <p className="prose">{answer.text}</p>
          {answer.before && (
            <>
              <B
                icon={Check}
                disabled={!answer.text.trim() || answer.before !== value}
                kind="soft"
                onClick={() => {
                  adopt(answer.text);
                  set(undefined);
                }}
              >
                采用建议（自动保留原版历史，可随时撤销）
              </B>
              <B icon={X} onClick={() => set(undefined)}>
                保留原话
              </B>
            </>
          )}
        </div>
      )}
    </section>
  );
}
