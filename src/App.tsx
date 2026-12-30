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
  const { loaded, loadSettings } = useSettingsStore();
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
  function close() {
    show(undefined);
  }
  const guard = useRef<(() => Promise<boolean>) | undefined>(undefined);
  async function go(r: Route) {
    if (guard.current && !(await guard.current())) return;
    close();
    set(r);
    enter((n) => n + 1);
    if (main.current) main.current.scrollTop = 0;
    window.scrollTo(0, 0);
  }
  return (
    <Navigation.Provider
      value={{
        go,
        beforeLeave: (fn) => {
          guard.current = fn;
        },
        revision,
        open: (o, d = {}) => {
          edit(d);
          show(o);
        },
      }}
    >
      <div className="app-shell">
        {!['slides', 'present'].includes(route.page) && <TopNav page={route.page} />}
        <main className={'app-main page-' + route.page} ref={main}>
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
