import { callCommand } from '../../lib/tauriApi';
import type { Block, LessonDetail, Args } from '../../types/contracts';
export function fields(b: Block): Block {
  const {
    layout,
    subtitle,
    bg_theme,
    speaker_notes,
    id,
    lesson_id,
    order_index,
    block_type,
    title,
    content,
    priority,
    show_in_handout,
    passage_id,
    note_id,
  } = b;
  return {
    layout,
    subtitle,
    bg_theme,
    speaker_notes,
    id,
    lesson_id,
    order_index,
    block_type,
    title,
    content,
    priority,
    show_in_handout: block_type !== 'reminder' && show_in_handout,
    passage_id,
    note_id,
  };
}
export async function createLesson(
  input: Args<'create_lesson'>['input'],
  nextPlan?: string,
  older?: LessonDetail,
) {
  const result = await callCommand('create_lesson', { input });
  for (const b of result.blocks) {
    if (b.block_type === 'life_case' && b.priority === 'must' && b.show_in_handout)
      await callCommand('upsert_lesson_block', { input: { ...fields(b), show_in_handout: false } });
  }
  if (older) {
    const notes = new Set((await callCommand('list_notes')).map((n) => n.id));
    for (const b of older.blocks.filter((b) => b.priority === 'next_time')) {
      await callCommand('upsert_lesson_block', {
        input: {
          ...fields(b),
          id: undefined,
          order_index: undefined,
          lesson_id: result.lesson.id,
          note_id: b.note_id && notes.has(b.note_id) ? b.note_id : null,
          priority: 'optional',
        },
      });
    }
  }
  if (nextPlan?.trim()) {
    await callCommand('upsert_lesson_block', {
      input: {
        lesson_id: result.lesson.id,
        block_type: 'reminder',
        title: '下次想接着讲什么',
        content: nextPlan,
        priority: 'optional',
        show_in_handout: false,
      },
    });
  }
  return result.lesson.id;
}
