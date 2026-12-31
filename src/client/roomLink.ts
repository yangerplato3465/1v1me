import { isRoomCode } from '../net/protocol';

/** A link to the page at `href` that joins the room `code`. */
export function roomLink(href: string, code: string): string {
  const url = new URL(href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.href;
}

/**
 * The room code in a link made by roomLink, or null, and the address without it: the page
 * reloads after a match, and must not go looking for a room that has closed.
 */
export function readRoomLink(href: string): { code: string | null; rest: string } {
  const url = new URL(href);
  const code = url.searchParams.get('room');
  url.searchParams.delete('room');
  return { code: code && isRoomCode(code) ? code : null, rest: url.href };
}

/** Copies text to the clipboard; false if the browser won't. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // The clipboard API exists only on https and localhost. The old way works on plain http too.
  }
  const focused = document.activeElement;
  const box = document.createElement('textarea');
  box.value = text;
  box.style.cssText = 'position: fixed; opacity: 0;';
  document.body.append(box);
  box.select();
  const copied = document.execCommand('copy');
  box.remove();
  if (focused instanceof HTMLElement) focused.focus();
  return copied;
}
