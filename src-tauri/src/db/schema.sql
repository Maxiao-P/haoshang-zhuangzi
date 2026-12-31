CREATE TABLE IF NOT EXISTS books(
 id TEXT PRIMARY KEY, title TEXT NOT NULL, subtitle TEXT NOT NULL DEFAULT '',
 category TEXT NOT NULL, dynasty TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT '',
 description TEXT NOT NULL DEFAULT '', cover_key TEXT NOT NULL DEFAULT 'default',
 divisions_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(divisions_json)),
 order_index INTEGER NOT NULL, is_builtin INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS chapters(
 id TEXT PRIMARY KEY, book_id TEXT NOT NULL DEFAULT 'zhuangzi' REFERENCES books(id),
 order_index INTEGER NOT NULL, division TEXT NOT NULL, title TEXT NOT NULL,
 UNIQUE(book_id,order_index));
CREATE TABLE IF NOT EXISTS passages(
 id TEXT PRIMARY KEY, chapter_id TEXT NOT NULL REFERENCES chapters, order_index INTEGER NOT NULL,
 section_title TEXT NOT NULL, original TEXT NOT NULL, content_traditional TEXT NOT NULL,
 ruby_json TEXT NOT NULL CHECK(json_valid(ruby_json)), UNIQUE(chapter_id,order_index));
CREATE TABLE IF NOT EXISTS annotations(
 id TEXT PRIMARY KEY, passage_id TEXT NOT NULL REFERENCES passages,
 mark_type TEXT NOT NULL CHECK(mark_type IN ('favorite','unclear','to_share')),
 selected_text TEXT NOT NULL CHECK(length(selected_text)>0), prefix_text TEXT NOT NULL, suffix_text TEXT NOT NULL,
 start_offset INTEGER NOT NULL CHECK(start_offset>=0), end_offset INTEGER NOT NULL CHECK(end_offset>start_offset),
 UNIQUE(passage_id,mark_type,start_offset,end_offset));
CREATE TABLE IF NOT EXISTS reference_sources(
 id TEXT PRIMARY KEY, author TEXT NOT NULL, book_title TEXT NOT NULL, source_type TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reference_entries(
 id TEXT PRIMARY KEY, passage_id TEXT NOT NULL REFERENCES passages, source_id TEXT NOT NULL REFERENCES reference_sources,
 content TEXT NOT NULL, key_points TEXT NOT NULL, page_ref TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS interpretations(
 passage_id TEXT PRIMARY KEY REFERENCES passages, content TEXT NOT NULL, origin_type TEXT NOT NULL,
 change_note TEXT NOT NULL, is_finalized INTEGER NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS interpretation_versions(
 id INTEGER PRIMARY KEY, passage_id TEXT NOT NULL REFERENCES passages, content TEXT NOT NULL,
 origin_type TEXT NOT NULL, change_note TEXT NOT NULL, is_finalized INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notes(
 id TEXT PRIMARY KEY, passage_id TEXT REFERENCES passages ON DELETE SET NULL,
 annotation_id TEXT UNIQUE REFERENCES annotations ON DELETE SET NULL,
 note_type TEXT NOT NULL,title TEXT NOT NULL,content TEXT NOT NULL,tags_json TEXT NOT NULL,
 in_weekly_basket INTEGER NOT NULL, created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lessons(
 id TEXT PRIMARY KEY,title TEXT NOT NULL,core_takeaway TEXT NOT NULL,lesson_date TEXT NOT NULL,
 template TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','preparing','completed')),
 revision INTEGER NOT NULL DEFAULT 1, source TEXT NOT NULL DEFAULT 'user' CHECK(source IN ('user','agent')),
 snapshot_json TEXT,completed_at TEXT, reflection_resonance TEXT NOT NULL DEFAULT '',
 reflection_unclear TEXT NOT NULL DEFAULT '',reflection_next TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lesson_blocks(
 id TEXT PRIMARY KEY,lesson_id TEXT NOT NULL REFERENCES lessons ON DELETE CASCADE,
 order_index INTEGER NOT NULL,block_type TEXT NOT NULL,title TEXT NOT NULL,content TEXT NOT NULL,
 priority TEXT NOT NULL,show_in_handout INTEGER NOT NULL,passage_id TEXT REFERENCES passages,
 note_id TEXT REFERENCES notes ON DELETE SET NULL);
CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL CHECK(json_valid(value)));
CREATE INDEX IF NOT EXISTS block_order ON lesson_blocks(lesson_id,order_index);
CREATE INDEX IF NOT EXISTS note_passage ON notes(passage_id);
CREATE INDEX IF NOT EXISTS entry_passage ON reference_entries(passage_id);
CREATE INDEX IF NOT EXISTS version_passage ON interpretation_versions(passage_id,id);
CREATE TRIGGER IF NOT EXISTS freeze_snapshot BEFORE UPDATE OF snapshot_json,status ON lessons
 WHEN OLD.snapshot_json IS NOT NULL AND (NEW.snapshot_json IS NOT OLD.snapshot_json OR NEW.status!='completed')
 BEGIN SELECT RAISE(ABORT,'已完成的课程快照不可修改'); END;

CREATE TABLE IF NOT EXISTS builtin_references(
 id TEXT PRIMARY KEY, passage_id TEXT NOT NULL REFERENCES passages,
 kind TEXT NOT NULL CHECK(kind IN ('plain','commentary','ancient_note','scholar_translation')),
 source_title TEXT NOT NULL, author TEXT NOT NULL, content TEXT NOT NULL,
 annotations_json TEXT NOT NULL CHECK(json_valid(annotations_json)),
 export_allowed INTEGER NOT NULL DEFAULT 0, ai_allowed INTEGER NOT NULL DEFAULT 0,
 order_index INTEGER NOT NULL,
 CHECK(kind!='scholar_translation' OR (export_allowed=0 AND ai_allowed=0)));
CREATE INDEX IF NOT EXISTS builtin_order ON builtin_references(passage_id,kind,order_index);
CREATE TABLE IF NOT EXISTS external_decks(
 id TEXT PRIMARY KEY, title TEXT NOT NULL, deck_date TEXT NOT NULL,
 file_type TEXT NOT NULL CHECK(file_type IN ('pptx','pdf')),
 stored_rel_path TEXT NOT NULL, sha256 TEXT UNIQUE NOT NULL,
 chapter_id TEXT REFERENCES chapters ON DELETE SET NULL, summary TEXT NOT NULL DEFAULT '',
 reflection_resonance TEXT NOT NULL DEFAULT '', reflection_unclear TEXT NOT NULL DEFAULT '',
 reflection_next TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TRIGGER IF NOT EXISTS trg_lessons_no_delete_completed BEFORE DELETE ON lessons
 WHEN OLD.status = 'completed' BEGIN SELECT RAISE(ABORT, '已归档课程快照不可直接删除'); END;
CREATE TABLE IF NOT EXISTS app_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
