import type {
  Actor,
  ActorKind,
  DiagramModel,
  ElementKind,
  IntentionalElement,
} from './types';

export const ELEMENT_FONT_SIZE = 11.5;
export const ELEMENT_LINE_HEIGHT = 14;
export const ELEMENT_TEXT_CAP_HEIGHT = 12;

export const ACTOR_FONT_SIZE = 11.5;
export const ACTOR_LINE_HEIGHT = 13;
export const ACTOR_TEXT_CAP_HEIGHT = 12;

export interface RectangularElementProfile {
  minWidth: number;
  minHeight: number;
  maxAutoWidth: number;
  padX: number;
  padY: number;
}

export interface QualityElementProfile {
  minWidth: number;
  minHeight: number;
  maxAutoWidth: number;
  widthRatio: number;
  heightRatio: number;
  extraPadY: number;
}

export const ELEMENT_SIZE_PROFILES: {
  goal: RectangularElementProfile;
  quality: QualityElementProfile;
  task: RectangularElementProfile;
  resource: RectangularElementProfile;
} = {
  goal: { minWidth: 124, minHeight: 50, maxAutoWidth: 264, padX: 34, padY: 22 },
  quality: {
    minWidth: 128,
    minHeight: 56,
    maxAutoWidth: 280,
    widthRatio: 0.68,
    heightRatio: 0.58,
    extraPadY: 6,
  },
  task: { minWidth: 130, minHeight: 52, maxAutoWidth: 274, padX: 44, padY: 22 },
  resource: { minWidth: 122, minHeight: 48, maxAutoWidth: 256, padX: 24, padY: 20 },
};

const VERY_NARROW_CHARS = new Set([
  ' ',
  'i',
  'l',
  'I',
  '!',
  '|',
  "'",
  '.',
  ',',
  ':',
  ';',
  '¡',
]);
const NARROW_CHARS = new Set([
  'f',
  'j',
  'r',
  't',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '/',
  '\\',
  '-',
]);
const WIDE_LOWER_CHARS = new Set(['m', 'w']);
const EXTRA_WIDE_CHARS = new Set(['M', 'W', '@', '%']);
const BREAK_AFTER_CHARS = new Set(['-', '/', '_', '.']);

const ACTOR_BOX_FACTORS: Record<
  ActorKind,
  { widthFactor: number; heightFactor: number; centerOffsetRatio: number }
> = {
  actor: { widthFactor: 1.56, heightFactor: 1.4, centerOffsetRatio: 0 },
  agent: { widthFactor: 1.44, heightFactor: 1.16, centerOffsetRatio: 0.1 },
  role: { widthFactor: 1.44, heightFactor: 1.16, centerOffsetRatio: -0.1 },
};

let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (cachedMeasureCtx !== undefined) return cachedMeasureCtx;
  try {
    const canvas = document.createElement('canvas');
    cachedMeasureCtx = canvas.getContext?.('2d') ?? null;
  } catch {
    cachedMeasureCtx = null;
  }
  return cachedMeasureCtx;
}

/** Deterministic glyph-class width estimate matching the Rust core sizer. */
export function estimateTextWidthFallback(
  text: string,
  fontSize = ELEMENT_FONT_SIZE,
  fontWeight: 500 | 600 = 500,
): number {
  let sum = 0;
  for (const ch of text) {
    if (VERY_NARROW_CHARS.has(ch)) {
      sum += 0.28;
    } else if (NARROW_CHARS.has(ch)) {
      sum += 0.38;
    } else if (WIDE_LOWER_CHARS.has(ch)) {
      sum += 0.84;
    } else if (EXTRA_WIDE_CHARS.has(ch)) {
      sum += 0.94;
    } else {
      const cp = ch.codePointAt(0) ?? 0;
      if ((cp >= 0x41 && cp <= 0x5a) || (cp >= 0x00c0 && cp <= 0x00de)) {
        sum += 0.68;
      } else if (cp > 0x2e80) {
        sum += 1.0;
      } else {
        sum += 0.56;
      }
    }
  }
  const weightFactor = fontWeight >= 600 ? 1.04 : 1.0;
  return sum * fontSize * weightFactor * 1.04;
}

/** Measures rendered single-line text width via Canvas 2D when available, else fallback. */
export function measureTextWidth(
  text: string,
  fontSize = ELEMENT_FONT_SIZE,
  fontWeight: 500 | 600 = 500,
): number {
  const ctx = getMeasureContext();
  if (ctx && typeof ctx.measureText === 'function') {
    try {
      ctx.font = `${fontWeight} ${fontSize}px Inter, "Segoe UI", system-ui, -apple-system, sans-serif`;
      const measured = ctx.measureText(text).width;
      if (Number.isFinite(measured)) {
        return measured * 1.03;
      }
    } catch {
      // Fall back to glyph-class estimation if canvas font measurement fails.
    }
  }
  return estimateTextWidthFallback(text, fontSize, fontWeight);
}

export function getElementInnerWidth(kind: ElementKind, width: number): number {
  if (kind === 'quality') {
    return Math.max(48, Math.floor(width * ELEMENT_SIZE_PROFILES.quality.widthRatio));
  }
  return Math.max(48, width - ELEMENT_SIZE_PROFILES[kind].padX);
}

export function getElementOuterWidth(kind: ElementKind, innerWidth: number): number {
  if (kind === 'quality') {
    return Math.ceil(innerWidth / ELEMENT_SIZE_PROFILES.quality.widthRatio);
  }
  return Math.ceil(innerWidth + ELEMENT_SIZE_PROFILES[kind].padX);
}

export function getElementOuterHeight(kind: ElementKind, lineCount: number): number {
  const textH =
    Math.max(0, lineCount - 1) * ELEMENT_LINE_HEIGHT + ELEMENT_TEXT_CAP_HEIGHT;
  if (kind === 'quality') {
    const q = ELEMENT_SIZE_PROFILES.quality;
    return Math.ceil((textH + q.extraPadY) / q.heightRatio);
  }
  return Math.ceil(textH + ELEMENT_SIZE_PROFILES[kind].padY);
}

export interface WrappedText {
  lines: string[];
  maxLineWidth: number;
  hadForcedWordBreak: boolean;
}

function splitLongWord(
  word: string,
  safeMax: number,
  fontSize: number,
  fontWeight: 500 | 600,
): string[] {
  const chars = Array.from(word);
  const chunks: string[] = [];
  let start = 0;

  while (start < chars.length) {
    let end = start + 1;
    while (end < chars.length) {
      const next = chars.slice(start, end + 1).join('');
      if (measureTextWidth(next, fontSize, fontWeight) <= safeMax) {
        end += 1;
      } else {
        break;
      }
    }

    if (end < chars.length) {
      const fittingLen = end - start;
      if (fittingLen > 1) {
        const minSearch = start + Math.floor(fittingLen / 2);
        for (let i = end - 1; i >= minSearch; i -= 1) {
          if (BREAK_AFTER_CHARS.has(chars[i])) {
            end = i + 1;
            break;
          }
        }
      }
    }

    chunks.push(chars.slice(start, end).join(''));
    start = end;
  }

  return chunks;
}

/** Wraps text across lines up to `maxLineWidthPx` without ever truncating lines. */
export function wrapTextToWidth(
  text: string,
  maxLineWidthPx: number,
  fontSize = ELEMENT_FONT_SIZE,
  fontWeight: 500 | 600 = 500,
): WrappedText {
  const normalized = text.trim() || 'Untitled';
  const safeMax = Math.max(fontSize * 3, maxLineWidthPx);
  const paragraphs = normalized.split(/\r?\n/);
  const lines: string[] = [];
  let hadForcedWordBreak = false;

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }

    let current = '';
    for (const word of words) {
      if (current) {
        const candidate = `${current} ${word}`;
        if (measureTextWidth(candidate, fontSize, fontWeight) <= safeMax) {
          current = candidate;
          continue;
        }
        lines.push(current);
        current = '';
      }

      if (measureTextWidth(word, fontSize, fontWeight) <= safeMax) {
        current = word;
      } else {
        hadForcedWordBreak = true;
        const chunks = splitLongWord(word, safeMax, fontSize, fontWeight);
        for (let i = 0; i < chunks.length - 1; i += 1) {
          lines.push(chunks[i]);
        }
        current = chunks[chunks.length - 1] ?? '';
      }
    }

    if (current) {
      lines.push(current);
    }
  }

  let maxLineWidth = 0;
  for (const line of lines) {
    maxLineWidth = Math.max(
      maxLineWidth,
      measureTextWidth(line, fontSize, fontWeight),
    );
  }

  return { lines, maxLineWidth, hadForcedWordBreak };
}

export function wrapSvgLabel(
  text: string,
  maxWidthPx: number,
  options?: { kind?: ElementKind; fontSize?: number; fontWeight?: 500 | 600 },
): string[] {
  const innerWidth = options?.kind
    ? getElementInnerWidth(options.kind, maxWidthPx)
    : Math.max(36, maxWidthPx - 20);
  return wrapTextToWidth(
    text,
    innerWidth,
    options?.fontSize ?? ELEMENT_FONT_SIZE,
    options?.fontWeight ?? 500,
  ).lines;
}

export function roundEven(n: number): number {
  const r = Math.ceil(n / 2) * 2;
  return r === 0 ? 0 : r;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Computes balanced auto width/height (even ints) and wrapped lines for an element. */
export function computeAutoElementSize(
  kind: ElementKind,
  name: string,
): { width: number; height: number; lines: string[] } {
  const profile = ELEMENT_SIZE_PROFILES[kind];
  const minInner = getElementInnerWidth(kind, profile.minWidth);
  const fastWrap = wrapTextToWidth(name, minInner, ELEMENT_FONT_SIZE, 500);
  const fastReqH = Math.max(
    profile.minHeight,
    roundEven(getElementOuterHeight(kind, fastWrap.lines.length)),
  );
  if (
    fastReqH <= profile.minHeight &&
    !fastWrap.hadForcedWordBreak &&
    getElementOuterWidth(kind, fastWrap.maxLineWidth) <= profile.minWidth
  ) {
    return {
      width: profile.minWidth,
      height: profile.minHeight,
      lines: fastWrap.lines,
    };
  }

  const normalized = name.trim() || 'Untitled';
  const tokens = normalized.split(/\s+/).filter(Boolean);
  let longestTokenW = 0;
  for (const tok of tokens) {
    longestTokenW = Math.max(
      longestTokenW,
      measureTextWidth(tok, ELEMENT_FONT_SIZE, 500),
    );
  }

  const candidateSet = new Set<number>();
  for (let cw = profile.minWidth; cw <= profile.maxAutoWidth; cw += 12) {
    candidateSet.add(cw);
  }
  candidateSet.add(profile.maxAutoWidth);
  candidateSet.add(
    clamp(
      roundEven(getElementOuterWidth(kind, longestTokenW)),
      profile.minWidth,
      profile.maxAutoWidth,
    ),
  );
  const candidates = Array.from(candidateSet).sort((a, b) => a - b);

  let bestScore = Infinity;
  let bestResult: { width: number; height: number; lines: string[] } = {
    width: profile.minWidth,
    height: profile.minHeight,
    lines: fastWrap.lines,
  };

  for (const candW of candidates) {
    const innerW = getElementInnerWidth(kind, candW);
    const wrapped = wrapTextToWidth(name, innerW, ELEMENT_FONT_SIZE, 500);
    const w = clamp(
      roundEven(
        Math.max(
          profile.minWidth,
          getElementOuterWidth(kind, wrapped.maxLineWidth),
        ),
      ),
      profile.minWidth,
      profile.maxAutoWidth,
    );
    const h = roundEven(
      Math.max(profile.minHeight, getElementOuterHeight(kind, wrapped.lines.length)),
    );
    const ratio = w / h;
    const score =
      w * h * (1 + 0.45 * Math.abs(Math.log(ratio / 2.2))) +
      (wrapped.hadForcedWordBreak ? 1e7 : 0);

    if (score < bestScore) {
      bestScore = score;
      bestResult = { width: w, height: h, lines: wrapped.lines };
    }
  }

  return bestResult;
}

export interface ActorBadgeMetrics {
  cx: number;
  cy: number;
  r: number;
  lines: string[];
  lineHeight: number;
  textCenterY: number;
}

/** Computes circle emblem radius, center, and wrapped text lines for an Actor/Agent/Role. */
export function getActorBadgeMetrics(
  actor: Pick<Actor, 'name' | 'kind' | 'x' | 'y' | 'width' | 'collapsed'>,
): ActorBadgeMetrics {
  const minR = actor.collapsed ? 40 : 34;
  const { widthFactor, heightFactor, centerOffsetRatio } =
    ACTOR_BOX_FACTORS[actor.kind];

  let chosenR = 240;
  let chosenLines: string[] = [];
  let fitted = false;

  for (let r = minR; r <= 240; r += 4) {
    const wrapWidth = Math.min(r, 110) * widthFactor;
    const wrapped = wrapTextToWidth(actor.name, wrapWidth, ACTOR_FONT_SIZE, 600);
    const textH =
      Math.max(0, wrapped.lines.length - 1) * ACTOR_LINE_HEIGHT +
      ACTOR_TEXT_CAP_HEIGHT;

    if (
      textH <= heightFactor * r &&
      (r >= 110 || (!wrapped.hadForcedWordBreak && wrapped.maxLineWidth <= wrapWidth))
    ) {
      chosenR = r;
      chosenLines = wrapped.lines;
      fitted = true;
      break;
    }
  }

  if (!fitted) {
    chosenR = 240;
    const wrapWidth = Math.min(240, 110) * widthFactor;
    chosenLines = wrapTextToWidth(actor.name, wrapWidth, ACTOR_FONT_SIZE, 600).lines;
  }

  const cx = actor.x + actor.width / 2;
  const cy = actor.collapsed
    ? actor.y + Math.max(42, chosenR + 2)
    : actor.y + 16;
  const textCenterY = cy + chosenR * centerOffsetRatio;

  return {
    cx,
    cy,
    r: chosenR,
    lines: chosenLines,
    lineHeight: ACTOR_LINE_HEIGHT,
    textCenterY,
  };
}

/** Expands an actor boundary box in place to enclose an element with badge clearance. */
export function expandActorBoundsToFitElement(
  actor: Actor,
  el: IntentionalElement,
): void {
  const pad = 28;
  const topPad = Math.max(44, getActorBadgeMetrics(actor).r + 24);
  const minRight = el.x + el.width + pad;
  const minBottom = el.y + el.height + pad;
  if (el.x - pad < actor.x) {
    const shift = actor.x - (el.x - pad);
    actor.x -= shift;
    actor.width += shift;
  }
  if (el.y - topPad < actor.y) {
    const shift = actor.y - (el.y - topPad);
    actor.y -= shift;
    actor.height += shift;
  }
  if (minRight > actor.x + actor.width) {
    actor.width = minRight - actor.x;
  }
  if (minBottom > actor.y + actor.height) {
    actor.height = minBottom - actor.y;
  }
}

/** Grows under-sized elements symmetrically and expands actor boundaries to fit badges and children. */
export function normalizeModelElementSizes(model: DiagramModel): void {
  const actorById = new Map<string, Actor>();
  for (const actor of model.actors) {
    actorById.set(actor.id, actor);
  }

  for (const el of model.elements) {
    const auto = computeAutoElementSize(el.kind, el.name);
    if (el.width < auto.width || el.height < auto.height) {
      const nextW = Math.max(el.width, auto.width);
      const nextH = Math.max(el.height, auto.height);
      el.x -= Math.round((nextW - el.width) / 2);
      el.y -= Math.round((nextH - el.height) / 2);
      el.width = nextW;
      el.height = nextH;
    }
  }

  for (const actor of model.actors) {
    if (actor.collapsed) continue;
    const badge = getActorBadgeMetrics(actor);
    const minW = Math.max(180, badge.r * 2 + 40);
    const minH = Math.max(150, badge.r + 90);
    if (actor.width < minW) {
      actor.x -= Math.round((minW - actor.width) / 2);
      actor.width = minW;
    }
    if (actor.height < minH) {
      actor.height = minH;
    }
  }

  for (const el of model.elements) {
    if (!el.actorId) continue;
    const owner = actorById.get(el.actorId);
    if (owner && !owner.collapsed) {
      expandActorBoundsToFitElement(owner, el);
    }
  }
}

/** Auto-sizes elements and lays out actors, children, and dependencies without overlaps. */
export function layoutDiagramInPlace(model: DiagramModel): void {
  normalizeModelElementSizes(model);
  if (model.actors.length === 0) return;

  const cols = Math.max(1, Math.ceil(Math.sqrt(model.actors.length)));
  const rows = Math.ceil(model.actors.length / cols);

  interface ActorLayoutPlan {
    actor: Actor;
    inner: IntentionalElement[];
    innerCols: number;
    cellW: number;
    cellH: number;
    topPad: number;
  }

  const plans: ActorLayoutPlan[] = model.actors.map((actor) => {
    const badge = getActorBadgeMetrics({ ...actor, collapsed: false });
    const topPad = Math.max(72, badge.r + 32);
    const inner = model.elements.filter((e) => e.actorId === actor.id);

    if (inner.length === 0) {
      actor.width = Math.max(280, badge.r * 2 + 40);
      actor.height = Math.max(240, badge.r + 90, topPad + 28);
      return { actor, inner, innerCols: 1, cellW: 150, cellH: 84, topPad };
    }

    let maxElW = 0;
    let maxElH = 0;
    for (const el of inner) {
      maxElW = Math.max(maxElW, el.width);
      maxElH = Math.max(maxElH, el.height);
    }

    const cellW = Math.max(150, maxElW + 24);
    const cellH = Math.max(84, maxElH + 26);
    const innerCols = Math.max(1, Math.ceil(Math.sqrt(inner.length)));
    const innerRows = Math.ceil(inner.length / innerCols);

    actor.width = Math.max(280, badge.r * 2 + 40, innerCols * cellW + 60);
    actor.height = Math.max(240, innerRows * cellH + topPad + 28);

    return { actor, inner, innerCols, cellW, cellH, topPad };
  });

  const colWidths = new Array<number>(cols).fill(0);
  const rowHeights = new Array<number>(rows).fill(0);
  plans.forEach((plan, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    colWidths[col] = Math.max(colWidths[col], plan.actor.width);
    rowHeights[row] = Math.max(rowHeights[row], plan.actor.height);
  });

  const colX = new Array<number>(cols).fill(100);
  for (let c = 1; c < cols; c += 1) {
    colX[c] = colX[c - 1] + Math.max(420, colWidths[c - 1] + 120);
  }
  const rowY = new Array<number>(rows).fill(100);
  for (let r = 1; r < rows; r += 1) {
    rowY[r] = rowY[r - 1] + Math.max(380, rowHeights[r - 1] + 120);
  }

  plans.forEach((plan, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    plan.actor.x = colX[col];
    plan.actor.y = rowY[row];

    plan.inner.forEach((el, i) => {
      const ic = i % plan.innerCols;
      const ir = Math.floor(i / plan.innerCols);
      el.x = plan.actor.x + 30 + ic * plan.cellW + (plan.cellW - el.width) / 2;
      el.y = plan.actor.y + plan.topPad + ir * plan.cellH + (plan.cellH - el.height) / 2;
    });
  });

  for (const dep of model.dependencies) {
    const depEl = dep.dependerElementId
      ? model.elements.find((e) => e.id === dep.dependerElementId)
      : undefined;
    const depActor = model.actors.find((a) => a.id === dep.dependerActorId);
    const eeEl = dep.dependeeElementId
      ? model.elements.find((e) => e.id === dep.dependeeElementId)
      : undefined;
    const eeActor = model.actors.find((a) => a.id === dep.dependeeActorId);

    const sx = depEl
      ? depEl.x + depEl.width / 2
      : depActor
        ? depActor.x + depActor.width / 2
        : 0;
    const sy = depEl
      ? depEl.y + depEl.height / 2
      : depActor
        ? depActor.y + depActor.height / 2
        : 0;
    const ex = eeEl
      ? eeEl.x + eeEl.width / 2
      : eeActor
        ? eeActor.x + eeActor.width / 2
        : 0;
    const ey = eeEl
      ? eeEl.y + eeEl.height / 2
      : eeActor
        ? eeActor.y + eeActor.height / 2
        : 0;

    const depSz = computeAutoElementSize(dep.dependumKind, dep.dependumName);
    dep.x = (sx + ex) / 2 - depSz.width / 2;
    dep.y = (sy + ey) / 2 - depSz.height / 2;
  }
}
