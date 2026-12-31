import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { TopNav } from '../components/TopNav';
import { GlobalSearchModal } from '../components/GlobalSearchModal';
import { Modal } from '../lib/ui';
import { useState } from 'react';

it('点击遮罩取消默认失焦，立即重开后 Escape 仍返回触发器', () => {
  function Host() {
    const [open, set] = useState(false);
    return <>
      <button onClick={() => set(true)}>打开</button>
      {open && <Modal title="阅读设置" drawer close={() => set(false)}>内容</Modal>}
    </>;
  }
  render(<Host />);
  const trigger = screen.getByText('打开');
  trigger.focus();
  fireEvent.click(trigger);
  expect(fireEvent.mouseDown(screen.getByRole('dialog').parentElement!)).toBe(false);
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(trigger).toHaveFocus();
});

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
  const reader = screen.getByRole('button', { name: '研读经典' });
  let left = 104;
  reader.getBoundingClientRect = () => new DOMRect(left + 0.25, 0, 94.5, 46);
  rerender(<TopNav page="reader" />);
  expect(ink).toHaveAttribute('data-ready');
  expect(ink.style.transform).toBe('translateX(104.25px) scaleX(0.945)');
  rerender(<TopNav page="studio" />);
  expect(reader).toHaveClass('active');
  left = 118;
  fireEvent.resize(window);
  expect(container.querySelector('.nav-ink')).toBe(ink);
  expect(ink.style.transform).toBe('translateX(118.25px) scaleX(0.945)');
});
