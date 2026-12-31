import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PaperSelect } from '../components/PaperSelect';

const options = [
  { value: '', label: '全部典籍' },
  { value: 'zhuangzi', label: '庄子' },
  { value: 'lunyu', label: '论语' },
];

it('选项清空后重新加载，不会恢复旧下拉层', () => {
  const select = (items: typeof options) => <PaperSelect aria-label="书目" options={items} />;
  const { rerender } = render(select(options));
  const trigger = screen.getByRole('combobox');
  fireEvent.click(trigger);
  fireEvent.keyDown(trigger, { key: 'End' });
  rerender(select([]));
  expect(trigger).toBeDisabled();
  rerender(select(options));
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('方向键只移动焦点，回车提交表单值，Escape 不关闭父弹窗', () => {
  const parent = vi.fn();
  const { container } = render(
    <form onKeyDown={parent}>
      <PaperSelect name="book" aria-label="书目" options={options} defaultValue="zhuangzi" />
    </form>,
  );
  const field = screen.getByRole('combobox', { name: '书目' });
  const key = (key: string) => fireEvent.keyDown(field, { key });
  const value = () => new FormData(container.querySelector('form')!).get('book');
  field.focus();
  key('Enter');
  key('ArrowDown');
  expect(field).toHaveAttribute('aria-activedescendant', screen.getByText('论语').id);
  expect(value()).toBe('zhuangzi');
  key('Escape');
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(parent).not.toHaveBeenCalled();
  expect(field).toHaveFocus();
  fireEvent.click(field);
  key('ArrowUp');
  key('Enter');
  expect(value()).toBe('');
  expect(field).toHaveTextContent('全部典籍');
});

it('外点或移走焦点时收起，不改动已选项', () => {
  const change = vi.fn();
  render(<PaperSelect aria-label="篇目" value="lunyu" options={options} onChange={change} />);
  const field = screen.getByRole('combobox', { name: '篇目' });
  fireEvent.click(field);
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('论语');
  fireEvent.pointerDown(document.body);
  expect(field).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(field);
  fireEvent.blur(field);
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(change).not.toHaveBeenCalled();
});
