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
  expect(compareDrafts(text, text + '山')).toEqual({ before: text, after: text + '山' });
});
