import { useLayoutEffect, useRef, useState } from 'react';
import type { SlideLayout, BackgroundTheme, PublicBlock, LinkedBlock } from '../../types/contracts';
import { slideBgArt } from '../../assets/art/manifest';
import { RubyPassageText } from '../../components/RubyPassageText';
export const layouts: Record<SlideLayout, string> = {
  cover: '卷首封面',
  original: '原文共读',
  plain: '白话讲解',
  quote: '一句金句',
  story: '故事案例',
  compare: '对照思考',
  question: '讨论提问',
  summary: '收卷总结',
};
export const imprint = '经典共读';
export const slideFooter = (layout: SlideLayout) => '濠 上　 ·　 ' + layouts[layout];

export function slideType(layout: SlideLayout) {
  const accent = layout === 'quote' || layout === 'question';
  const [size, leading] = {
    cover: [2.85, 1.78],
    original: [4.15, 1.86],
    plain: [3.55, 1.78],
    quote: [5.1, 1.62],
    story: [3.33, 1.85],
    compare: [3.33, 1.78],
    question: [5.45, 1.55],
    summary: [4.15, 1.78],
  }[layout];
  return {
    centered: accent || layout === 'summary',
    title: {
      size: accent ? 3 : layout === 'cover' ? 6.15 : 4.65,
      leading: 1.42,
      color: accent ? '96623E' : '22463D',
    },
    subtitle: { size: 2.45, leading: 1.58, color: '895538' },
    content: {
      size, leading,
      color: layout === 'cover' ? '645545' : layout === 'question' ? '254B40' : '272A26',
    },
  };
}
export const themes: Record<BackgroundTheme, string> = {
  paper_plain: '月白宣纸',
  distant_hills: '远岫留白',
  pine_branch: '松枝入画',
  ink_fish: '水纹双鱼',
};
export function halves(text: string) {
  const split = text.includes('---') ? '---' : '\n';
  const [first, ...rest] = text.split(split);
  return [first.trim(), rest.join(split).trim()];
}
type Slide = PublicBlock | LinkedBlock;
type Field = 'title' | 'subtitle' | 'content';
const names = { title: '标题', subtitle: '副标题', content: '正文' };
function Text({
  block,
  field,
  change,
  ruby,
}: {
  block: Slide;
  field: Field;
  change?: (s: string) => void;
  ruby: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [editing, set] = useState(false);
  const value = block[field] || '';
  const { size, leading, color } = slideType(block.layout)[field];
  const style = { fontSize: size + 'em', lineHeight: leading, color: '#' + color };
  const special =
    field === 'content' &&
    (block.layout === 'compare' ||
      (block.layout === 'original' && ruby && !!block.ruby_items?.length));
  const rich = special && !editing && !!value;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if ((el.innerText ?? el.textContent) !== value) el.textContent = value;
    if (editing && el !== document.activeElement) el.focus();
  }, [value, rich, editing]);
  if (!value && !change) return null;
  if (rich)
    return (
      <div
        key="reading"
        className="slide-content"
        style={style}
        role={change ? 'textbox' : undefined}
        aria-label={change ? names[field] : undefined}
        tabIndex={change ? 0 : undefined}
        onFocus={() => {
          if (change) set(true);
        }}
        onClick={() => {
          if (change) set(true);
        }}
      >
        {block.layout === 'compare' ? (
          <div className="twins">
            {halves(value).map((s, i) => (
              <div key={i}>{s}</div>
            ))}
          </div>
        ) : (
          <RubyPassageText
            passive
            traditional={false}
            showRuby
            passage={{ original: value, ruby_items: block.ruby_items ?? [] }}
          />
        )}
      </div>
    );
  return (
    <div
      key="text"
      style={style}
      ref={ref}
      className={'slide-' + field}
      role={change ? 'textbox' : undefined}
      aria-label={change ? names[field] : undefined}
      contentEditable={change ? 'plaintext-only' : false}
      suppressContentEditableWarning
      onFocus={() => {
        if (change) set(true);
      }}
      onBlur={() => set(false)}
      onInput={(e) => change?.(e.currentTarget.innerText ?? e.currentTarget.textContent ?? '')}
    />
  );
}
export function SlideRenderer({
  block,
  pageIndex,
  editable = false,
  onChange,
  scale = 1,
  showRuby = true,
}: {
  block: Slide;
  pageIndex?: number;
  editable?: boolean;
  scale?: number;
  showRuby?: boolean;
  onChange?: (patch: Partial<Pick<Slide, Field>>) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const previous = useRef(pageIndex);
  useLayoutEffect(() => {
    const slide = body.current!.parentElement!;
    const from = previous.current;
    previous.current = pageIndex;
    if (from === undefined || pageIndex === undefined || from === pageIndex) return;
    slide.dataset.turn = pageIndex > from ? 'forward' : 'back';
    if (!slide.animate) return;
    const style = getComputedStyle(slide);
    const interrupted = slide.getAnimations().some((a) => a.playState === 'running');
    const opacity = interrupted ? style.opacity : '.74';
    const transform = interrupted ? style.transform : `translateX(${pageIndex > from ? .7 : -.7}%)`;
    for (const animation of slide.getAnimations()) animation.cancel();
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    slide.animate(
      [{ opacity, transform }, { opacity: 1, transform: 'none' }],
      { duration: parseFloat(style.getPropertyValue('--dur-enter')), easing: 'ease-out' },
    );
  }, [pageIndex]);
  useLayoutEffect(() => {
    const el = body.current!;
    const fit = () => {
      if (!el.clientHeight) return;
      el.style.fontSize = scale + 'cqw';
      const overflow = () => {
        const bottom = el.getBoundingClientRect().bottom;
        return Array.from(el.children).some(
          (field) =>
            field.getBoundingClientRect().bottom > bottom + 0.5 ||
            field.scrollWidth > field.clientWidth + 1,
        );
      };
      if (!overflow()) return;
      // Bound layout reads even on very long pages. Keep the largest fitting size.
      let low = 0,
        high = scale;
      for (let i = 0; i < 8; i++) {
        const mid = (low + high) / 2;
        el.style.fontSize = mid + 'cqw';
        if (overflow()) high = mid;
        else low = mid;
      }
      el.style.fontSize = Math.max(low, 0.04) + 'cqw';
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    for (const field of el.children) observer.observe(field);
    document.fonts?.addEventListener('loadingdone', fit);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener('loadingdone', fit);
    };
  }, [block, scale, showRuby, editable, pageIndex]);
  return (
    <div
      data-turn={pageIndex === undefined ? undefined : 'first'}
      className={'slide ' + block.layout}
      style={{ backgroundImage: 'url(' + slideBgArt(block.bg_theme) + ')' }}
    >
      <div className="imprint">
        <i>濠</i> {imprint}
      </div>
      <div ref={body} className="slide-body" style={{ fontSize: scale + 'cqw' }}>
        {(['title', 'subtitle', 'content'] as const).map((field) => (
          <Text
            key={block.id + field}
            field={field}
            block={block}
            ruby={showRuby}
            change={editable && onChange ? (v) => onChange({ [field]: v }) : undefined}
          />
        ))}
      </div>
      <div className="slide-foot">{slideFooter(block.layout)}</div>
    </div>
  );
}

export function longPageParts({ layout, content }: Pick<Slide, 'layout' | 'content'>) {
  const limit = {
    cover: 60,
    original: 140,
    plain: 160,
    quote: 90,
    story: 180,
    compare: 140,
    question: 100,
    summary: 140,
  }[layout];
  const chars = Array.from(content);
  if (chars.length <= limit && content.split('\n').length <= 7) return;
  const mid = Math.ceil(chars.length / 2);
  let cut = mid,
    score = Infinity;
  chars.forEach((char, i) => {
    const distance = Math.abs(i + 1 - mid);
    if (distance > chars.length * 0.28 || !/[。！？；.!?\n]/.test(char)) return;
    const cost = distance + (char === '\n' ? 0 : chars.length * 0.1);
    if (cost < score) {
      cut = i + 1;
      score = cost;
    }
  });
  return [chars.slice(0, cut).join(''), chars.slice(cut).join('')];
}
