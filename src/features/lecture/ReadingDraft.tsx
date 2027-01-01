import { useState } from 'react';
import { B, Modal, toast, useLoad, useNav, useTask } from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import { PaperSelect } from '../../components/PaperSelect';
import type { Args, Passage } from '../../types/contracts';

type Page = Omit<Args<'upsert_lesson_block'>['input'], 'lesson_id'>;

export function excerpt(text: string) {
  const chars = Array.from(text.trim().replace(/\s+/g, ' '));
  if (chars.length <= 88) return chars.join('');
  const lead = chars.slice(0, 86).join('');
  const sentence = lead.match(/^.*[。！？；]/u)?.[0];
  return (sentence || lead) + '……';
}

type Props = {
  book: string;
  chapter: string;
  passages: Passage[];
  initial: string;
  close: () => void;
};

export function ReadingDraft({ book, chapter, passages, initial, close }: Props) {
  const [id, pick] = useState(initial);
  const p = passages.find(item => item.id === id) ?? passages[0];
  const { go } = useNav();
  const { busy, run } = useTask();
  const title = book + ' · ' + chapter;
  function create(pages: Page[]) {
    run(async () => {
      const { lesson } = await callCommand('create_lesson', { input: { title, template: 'blank' } });
      if (lesson.status === 'completed') throw Error('已归档课件不可修改');
      let written = 0;
      try {
        for (const page of pages) {
          await callCommand('upsert_lesson_block', { input: { ...page, lesson_id: lesson.id } });
          written++;
        }
      } catch {
        toast('仅写入 ' + written + ' 页，请在制作台补全草稿');
      }
      go({ page: 'slides', id: lesson.id });
    });
  }
  return (
    <Modal title="从本篇备课" close={() => { if (!busy) close(); }}>
      <div className="stack" inert={busy}>
        <h3>{title}</h3>
        <PaperSelect aria-label="共读小节" value={p.id} onChange={pick}
          options={passages.map(item => ({
            value: item.id, label: item.order_index + ' · ' + (item.section_title || excerpt(item.original).slice(0, 16)),
          }))} />
        <Outline key={p.id} p={p} chapter={chapter} book={book} create={create} busy={busy} />
      </div>
    </Modal>
  );
}

function Outline({ p, chapter, book, create, busy }: {
  p: Passage; chapter: string; book: string; create: (pages: Page[]) => void; busy: boolean;
}) {
  const [include, set] = useState(false);
  const [personal, attach] = useState(false);
  const notes = useLoad(() => callCommand('list_notes', { filter: { passage_id: p.id } }));
  const note = notes.data?.find(n => n.passage_id === p.id && n.in_weekly_basket && n.content.trim());
  const own = p.interpretation;
  const plain = own?.is_finalized && own.origin_type === 'manual' ? excerpt(own.content) : '';
  const text = excerpt(p.original);
  // Only explicitly selected fields cross into the new deck.
  const shared = { priority: 'must', show_in_handout: true } as const;
  const pages: Page[] = [
    { ...shared, layout: 'cover', block_type: 'heading', bg_theme: 'pine_branch',
      title: chapter, subtitle: book, content: p.section_title || '' },
    { ...shared, layout: 'original', block_type: 'original', bg_theme: 'paper_plain',
      title: '原文选读', content: text, passage_id: p.id },
  ];
  if (include && plain) pages.push({ ...shared, layout: 'plain', block_type: 'interpretation',
    bg_theme: 'paper_plain', title: '我的白话', content: plain });
  pages.push(
    { ...shared, layout: 'question', block_type: 'question', bg_theme: 'ink_fish',
      title: '共话', content: '哪一句让你想起了自己的经历？',
      speaker_notes: personal && note ? note.content : '' },
    { ...shared, layout: 'summary', block_type: 'summary', bg_theme: 'distant_hills',
      title: '带走一句', content: '再读一遍，选一句留给自己。' },
  );
  return (
    <>
      <section className="after-class">
        <dl>{pages.map((page, i) => <div key={page.layout}>
          <dt>{'一二三四五'[i]}</dt><dd><strong>{page.title}</strong>　{page.content}</dd>
        </div>)}</dl>
      </section>
      {plain && <label><input type="checkbox" checked={include} onChange={e => set(e.target.checked)} />
        加入我手动定稿的白话（公开）</label>}
      {note && <label><input type="checkbox" checked={personal} onChange={e => attach(e.target.checked)} />
        此段备课篮手记仅放进讲师备注 · {excerpt(note.content)}</label>}
      <p className="quiet">长段只取开头，省略处以……标出。新草稿可逐页修改。</p>
      <B kind="primary" disabled={!text || busy} onClick={() => create(pages)}>
        {busy ? '正在落纸…' : '生成 ' + pages.length + ' 页草稿'}
      </B>
    </>
  );
}
