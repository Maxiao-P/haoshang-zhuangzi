import raw from '../../src-tauri/data/zhuangzi_refs_33.json?raw';
import { fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { renderEmphasis } from '../components/Annotations';
import { References } from '../features/studio/References';
import { previewCommand } from '../lib/browserPreview';
import type { Chapter, Studio } from '../types/contracts';

const studio = (passageId: string) => previewCommand('get_passage_studio', { passageId }) as Studio;

it('全书预览与桌面保持同样的分段、来源和权限，所有章旨重点都形成 strong', () => {
  let sections = 0,
    scholars = 0,
    emphasis = 0,
    strong = 0;
  for (const c of previewCommand('list_chapters', { bookId: 'zhuangzi' }) as Chapter[]) {
    for (let i = 1; i <= c.passage_count; i++) {
      const id = c.id + '_p' + String(i).padStart(3, '0');
      const {
        passage,
        builtin_references: [plain, detail, ...others],
      } = studio(id);
      sections++;
      expect(plain.content).toBe(passage.builtin_plain);
      expect(plain.source_title).toBe('濠上通俗白话（参考整理）');
      expect(detail.source_title).toBe('濠上逐字精注与章旨');
      const markup = renderToStaticMarkup(<>{renderEmphasis(detail.content)}</>);
      expect(markup).not.toContain('**');
      if (detail.content.includes('**')) {
        // The last two source paragraphs of 养生主 share one reading anchor.
        emphasis++;
        strong += markup.match(/<strong/g)?.length ?? 0;
        expect(markup).toContain('<strong');
      }
      for (const r of others) {
        scholars++;
        expect(r.source_title).toBe(
          r.author === '陈鼓应' ? '《庄子今注今译》' : '《庄子》译注（中华书局）',
        );
        expect(r.ai_allowed || r.export_allowed).toBe(false);
      }
    }
  }
  const chapters: { passages: { commentary: string }[] }[] = JSON.parse(raw);
  const marked = chapters.flatMap((c) => c.passages).filter((p) => p.commentary.includes('**'));
  expect(marked).toHaveLength(35);
  expect([sections, scholars, emphasis, strong]).toEqual([162, 266, 34, 77]);
});

it('缺少名家译文时，能直接回到白话或添加书摘', () => {
  const id = 'ch_05_p004';
  const noop = () => {};
  render(
    <References
      data={studio(id)}
      passageId={id}
      entries={[]}
      sources={[]}
      memo=""
      remember={noop}
      close={noop}
      points={noop}
      add={noop}
    />,
  );
  fireEvent.click(screen.getByText('名家对照'));
  expect(screen.getByText(/本节暂未收录名家对照/)).toBeVisible();
  fireEvent.click(screen.getByText('看通俗白话'));
  expect(screen.getByText('濠上通俗白话（参考整理）')).toBeVisible();
  fireEvent.click(screen.getByText('名家对照'));
  fireEvent.click(screen.getByText('添加书摘'));
  expect(screen.getByLabelText('书名')).toBeVisible();
});
