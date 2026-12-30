import { describe, it, expect } from 'vitest';
import { filterPublicBlocks, toPublicProjection, formatWeChatHandoutText } from '../lib/handoutExport';
import type { LinkedBlock, Lesson } from '../types/contracts';
const base: LinkedBlock = {
  id: '1',
  speaker_notes: '讲师私密',
  lesson_id: 'l',
  order_index: 1,
  title: '一起读',
  content: '北冥有鱼',
  layout: 'original',
  subtitle: '',
  bg_theme: 'paper_plain',
  block_type: 'original',
  show_in_handout: true,
  priority: 'must',
  passage_id: 'p',
  note_id: 'n',
  note_content: '私人笔记',
  original: '未公开原文',
  interpretation_content: '私下理解',
  ruby_items: null,
};
const blocks: LinkedBlock[] = [
  base,
  { ...base, id: '2', block_type: ' Reminder ', title: '私人提醒', content: '记得喝水' },
  {
    ...base,
    id: '3',
    block_type: 'life_case',
    show_in_handout: false,
    title: '家事',
    content: '私人案例',
  },
  { ...base, id: '4', priority: 'optional', content: '还有一问' },
  { ...base, id: '5', priority: 'next_time', content: '下次再谈' },
];
describe('公开内容边界', () => {
  it('剔除提醒和隐藏块，不携带关联手记', () => {
    expect(filterPublicBlocks(blocks).map((b) => b.id)).toEqual(['1', '4']);
    const projection = toPublicProjection(blocks);
    expect(projection.map((b) => b.id)).toEqual(['1', '4']);
    expect(projection[0]).toEqual({
      id: '1',
      title: '一起读',
      content: '北冥有鱼',
      layout: 'original',
      subtitle: '',
      bg_theme: 'paper_plain',
      block_type: 'original',
      priority: 'must',
      show_in_handout: true,
      ruby_items: [],
    });
    expect(JSON.stringify(projection)).not.toMatch(/私人|未公开|私下|家事|喝水/);
  });
  it('精简版只保留公开必讲节', () => {
    expect(filterPublicBlocks(blocks, true)).toEqual([base]);
    expect(toPublicProjection(blocks, true).map((b) => b.id)).toEqual(['1']);
  });
  it('微信文本有标题、日期、核心和正文，隐藏内容与标题均不出现', () => {
    const lesson = { title: '逍遥游', lesson_date: '2026-12-30', core_takeaway: '从容' } as Lesson;
    const result = formatWeChatHandoutText(lesson, blocks);
    expect(result).toContain('〔濠上 · 庄子分享讲义〕\n《逍遥游》\n日期：2026-12-30');
    expect(result).toContain('▎今日核心\n从容\n\n▎一起读\n北冥有鱼');
    expect(result).not.toMatch(/私人|家事|下次再谈|喝水|未公开|私下/);
  });
});
