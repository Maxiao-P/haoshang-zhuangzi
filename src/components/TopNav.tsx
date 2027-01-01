import { useLayoutEffect, useRef } from 'react';
import { Search, PenLine, Settings } from 'lucide-react';
import { pages, useNav, B, type Page } from '../lib/ui';
import { useUpdateStore } from '../stores/useUpdateStore';
import haoliangFish from '../assets/art/haoliang-fish.png';
export function TopNav({ page }: { page: Page }) {
  const { go, open } = useNav();
  const previousPage = useRef(page);
  const links = useRef<HTMLElement>(null);
  const selected = page === 'studio' ? 'reader' : page === 'present' ? 'lesson' : page;
  useLayoutEffect(() => {
    const nav = links.current!;
    const active = nav.querySelector<HTMLElement>('.active');
    const line = nav.querySelector<HTMLElement>('.nav-ink')!;
    if (!active) return;
    let disposed = false;
    function measure() {
      if (disposed) return;
      const box = active!.getBoundingClientRect();
      const parent = nav.getBoundingClientRect();
      line.style.bottom = parent.bottom - box.bottom + 'px';
      line.style.transform = `translateX(${box.left - parent.left}px) scaleX(${box.width / 100})`;
    }
    void document.fonts?.ready.then(measure);
    if (previousPage.current !== page) line.dataset.ready = 'true';
    previousPage.current = page;
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(nav);
    nav.querySelectorAll('button').forEach((button) => observer?.observe(button));
    window.addEventListener('resize', measure);
    return () => {
      disposed = true;
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [page]);
  const hasUpdate = useUpdateStore((s) => s.result?.status === 'available');
  return (
    <header className="top-nav">
      <button className="brand-mark" onClick={() => go({ page: 'home' })}>
        <img className="emblem" src={haoliangFish} alt="" draggable={false} />
        <span className="brand-name">濠上</span>
      </button>
      <nav aria-label="书房导航" ref={links} className="nav-links">
        {(Object.keys(pages) as (keyof typeof pages)[]).map((p) => (
          <button
            key={p}
            aria-current={p === selected ? 'page' : undefined}
            className={'nav-item' + (p === selected ? ' active' : '')}
            onClick={() => go({ page: p })}
          >
            <span>{pages[p]}</span>
          </button>
        ))}
        <span className="nav-ink" aria-hidden="true" />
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
