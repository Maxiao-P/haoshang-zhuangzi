import { flushAllPendingSaves } from './lib/saveCoordinator';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { toast, fail } from './lib/ui';
import { ART } from './assets/art/manifest';
import { useState, useEffect, useRef } from 'react';
import { Navigation, type Route, type Overlay, type Draft } from './lib/ui';
import { isTauriRuntime } from './lib/tauriApi';
import { useSettingsStore } from './stores/useSettingsStore';
import { useUpdateStore } from './stores/useUpdateStore';
import { TopNav } from './components/TopNav';
import { ToastStack } from './components/ToastStack';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { QuickNoteModal } from './components/QuickNoteModal';
import { ReadingSettingsDrawer } from './components/ReadingSettingsDrawer';
import { SettingsModal } from './features/settings/SettingsModal';
import { HomeView } from './features/home/HomeView';
import { BookshelfView } from './features/shelf/BookshelfView';
import { ReaderView } from './features/reader/ReaderView';
import { NotesView } from './features/notes/NotesView';
import { TranslateStudio } from './features/studio/TranslateStudio';
import { LectureHallView } from './features/lecture/LectureHallView';
import { SlideStudioView } from './features/lecture/SlideStudioView';
import { PresenterView } from './features/lecture/PresenterView';
function View({ route: r }: { route: Route }) {
  switch (r.page) {
    case 'home':
      return <HomeView />;
    case 'shelf':
      return <BookshelfView />;
    case 'reader':
      return <ReaderView chapter={r.chapter} id={r.id} />;
    case 'notes':
      return <NotesView id={r.id} />;
    case 'lesson':
      return <LectureHallView route={r} />;
    case 'slides':
      return <SlideStudioView lessonId={r.id!} />;
    case 'studio':
      return <TranslateStudio passageId={r.id!} quote={r.quote} focus={r.focus} />;
    case 'present':
      return <PresenterView lessonId={r.id!} />;
  }
}
export function App() {
  const [route, set] = useState<Route>({ page: 'home' }),
    [modal, show] = useState<Overlay>(),
    [draft, edit] = useState<Draft>({}),
    [revision, tick] = useState(0),
    [visit, enter] = useState(0);
  const main = useRef<HTMLElement>(null);
  const loaded = useSettingsStore((s) => s.loaded);
  const loadSettings = useSettingsStore((s) => s.loadSettings);
  const { loadVersion, checkUpdate } = useUpdateStore();
  useEffect(() => {
    void loadSettings();
    if (!isTauriRuntime()) return;
    void loadVersion();
    const timer = window.setTimeout(() => {
      void checkUpdate(true);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [loadSettings, loadVersion, checkUpdate]);
  useEffect(() => {
    const unload = () => {
      void flushAllPendingSaves().catch(fail);
    };
    window.addEventListener('beforeunload', unload);
    let active = true;
    const off = isTauriRuntime()
      ? getCurrentWindow().onCloseRequested(async (event) => {
          if (!active) {
            event.preventDefault();
            return;
          }
          try {
            await flushAllPendingSaves();
            if (guard.current && !(await guard.current())) event.preventDefault();
          } catch (e) {
            event.preventDefault();
            fail(e);
          }
        })
      : undefined;
    return () => {
      active = false;
      window.removeEventListener('beforeunload', unload);
      void off?.then((fn) => fn()).catch(fail);
    };
  }, []);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.isComposing || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        if (e.repeat) return;
        if (modal === 'quick') {
          if (document.querySelectorAll('[role=dialog]').length === 1)
            document
              .querySelector<HTMLButtonElement>('.modal-panel .note-form button[type=submit]')
              ?.click();
          return;
        }
        if (['studio', 'slides'].includes(route.page))
          void flushAllPendingSaves()
            .then(() => toast(route.page === 'studio' ? '白话与要点已保存' : '已保存'))
            .catch(fail);
      }
      if (key === 'k') {
        e.preventDefault();
        if (!document.querySelector('[role=dialog]')) {
          navigation.current++;
          show('search');
        }
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [modal, route.page]);
  function close() {
    show(undefined);
  }
  const guard = useRef<(() => Promise<boolean>) | undefined>(undefined);
  const navigation = useRef(0);
  async function go(r: Route) {
    const request = ++navigation.current;
    if (route.page === 'reader' && r.page === 'reader') {
      close();
      if (r.chapter || r.id) set(r);
      return;
    }
    if (guard.current && !(await guard.current())) return;
    if (request !== navigation.current) return;
    close();
    set(r);
    // Keep the desk layout and chapter index while changing the keyed passage editor.
    if (route.page !== 'studio' || r.page !== 'studio') enter((n) => n + 1);
    if (main.current) main.current.scrollTop = 0;
    window.scrollTo(0, 0);
  }
  const fullWindow = route.page === 'slides' || route.page === 'present';
  return (
    <Navigation.Provider
      value={{
        go,
        beforeLeave: (fn) => {
          guard.current = fn;
        },
        revision,
        open: (o, d = {}) => {
          navigation.current++;
          edit(d);
          show(o);
        },
      }}
    >
      <div className="app-shell">
        {!fullWindow && <TopNav page={route.page} />}
        <main key={fullWindow ? 'workspace' : 'study'} className={'app-main page-' + route.page} ref={main}>
          <img className="study-hills" src={ART.slideHills} alt="" />
          {loaded && <View key={visit} route={route} />}
        </main>
      </div>
      {modal === 'quick' && (
        <QuickNoteModal
          draft={draft}
          close={close}
          saved={() => {
            tick((n) => n + 1);
            close();
          }}
        />
      )}
      {modal === 'reading' && <ReadingSettingsDrawer close={close} />}
      {modal === 'settings' && <SettingsModal close={close} />}
      {modal === 'search' && <GlobalSearchModal close={close} />}
      <ToastStack />
    </Navigation.Provider>
  );
}
