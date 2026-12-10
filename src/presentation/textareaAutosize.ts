import { measureTextWidth } from '../domain/nodeSizing';

export interface AutosizeTextareaOptions {
  value?: string;
  focusAndSelect?: boolean;
  growWidth?: boolean;
}

/**
 * Svelte action providing JS fallback sizing for `<textarea>` elements when
 * CSS `field-sizing: content` is unsupported by the host browser/WebView.
 */
export function autosizeTextarea(
  node: HTMLTextAreaElement,
  options?: AutosizeTextareaOptions,
) {
  const supportsFieldSizing =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('field-sizing', 'content');

  let growWidth = Boolean(options?.growWidth);

  function syncSize() {
    if (supportsFieldSizing) return;
    if (growWidth) {
      const fontSize =
        typeof getComputedStyle === 'function'
          ? parseFloat(getComputedStyle(node).fontSize) || 13
          : 13;
      const lines = (node.value || '').split(/\r?\n/);
      let maxW = 0;
      for (const line of lines) {
        maxW = Math.max(maxW, measureTextWidth(line, fontSize, 600));
      }
      node.style.width = `${Math.ceil(maxW + 28)}px`;
    }
    node.style.height = 'auto';
    const borderH = node.offsetHeight - node.clientHeight;
    node.style.height = `${node.scrollHeight + borderH}px`;
  }

  const onInput = () => syncSize();
  node.addEventListener('input', onInput);

  if (options?.focusAndSelect) {
    node.focus();
    node.select();
  }
  syncSize();

  return {
    update(next?: AutosizeTextareaOptions) {
      growWidth = Boolean(next?.growWidth);
      syncSize();
    },
    destroy() {
      node.removeEventListener('input', onInput);
    },
  };
}
