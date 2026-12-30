import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { TopNav } from '../components/TopNav';
import { GlobalSearchModal } from '../components/GlobalSearchModal';
import { Modal } from '../lib/ui';

it('搜索立即聚焦且跳过遮罩和面板入场，普通弹窗仍保留过渡', () => {
  const { rerender } = render(<GlobalSearchModal close={() => {}} />);
  expect(screen.getByRole('textbox', { name: '关键词' })).toHaveFocus();
  expect(screen.getByRole('dialog').parentElement).toHaveAttribute('data-instant', 'true');
  rerender(<Modal title="随手记" close={() => {}}>内容</Modal>);
  expect(screen.getByRole('dialog').parentElement).not.toHaveAttribute('data-instant');
});

it('导航复用同一条游墨，切页、进入化译和调整窗口后跟随激活项', () => {
  const { container, rerender } = render(<TopNav page="home" />);
  const ink = container.querySelector<HTMLElement>('.nav-ink')!;
  expect(ink).not.toHaveAttribute('data-ready');
  const reader = screen.getByRole('button', { name: '研读庄子' });
  let left = 104;
  Object.defineProperties(reader, {
    offsetLeft: { get: () => left },
    offsetWidth: { value: 94 },
  });
  rerender(<TopNav page="reader" />);
  expect(ink).toHaveAttribute('data-ready');
  expect(ink.style.transform).toBe('translateX(104px) scaleX(94)');
  rerender(<TopNav page="studio" />);
  expect(reader).toHaveClass('active');
  left = 118;
  fireEvent.resize(window);
  expect(container.querySelector('.nav-ink')).toBe(ink);
  expect(ink.style.transform).toBe('translateX(118px) scaleX(94)');
});
