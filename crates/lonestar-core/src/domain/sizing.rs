use super::entities::{ActorKind, DiagramModel, ElementKind};

pub const ELEMENT_FONT_SIZE: f64 = 11.5;
pub const ELEMENT_LINE_HEIGHT: f64 = 14.0;
pub const ELEMENT_TEXT_CAP_HEIGHT: f64 = 12.0;

pub const ACTOR_FONT_SIZE: f64 = 11.5;
pub const ACTOR_LINE_HEIGHT: f64 = 13.0;
pub const ACTOR_TEXT_CAP_HEIGHT: f64 = 12.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ElementSizeProfile {
    pub min_width: f64,
    pub min_height: f64,
    pub max_auto_width: f64,
    pub pad_x: f64,
    pub pad_y: f64,
    pub width_ratio: Option<f64>,
    pub height_ratio: Option<f64>,
    pub extra_pad_y: f64,
}

pub const fn element_size_profile(kind: ElementKind) -> ElementSizeProfile {
    match kind {
        ElementKind::Goal => ElementSizeProfile {
            min_width: 124.0,
            min_height: 50.0,
            max_auto_width: 264.0,
            pad_x: 34.0,
            pad_y: 22.0,
            width_ratio: None,
            height_ratio: None,
            extra_pad_y: 0.0,
        },
        ElementKind::Quality => ElementSizeProfile {
            min_width: 128.0,
            min_height: 56.0,
            max_auto_width: 280.0,
            pad_x: 0.0,
            pad_y: 0.0,
            width_ratio: Some(0.68),
            height_ratio: Some(0.58),
            extra_pad_y: 6.0,
        },
        ElementKind::Task => ElementSizeProfile {
            min_width: 130.0,
            min_height: 52.0,
            max_auto_width: 274.0,
            pad_x: 44.0,
            pad_y: 22.0,
            width_ratio: None,
            height_ratio: None,
            extra_pad_y: 0.0,
        },
        ElementKind::Resource => ElementSizeProfile {
            min_width: 122.0,
            min_height: 48.0,
            max_auto_width: 256.0,
            pad_x: 24.0,
            pad_y: 20.0,
            width_ratio: None,
            height_ratio: None,
            extra_pad_y: 0.0,
        },
    }
}

fn glyph_width_factor(ch: char) -> f64 {
    match ch {
        ' ' | 'i' | 'l' | 'I' | '!' | '|' | '\'' | '.' | ',' | ':' | ';' | '¡' => 0.28,
        'f' | 'j' | 'r' | 't' | '(' | ')' | '[' | ']' | '{' | '}' | '/' | '\\' | '-' => 0.38,
        'm' | 'w' => 0.84,
        'M' | 'W' | '@' | '%' => 0.94,
        'A'..='Z' | '\u{00C0}'..='\u{00DE}' => 0.68,
        ch if (ch as u32) > 0x2E80 => 1.0,
        _ => 0.56,
    }
}

/// Deterministic glyph-class width estimator matching the TypeScript fallback heuristic.
pub fn estimate_text_width(text: &str, font_size: f64, font_weight: u16) -> f64 {
    let sum: f64 = text.chars().map(glyph_width_factor).sum();
    let weight_scale = if font_weight >= 600 { 1.04 } else { 1.0 };
    sum * font_size * weight_scale * 1.04
}

#[derive(Debug, Clone, PartialEq)]
pub struct WrappedText {
    pub lines: Vec<String>,
    pub max_line_width: f64,
    pub had_forced_word_break: bool,
}

fn split_long_word(
    word: &str,
    safe_max: f64,
    font_size: f64,
    font_weight: u16,
    lines: &mut Vec<String>,
) -> String {
    let chars: Vec<char> = word.chars().collect();
    let mut start = 0usize;
    while start < chars.len() {
        let remaining: String = chars[start..].iter().collect();
        if estimate_text_width(&remaining, font_size, font_weight) <= safe_max {
            return remaining;
        }

        let mut fit_end = start + 1;
        let mut candidate = String::new();
        candidate.push(chars[start]);
        while fit_end < chars.len() {
            candidate.push(chars[fit_end]);
            if estimate_text_width(&candidate, font_size, font_weight) <= safe_max {
                fit_end += 1;
            } else {
                break;
            }
        }

        let chunk_len = fit_end - start;
        let mut break_end = fit_end;
        if chunk_len > 1 && fit_end < chars.len() {
            let half_start = start + chunk_len / 2;
            for i in (half_start..fit_end).rev() {
                if matches!(chars[i], '-' | '/' | '_' | '.') {
                    break_end = i + 1;
                    break;
                }
            }
        }

        lines.push(chars[start..break_end].iter().collect());
        start = break_end;
    }
    String::new()
}

/// Wraps `text` to `max_line_width` without ever truncating lines or splitting UTF-8 code points.
pub fn wrap_text_to_width(
    text: &str,
    max_line_width: f64,
    font_size: f64,
    font_weight: u16,
) -> WrappedText {
    let trimmed = text.trim();
    let normalized = if trimmed.is_empty() {
        "Untitled"
    } else {
        trimmed
    };
    let safe_max = max_line_width.max(font_size * 3.0);

    let mut lines: Vec<String> = Vec::new();
    let mut had_forced_word_break = false;

    for raw_para in normalized.split('\n') {
        let paragraph = raw_para.strip_suffix('\r').unwrap_or(raw_para);
        let words: Vec<&str> = paragraph.split_whitespace().collect();
        if words.is_empty() {
            lines.push(String::new());
            continue;
        }

        let mut current = String::new();
        for word in words {
            if current.is_empty() {
                if estimate_text_width(word, font_size, font_weight) <= safe_max {
                    current = word.to_string();
                } else {
                    had_forced_word_break = true;
                    current = split_long_word(word, safe_max, font_size, font_weight, &mut lines);
                }
            } else {
                let candidate = format!("{current} {word}");
                if estimate_text_width(&candidate, font_size, font_weight) <= safe_max {
                    current = candidate;
                } else {
                    lines.push(std::mem::take(&mut current));
                    if estimate_text_width(word, font_size, font_weight) <= safe_max {
                        current = word.to_string();
                    } else {
                        had_forced_word_break = true;
                        current =
                            split_long_word(word, safe_max, font_size, font_weight, &mut lines);
                    }
                }
            }
        }
        if !current.is_empty() {
            lines.push(current);
        }
    }

    let max_line_width = lines
        .iter()
        .map(|line| estimate_text_width(line, font_size, font_weight))
        .fold(0.0_f64, f64::max);

    WrappedText {
        lines,
        max_line_width,
        had_forced_word_break,
    }
}

pub fn element_inner_width(kind: ElementKind, width: f64) -> f64 {
    let profile = element_size_profile(kind);
    match profile.width_ratio {
        Some(ratio) => (width * ratio).floor().max(48.0),
        None => (width - profile.pad_x).max(48.0),
    }
}

pub fn element_outer_width(kind: ElementKind, inner_width: f64) -> f64 {
    let profile = element_size_profile(kind);
    match profile.width_ratio {
        Some(ratio) => (inner_width / ratio).ceil(),
        None => (inner_width + profile.pad_x).ceil(),
    }
}

pub fn element_outer_height(kind: ElementKind, line_count: usize) -> f64 {
    let profile = element_size_profile(kind);
    let text_h =
        (line_count.saturating_sub(1) as f64) * ELEMENT_LINE_HEIGHT + ELEMENT_TEXT_CAP_HEIGHT;
    match profile.height_ratio {
        Some(ratio) => ((text_h + profile.extra_pad_y) / ratio).ceil(),
        None => (text_h + profile.pad_y).ceil(),
    }
}

pub fn round_even(n: f64) -> f64 {
    (n / 2.0).ceil() * 2.0
}

/// Computes the balanced `(width, height)` for an intentional element or dependum label.
pub fn auto_element_size(kind: ElementKind, name: &str) -> (f64, f64) {
    let profile = element_size_profile(kind);
    let min_wrapped = wrap_text_to_width(
        name,
        element_inner_width(kind, profile.min_width),
        ELEMENT_FONT_SIZE,
        500,
    );
    let min_req_h =
        round_even(element_outer_height(kind, min_wrapped.lines.len())).max(profile.min_height);
    if min_req_h <= profile.min_height
        && !min_wrapped.had_forced_word_break
        && element_outer_width(kind, min_wrapped.max_line_width) <= profile.min_width
    {
        return (profile.min_width, profile.min_height);
    }

    let trimmed = name.trim();
    let normalized = if trimmed.is_empty() {
        "Untitled"
    } else {
        trimmed
    };
    let longest_token_w = normalized
        .split_whitespace()
        .map(|tok| estimate_text_width(tok, ELEMENT_FONT_SIZE, 500))
        .fold(0.0_f64, f64::max);

    let mut candidates = Vec::new();
    let mut step_w = profile.min_width;
    while step_w <= profile.max_auto_width {
        candidates.push(step_w);
        step_w += 12.0;
    }
    candidates.push(profile.max_auto_width);
    candidates.push(
        round_even(element_outer_width(kind, longest_token_w))
            .clamp(profile.min_width, profile.max_auto_width),
    );

    let mut best_w = profile.min_width;
    let mut best_h = profile.min_height;
    let mut best_score = f64::INFINITY;

    for cand_w in candidates {
        let wrapped = wrap_text_to_width(
            name,
            element_inner_width(kind, cand_w),
            ELEMENT_FONT_SIZE,
            500,
        );
        let w =
            round_even(element_outer_width(kind, wrapped.max_line_width).max(profile.min_width))
                .clamp(profile.min_width, profile.max_auto_width);
        let h = round_even(element_outer_height(kind, wrapped.lines.len()).max(profile.min_height));
        let ratio = w / h;
        let penalty = if wrapped.had_forced_word_break {
            1e7
        } else {
            0.0
        };
        let score = (w * h) * (1.0 + 0.45 * (ratio / 2.2).ln().abs()) + penalty;

        if score < best_score {
            best_score = score;
            best_w = w;
            best_h = h;
        }
    }

    (best_w, best_h)
}

/// Computes the circular badge radius required to fit an actor's label without truncation.
pub fn actor_badge_radius(name: &str, kind: ActorKind, collapsed: bool) -> f64 {
    let min_r: f64 = if collapsed { 40.0 } else { 34.0 };
    let (width_factor, height_factor) = match kind {
        ActorKind::Actor => (1.56, 1.40),
        ActorKind::Agent | ActorKind::Role => (1.44, 1.16),
    };

    let mut r = min_r;
    while r <= 240.0 {
        let max_w = r.min(110.0) * width_factor;
        let wrapped = wrap_text_to_width(name, max_w, ACTOR_FONT_SIZE, 600);
        let text_h = (wrapped.lines.len().saturating_sub(1) as f64) * ACTOR_LINE_HEIGHT
            + ACTOR_TEXT_CAP_HEIGHT;
        if text_h <= height_factor * r
            && (r >= 110.0 || (!wrapped.had_forced_word_break && wrapped.max_line_width <= max_w))
        {
            return r;
        }
        r += 4.0;
    }

    240.0
}

/// Grows under-sized elements symmetrically around their center and expands non-collapsed actor
/// boundaries so badges and child elements always fit cleanly.
pub fn normalize_model_element_sizes(model: &mut DiagramModel) {
    for el in &mut model.elements {
        let (auto_w, auto_h) = auto_element_size(el.kind, &el.name);
        let next_w = el.width.max(auto_w);
        let next_h = el.height.max(auto_h);
        if next_w > el.width || next_h > el.height {
            el.x -= ((next_w - el.width) * 0.5).round();
            el.y -= ((next_h - el.height) * 0.5).round();
            el.width = next_w;
            el.height = next_h;
        }
    }

    for actor in &mut model.actors {
        if actor.collapsed {
            continue;
        }
        let badge_r = actor_badge_radius(&actor.name, actor.kind, false);
        let min_w = (badge_r * 2.0 + 40.0).max(180.0);
        let min_h = (badge_r + 90.0).max(150.0);
        if actor.width < min_w {
            actor.x -= ((min_w - actor.width) * 0.5).round();
            actor.width = min_w;
        }
        if actor.height < min_h {
            actor.height = min_h;
        }

        let top_pad = (badge_r + 24.0).max(44.0);
        let side_pad = 28.0;
        let bottom_pad = 28.0;

        for el in model
            .elements
            .iter()
            .filter(|e| e.actor_id.as_deref() == Some(actor.id.as_str()))
        {
            if el.x - side_pad < actor.x {
                let delta = actor.x - (el.x - side_pad);
                actor.x -= delta;
                actor.width += delta;
            }
            if el.x + el.width + side_pad > actor.x + actor.width {
                actor.width = (el.x + el.width + side_pad) - actor.x;
            }
            if el.y - top_pad < actor.y {
                let delta = actor.y - (el.y - top_pad);
                actor.y -= delta;
                actor.height += delta;
            }
            if el.y + el.height + bottom_pad > actor.y + actor.height {
                actor.height = (el.y + el.height + bottom_pad) - actor.y;
            }
        }
    }
}
