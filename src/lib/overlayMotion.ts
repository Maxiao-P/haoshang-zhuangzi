// React unmounts the real portal immediately. Only a non-interactive visual
// copy survives the exit, so shortcuts and focus never wait for a timer.
const exits = new Map<string, HTMLElement>();

function pose(node: HTMLElement) {
  const { opacity, transform } = getComputedStyle(node);
  return { opacity, transform };
}

export function overlayMotion(root: HTMLElement, key: string, panel?: HTMLElement) {
  const old = exits.get(key);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (old) {
    const resume = (node: HTMLElement, from: HTMLElement) => {
      const start = pose(from);
      node.style.transition = 'none';
      node.animate([start, { opacity: 1, transform: 'none' }], {
        duration: 160, easing: 'ease-out',
      });
    };
    if (!reduced) {
      resume(root, old);
      if (panel) resume(panel, old.firstElementChild as HTMLElement);
    }
    old.remove();
    exits.delete(key);
  }
  if (reduced || !root.animate) return;
  return () => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const start = pose(root);
    if (Number(start.opacity) === 0) return;
    const copy = root.cloneNode(true) as HTMLElement;
    copy.inert = true;
    copy.setAttribute('aria-hidden', 'true');
    copy.style.pointerEvents = 'none';
    copy.style.transition = 'none';
    copy.removeAttribute('id');
    copy.removeAttribute('role');
    for (const el of copy.querySelectorAll('[id], [role="dialog"]')) {
      el.removeAttribute('id');
      if (el.getAttribute('role') === 'dialog') el.removeAttribute('role');
    }
    for (const field of copy.querySelectorAll<HTMLInputElement>('input[type=password]')) {
      field.removeAttribute('value');
      field.value = '';
    }
    const timing = { duration: 140, easing: 'ease-out', fill: 'both' } as const;
    const front = panel ? copy.firstElementChild as HTMLElement : copy;
    front.style.transition = 'none';
    const transform = !panel ? 'scale(.98)' : panel.matches('.drawer-panel')
      ? 'translateX(100%)' : 'scale(.96) translateY(8px)';
    const initial = panel ? pose(panel) : start;
    exits.get(key)?.remove();
    exits.set(key, copy);
    document.body.append(copy);
    front.scrollTop = (panel ?? root).scrollTop;
    if (panel) copy.animate([start, { opacity: 0 }], timing);
    const exit = front.animate([initial, { opacity: 0, transform }], timing);
    exit.onfinish = exit.oncancel = () => {
      if (exits.get(key) === copy) exits.delete(key);
      copy.remove();
    };
  };
}
