/** Tauri 2 invoke(command, args). Top-level keys are camelCase; nested values are snake_case.
 * Command errors reject with a string. All timestamps are UTC RFC3339, lesson_date is local YYYY-MM-DD.
 * Update via upsert with a complete record; update_lesson, update_external_deck and update_app_settings are patches.
 */
export type Id = string
export type Ruby = {term:string; pinyin:string; gloss:string}
export type Book = {
 id:Id; title:string; subtitle:string; category:string; dynasty:string; author:string; description:string
 cover_key:string; divisions:string[]; order_index:number; is_builtin:boolean; enabled:boolean
 chapter_count:number; passage_count:number; interpretation_count:number; note_count:number
}
export type BookPosition = {chapter_id:Id; passage_id:Id|null}
export type Chapter = {book_id:Id; book_title:string; id:Id; order_index:number; title:string; division:string; passage_count:number; interpretation_count:number; annotation_count:number; note_count?:number}
export type Anchor = {selected_text:string; prefix_text:string; suffix_text:string; start_offset:number; end_offset:number} // JS UTF-16 [start,end)
export type Annotation = Anchor & {id:Id; passage_id:Id; mark_type:'favorite'|'unclear'|'to_share'}
export type Resolution = {status:'exact'|'recovered'|'needs_confirmation';start_offset:number|null;end_offset:number|null}
export type Interpretation = {passage_id:Id; content:string; origin_type:string; change_note:string; is_finalized:boolean; updated_at:string}
export type Version = Omit<Interpretation,'updated_at'> & {id:number;created_at:string}
export type PassageSummary = {id:Id; chapter_id:Id; order_index:number; original:string; section_title:string}
export type BuiltinAnnotation = {term:string;text:string}
export type BuiltinReference = {id:Id;passage_id:Id;kind:'plain'|'commentary'|'ancient_note'|'scholar_translation';source_title:string;author:string;content:string;annotations:BuiltinAnnotation[];export_allowed:boolean;ai_allowed:boolean;order_index:number}
export type Passage = PassageSummary & {builtin_plain:string;builtin_annotations:BuiltinAnnotation[];content_traditional:string; ruby_items:Ruby[]; annotations:(Annotation & {resolution:Resolution})[]; interpretation:Interpretation|null; reference_count:number; note_count:number}
export type Source = {id:Id; author:string; book_title:string; source_type:string}
export type Entry = {id:Id; passage_id:Id; source_id:Id; content:string; key_points:string; page_ref:string}
export type Reference = Entry & Omit<Source,'id'>
export type Note = {book_id?:Id|null; book_title?:string|null; chapter_id?:Id|null; chapter_title?:string|null; passage_order_index?:number|null; section_title?:string|null; id:Id; passage_id:Id|null; annotation_id:Id|null; note_type:string; title:string; content:string; tags:string[]; in_weekly_basket:boolean; created_at:string; updated_at:string}
export type Lesson = {revision?:number; source?:'user'|'agent'; id:Id; title:string; core_takeaway:string; template:'fable'|'quote'|'life_topic'|'blank'; lesson_date:string; status:'draft'|'preparing'|'completed'; created_at:string;updated_at:string;completed_at:string|null;reflection_resonance:string;reflection_unclear:string;reflection_next:string}
export type ExternalDeck = {id:Id;title:string;deck_date:string;file_type:'pptx'|'pdf';stored_rel_path:string;sha256:string;chapter_id:Id|null;summary:string;reflection_resonance:string;reflection_unclear:string;reflection_next:string;created_at:string;updated_at:string}
export type SlideLayout = 'cover'|'original'|'plain'|'quote'|'story'|'compare'|'question'|'summary'
export type BackgroundTheme = 'paper_plain'|'distant_hills'|'pine_branch'|'ink_fish'
export type Block = {layout:SlideLayout;subtitle:string;bg_theme:BackgroundTheme;speaker_notes:string;id:Id;lesson_id:Id;order_index:number;block_type:string;title:string;content:string;priority:'must'|'optional'|'next_time';show_in_handout:boolean;passage_id:Id|null;note_id:Id|null}
export type LinkedBlock = Block & {original:string|null;ruby_items:Ruby[]|null;interpretation_content:string|null;note_content:string|null}
export type LessonDetail = {lesson:Lesson & {snapshot_json:string|null};blocks:LinkedBlock[]}
export type Home = {books:Book[];last_book:Book;last_chapter:Chapter;last_passage:PassageSummary;current_lesson:LessonDetail['lesson']|null;last_lesson_carryover:{lesson_id:Id;title:string;blocks:LinkedBlock[];reflection_next:string}|null;recent_notes:Note[];basket_count:number}
export type Studio = {builtin_references:BuiltinReference[];passage:Passage;interpretation:Interpretation|null;reference_sources:Source[];reference_entries:Reference[];versions:Version[];notes:Note[]}
export type Search = {passages:(Omit<PassageSummary,'order_index'> & {chapter_title:string;book_id:Id;book_title:string})[];interpretations:Interpretation[];notes:Note[];lessons:Omit<Lesson,'template'|'created_at'|'updated_at'|'completed_at'>[]}
export type PublicBlock = Pick<Block,'layout'|'subtitle'|'bg_theme'|'id'|'block_type'|'title'|'content'|'priority'|'show_in_handout'> & {ruby_items:Ruby[]}
export type LivePresentationState = {is_masked:boolean;lesson_id:Id|null;lesson_title:string;core_takeaway:string;current_index:number;compact_20min:boolean;show_ruby:boolean;theme:string;font_scale:number;visible_blocks:PublicBlock[]}
export const slideEvent = 'lesson:sync-slide' // listen first, then invoke get_live_presentation_state; index is zero-based.
export type Settings = {last_book_id?:Id;book_positions?:Record<Id,BookPosition>;last_chapter_id:Id;last_passage_id:Id|null;theme:string;font_size:string;font_family:string;line_height:string;show_ruby:boolean;traditional:boolean;ai_base_url:string;ai_model:string;ai_key_configured:boolean}
export type AIAction = 'explain_terms'|'compare_references'|'check_omissions'|'polish_oral'|'audience_questions'|'summarize_handout'
export type AIResult = {ok:boolean;code:string;message:string;content:string}
export type UpdateCheckResult = {status:'available'|'up_to_date'|'offline'|'error';current_version:string;latest_version:string|null;date:string|null;notes:string|null;message:string}
export type UpdateProgress = {stage:'downloading'|'installing';downloaded:number;total:number|null;percent:number|null}
export const updateProgressEvent = 'update:progress'
type Input<T,K extends keyof T> = Omit<T,K> & Partial<Pick<T,K>>
type ById = {id:Id}
type ByLesson = {lessonId:Id}
type ByPassage = {passageId:Id}
type Call<A,R=null> = {args:A;result:R}
type Read<R> = Call<Record<string,never>,R>
export type LessonPreview = Lesson & {revision:number;source:'user'|'agent';block_count:number;cover_block:Block|null}
export type AgentBridgeScopes = {read_canon_and_templates:boolean;read_basket:boolean;read_my_interpretations:boolean;read_my_notes:boolean;write_new_drafts:boolean;update_existing_drafts:boolean}
export type AgentBridgeStatus = {enabled:boolean;running:boolean;port:number|null;base_url:string|null;token:string|null;scopes:AgentBridgeScopes;recent_logs:{timestamp:string;method:string;path:string;status:number;summary:string}[];discovery_path:string}
export type ExportSkillResult = {path:string;prompt_snippet:string}
export type AuditedPublicLesson = {title:string;share_date:string;goal:string;blocks:PublicBlock[];hidden_count:number;blocked_matches:{block_index:number;title:string;source:string;fragment:string}[]}
export const lessonChangedEvent = 'lesson:changed'
export type LessonChanged = {action:'created'|'updated'|'archived';lessonId:Id;source:'user'|'agent';title:string}
export interface Commands {
 update_reading_position:Call<{chapterId:Id;passageId?:Id|null}>
 list_lessons_with_preview:Read<LessonPreview[]>
 archive_lesson_with_reflection:Call<ByLesson & {resonance?:string|null;unclear?:string|null;nextPlan?:string|null},LessonDetail>
 get_audited_handout:Call<ByLesson,AuditedPublicLesson>
 get_agent_bridge_status:Read<AgentBridgeStatus>
 configure_agent_bridge:Call<{enabled:boolean;scopes:AgentBridgeScopes;rotateToken?:boolean},AgentBridgeStatus>
 export_agent_skill_file:Call<{targetDir?:string},ExportSkillResult>
 get_home_summary:Read<Home>
 list_books:Read<Book[]>
 list_chapters:Call<{bookId?:Id},Chapter[]>
 get_chapter_detail:Call<{chapterId:Id},{chapter:Chapter;passages:Passage[]}>
 update_passage_section_title:Call<ByPassage & {sectionTitle:string}>
 upsert_annotation:Call<{input:Input<Annotation,'id'|'prefix_text'|'suffix_text'>},Annotation>
 delete_annotation:Call<ById>
 get_passage_studio:Call<ByPassage,Studio>
 create_reference_source:Call<{author:string;bookTitle:string;sourceType:string},Source>
 upsert_reference_entry:Call<{input:Input<Entry,'id'|'key_points'|'page_ref'>},Reference>
 delete_reference_entry:Call<ById>
 update_reference_key_points:Call<{entryId:Id;keyPoints:string}>
 save_interpretation:Call<ByPassage & {content:string;originType:string;changeNote:string;isFinalized:boolean},Interpretation>
 list_notes:Call<{filter?:{book_id?:Id;passage_id?:Id;note_type?:string;in_weekly_basket?:boolean;query?:string;tag?:string}},Note[]>
 upsert_note:Call<{input:Input<Omit<Note,'book_id'|'book_title'|'chapter_id'|'chapter_title'|'passage_order_index'|'section_title'|'annotation_id'|'created_at'|'updated_at'>,'id'|'passage_id'|'title'|'tags'|'in_weekly_basket'>},Note>
 delete_note:Call<ById>
 toggle_note_basket:Call<ById & {inWeeklyBasket:boolean}>
 global_search:Call<{query:string;bookId?:Id},Search>
 list_lessons:Read<Lesson[]>
 get_lesson_detail:Call<ByLesson,LessonDetail>
 create_lesson:Call<{input:{title:string;template:Lesson['template'];lesson_date?:string;core_takeaway?:string;include_carryover?:boolean}},LessonDetail>
 update_lesson:Call<{input:ById & {title?:string;core_takeaway?:string;lesson_date?:string;status?:'draft'|'preparing'}},LessonDetail>
 duplicate_lesson:Call<ByLesson & {newTitle?:string},LessonDetail>
 list_external_decks:Read<ExternalDeck[]>
 import_external_deck_bytes:Call<{fileName:string;bytesBase64:string;title:string;deckDate?:string;chapterId?:Id;summary?:string},ExternalDeck>
 // Omit chapterId to preserve the link, pass an empty string to detach.
 update_external_deck:Call<ById & {title?:string;deckDate?:string;chapterId?:Id;summary?:string},ExternalDeck>
 save_external_deck_reflection:Call<ById & {resonance:string;unclear:string;nextPlan:string},ExternalDeck>
 delete_external_deck:Call<ById>
 open_external_deck_file:Call<ById>
 // Raw base64, without a data URL prefix. Optional single folder under 濠上课件.
 save_exported_file:Call<{lessonId?:Id;compact20min?:boolean;subdir?:string;filename:string;bytesBase64:string},string>
 open_file_in_default_app:Call<{path:string}>
 delete_lesson:Call<ById>
 upsert_lesson_block:Call<{input:Input<Block,'layout'|'subtitle'|'bg_theme'|'speaker_notes'|'id'|'title'|'order_index'|'passage_id'|'note_id'>},Block>
 delete_lesson_block:Call<ById>
 reorder_lesson_blocks:Call<ByLesson & {blockIds:Id[]}>
 complete_lesson_with_snapshot:Call<ByLesson,LessonDetail>
 save_lesson_reflection:Call<ByLesson & {resonance:string;unclear:string;nextPlan:string}>
 open_audience_window:Read<null>
 close_audience_window:Read<null>
 arrange_meeting_split:Read<null>
 sync_live_presentation:Call<{state:LivePresentationState}>
 get_live_presentation_state:Read<LivePresentationState>
 get_app_settings:Read<Settings>
 update_app_settings:Call<{patch:Partial<Omit<Settings,'ai_key_configured'|'last_book_id'|'book_positions'>> & {ai_api_key?:string}},Settings>
 export_full_archive_zip:Call<{targetPath?:string},string>
 open_folder_in_explorer:Call<{path:string}>
 invoke_ai_assistant:Call<{request:{action:AIAction;content:string;context?:string}},AIResult>
 test_ai_connection:Call<{baseUrl:string;apiKey:string;model:string},AIResult>
 get_app_version:Read<string>
 check_app_update:Read<UpdateCheckResult>
 install_app_update_and_restart:Read<null>
}
export type Args<K extends keyof Commands> = Commands[K]['args']
export type ResponseOf<K extends keyof Commands> = Commands[K]['result']
