import { expect, it } from 'vitest';
import { formatError } from '../lib/tauriApi';

it('保留可操作的中文提示，常见系统错误给出下一步', () => {
  expect(formatError(new Error('本次写入失败'))).toBe('本次写入失败');
  expect(formatError('请先保存课件')).toBe('请先保存课件');
  expect(formatError(new Error('Failed to fetch'))).toContain('检查网络');
  expect(formatError('EACCES: D:/私人文件')).toContain('文件夹权限');
  expect(formatError('ENOSPC')).toContain('腾出');
  expect(formatError('Clipboard write denied')).toContain('剪贴板权限');
  for (const err of [null, {}, ' ', new Error('TypeError')])
    expect(formatError(err)).toBe('操作未能完成，请稍后重试。');
});
