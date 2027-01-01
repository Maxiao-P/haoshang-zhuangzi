import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ToastStack } from '../components/ToastStack';
import { useToastStore } from '../stores/useToastStore';

afterEach(() => {
  vi.useRealTimers();
});

it('每次只呈三条，排队期间不扣阅读时间', () => {
  vi.useFakeTimers();
  for (const s of ['一','二','三','四']) useToastStore.getState().push(s);
  render(<ToastStack />);
  expect(screen.queryByText('四')).toBeNull();
  act(() => vi.advanceTimersByTime(3400));
  expect(screen.getByText('一').closest('.toast-slot')).toHaveAttribute('aria-hidden','true');
  act(() => vi.advanceTimersByTime(150));
  expect(screen.getByText('四')).toBeVisible();
});

it('键盘停在撤销时暂停计时，离开后继续', () => {
  vi.useFakeTimers();
  useToastStore.getState().push('已移除', { label: '撤销', onClick: vi.fn() });
  render(<ToastStack />);
  act(() => vi.advanceTimersByTime(5000));
  fireEvent.focus(screen.getByText('撤销'));
  act(() => vi.advanceTimersByTime(7000));
  expect(screen.getByText('撤销')).toBeVisible();
  fireEvent.blur(screen.getByText('撤销'));
  act(() => vi.advanceTimersByTime(1000));
  act(() => vi.advanceTimersByTime(150));
  expect(screen.queryByText('撤销')).toBeNull();
});
