/**
 * The name an inline (double-click) rename should write, or null when there is nothing to write.
 *
 * `original` is the name the editor opened with. Writing back text the user did not change would
 * overwrite a newer name set elsewhere (e.g. the Inspector) and add a no-op undo entry.
 */
export function inlineRenameResult(original: string, typed: string): string | null {
  const next = typed.trim();
  return next && next !== original ? next : null;
}

/**
 * Svelte action: focus the node as soon as it mounts. Svelte 5's `autofocus` does nothing when
 * something else already holds focus, and the node that was double-clicked (`tabindex="0"`) does.
 * An editor that never gets focus never blurs, so it would never close or commit.
 */
export function focusOnMount(node: HTMLElement): void {
  node.focus();
}
