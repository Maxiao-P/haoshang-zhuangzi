import { Search, PenLine, Settings } from 'lucide-react';
import { pages, useNav, B, type Page } from '../lib/ui';
import { useUpdateStore } from '../stores/useUpdateStore';
import { InkFishEmblem } from './InkFishEmblem';
export function TopNav({ page }: { page: Page }) {
  const { go, open } = useNav();
  const hasUpdate = useUpdateStore((s) => s.result?.status === 'available');
  return (
    <header className="top-nav">
      <button className="brand-mark" onClick={() => go({ page: 'home' })}>
        <InkFishEmblem />
        <span className="brand-name">濠上</span>
      </button>
      <nav className="nav-links">
        {(Object.keys(pages) as (keyof typeof pages)[]).map((p) => (
          <button
            key={p}
            className={
              'nav-item ' +
              (p === (page === 'studio' ? 'reader' : page === 'present' ? 'lesson' : page)
                ? 'active'
                : '')
            }
            onClick={() => go({ page: p })}
          >
            {pages[p]}
          </button>
        ))}
      </nav>
      <div className="nav-actions">
        <B icon={Search} onClick={() => open('search')}>
          搜索
        </B>
        <B icon={PenLine} onClick={() => open('quick')}>
          随手记
        </B>
        <B onClick={() => open('reading')}>Aa 阅读</B>
        <B icon={Settings} onClick={() => open('settings')}>
          设置
          {hasUpdate && <span className="update-dot" aria-label="有新版本可更新" />}
        </B>
      </div>
    </header>
  );
}
