export async function copyText(text: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Some WebViews expose the API but reject writes.
    }
  }
  const previous = document.activeElement;
  const field = document.createElement('textarea');
  field.readOnly = true;
  field.style.cssText = 'position:fixed;top:0;left:-9999px';
  field.value = text;
  document.body.append(field);
  try {
    field.select();
    return document.execCommand?.('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  }
}
