import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { compareDrafts } from '../features/studio/DraftHistory';

it('只标出两处改笔，保留生僻字', () => {
  const { before, after } = compareDrafts('看𩸽，听风', '观𩸽，听雨');
  const { container } = render(<><p>{before}</p><p>{after}</p></>);
  expect(container.textContent).toBe('看𩸽，听风观𩸽，听雨');
  expect(Array.from(container.querySelectorAll('ins,del'), e => e.textContent)).toEqual(['看','风','观','雨']);
});
it('长文回退到两份完整正文', () => {
  const text = '水'.repeat(5000);
  expect(compareDrafts(text, '山'.repeat(5000))).toEqual({ before: text, after: '山'.repeat(5000) });
});
it('万字稿只标出连续改动，增删时保留生僻字与原文', () => {
  const edge = '天地与我并生𩸽'.repeat(1000);
  for (const [a, b] of [['风过水面', '鱼游濠上'], ['', '𩸽'], ['𩸽', '']]) {
    const { before, after } = compareDrafts(edge + a + edge, edge + b + edge);
    const { container } = render(<><p>{before}</p><p>{after}</p></>);
    expect(Array.from(container.querySelectorAll('p'), e => e.textContent)).toEqual([edge + a + edge, edge + b + edge]);
    expect(Array.from(container.querySelectorAll('del,ins'), e => e.textContent)).toEqual([a, b].filter(Boolean));
  }
});
