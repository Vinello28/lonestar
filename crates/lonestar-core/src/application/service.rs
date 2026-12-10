use crate::domain::{
    actor_badge_radius, auto_element_size, element_size_profile, normalize_hex_color,
    validate_model, validate_proposed_dependency, validate_proposed_link, Actor, ActorKind,
    Dependency, DiagramModel, DomainError, ElementKind, IntentionalElement, Link, LinkKind,
    MetamodelError, ValidationIssue, ValidationSeverity,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStats {
    pub actor_count: usize,
    pub element_count: usize,
    pub link_count: usize,
    pub dependency_count: usize,
    pub error_count: usize,
    pub warning_count: usize,
}

/// Application layer Use Cases operating purely on domain entities and validation rules.
pub struct ModelService;

impl ModelService {
    pub fn create_empty_model(name: impl Into<String>) -> DiagramModel {
        DiagramModel::new("model-1", name)
    }

    pub fn add_actor(
        model: &mut DiagramModel,
        id: impl Into<String>,
        name: impl Into<String>,
        kind: ActorKind,
        x: f64,
        y: f64,
    ) -> Actor {
        let actor = Actor {
            id: id.into(),
            name: name.into(),
            kind,
            x,
            y,
            width: 280.0,
            height: 240.0,
            collapsed: false,
            custom_properties: BTreeMap::new(),
        };
        model.actors.push(actor.clone());
        actor
    }

    pub fn add_element(
        model: &mut DiagramModel,
        id: impl Into<String>,
        name: impl Into<String>,
        kind: ElementKind,
        actor_id: Option<String>,
        x: f64,
        y: f64,
    ) -> IntentionalElement {
        let name = name.into();
        let (width, height) = auto_element_size(kind, &name);
        let el = IntentionalElement {
            id: id.into(),
            name,
            kind,
            actor_id,
            x,
            y,
            width,
            height,
            custom_properties: BTreeMap::new(),
        };
        model.elements.push(el.clone());
        el
    }

    pub fn add_link(
        model: &mut DiagramModel,
        id: impl Into<String>,
        source_id: impl Into<String>,
        target_id: impl Into<String>,
        link_kind: LinkKind,
    ) -> Result<Link, DomainError> {
        let source_id = source_id.into();
        let target_id = target_id.into();
        validate_proposed_link(model, &source_id, &target_id, link_kind, None)?;

        let link = Link {
            id: id.into(),
            source_id,
            target_id,
            link_kind,
            color: None,
        };
        model.links.push(link.clone());
        Ok(link)
    }

    pub fn add_dependency(
        model: &mut DiagramModel,
        dep: Dependency,
    ) -> Result<Dependency, DomainError> {
        validate_proposed_dependency(model, &dep)?;
        model.dependencies.push(dep.clone());
        Ok(dep)
    }

    pub fn set_link_color(
        model: &mut DiagramModel,
        link_id: &str,
        color: Option<&str>,
    ) -> Result<(), DomainError> {
        let resolved = resolve_optional_hex_color(color)?;
        let link = model
            .find_link_mut(link_id)
            .ok_or_else(|| MetamodelError::EntityNotFound {
                id: link_id.to_string(),
            })?;
        link.color = resolved;
        Ok(())
    }

    pub fn set_dependency_color(
        model: &mut DiagramModel,
        dep_id: &str,
        color: Option<&str>,
    ) -> Result<(), DomainError> {
        let resolved = resolve_optional_hex_color(color)?;
        let dep =
            model
                .find_dependency_mut(dep_id)
                .ok_or_else(|| MetamodelError::EntityNotFound {
                    id: dep_id.to_string(),
                })?;
        dep.color = resolved;
        Ok(())
    }

    pub fn remove_actor(model: &mut DiagramModel, actor_id: &str) {
        let removed_elements: Vec<String> = model
            .elements
            .iter()
            .filter(|e| e.actor_id.as_deref() == Some(actor_id))
            .map(|e| e.id.clone())
            .collect();

        model.actors.retain(|a| a.id != actor_id);
        model
            .elements
            .retain(|e| e.actor_id.as_deref() != Some(actor_id));
        model.links.retain(|l| {
            l.source_id != actor_id
                && l.target_id != actor_id
                && !removed_elements.contains(&l.source_id)
                && !removed_elements.contains(&l.target_id)
        });
        model
            .dependencies
            .retain(|d| d.depender_actor_id != actor_id && d.dependee_actor_id != actor_id);
    }

    pub fn remove_element(model: &mut DiagramModel, element_id: &str) {
        model.elements.retain(|e| e.id != element_id);
        model
            .links
            .retain(|l| l.source_id != element_id && l.target_id != element_id);
        for dep in &mut model.dependencies {
            if dep.depender_element_id.as_deref() == Some(element_id) {
                dep.depender_element_id = None;
            }
            if dep.dependee_element_id.as_deref() == Some(element_id) {
                dep.dependee_element_id = None;
            }
        }
    }

    pub fn validate_connection(
        model: &DiagramModel,
        source_id: &str,
        target_id: &str,
        link_kind: LinkKind,
    ) -> Result<(), DomainError> {
        validate_proposed_link(model, source_id, target_id, link_kind, None)
            .map_err(DomainError::from)
    }

    pub fn validate(model: &DiagramModel) -> Vec<ValidationIssue> {
        validate_model(model)
    }

    pub fn stats(model: &DiagramModel) -> ModelStats {
        let issues = validate_model(model);
        let error_count = issues
            .iter()
            .filter(|i| i.severity == ValidationSeverity::Error)
            .count();
        let warning_count = issues
            .iter()
            .filter(|i| i.severity == ValidationSeverity::Warning)
            .count();

        ModelStats {
            actor_count: model.actors.len(),
            element_count: model.elements.len(),
            link_count: model.links.len(),
            dependency_count: model.dependencies.len(),
            error_count,
            warning_count,
        }
    }

    /// Cleanly organizes actors into a balanced grid and arranges internal SR elements inside each actor boundary.
    pub fn auto_layout(model: &mut DiagramModel) {
        for el in &mut model.elements {
            let (auto_w, auto_h) = auto_element_size(el.kind, &el.name);
            el.width = el.width.max(auto_w);
            el.height = el.height.max(auto_h);
        }

        if model.actors.is_empty() {
            return;
        }

        let actor_count = model.actors.len();
        let cols = ((actor_count as f64).sqrt().ceil() as usize).max(1);
        let rows = actor_count.div_ceil(cols);
        let margin_x = 100.0;
        let margin_y = 100.0;

        struct ActorLayoutPlan {
            inner_indices: Vec<usize>,
            inner_cols: usize,
            top_pad: f64,
            cell_w: f64,
            cell_h: f64,
        }

        let mut plans = Vec::with_capacity(actor_count);
        let mut col_widths = vec![0.0_f64; cols];
        let mut row_heights = vec![0.0_f64; rows];

        for (idx, actor) in model.actors.iter_mut().enumerate() {
            let badge_r = actor_badge_radius(&actor.name, actor.kind, false);
            let top_pad = (badge_r + 32.0).max(72.0);
            let inner_indices: Vec<usize> = model
                .elements
                .iter()
                .enumerate()
                .filter(|(_, e)| e.actor_id.as_deref() == Some(actor.id.as_str()))
                .map(|(i, _)| i)
                .collect();

            let (max_el_w, max_el_h) =
                inner_indices
                    .iter()
                    .fold((0.0_f64, 0.0_f64), |(mw, mh), &i| {
                        let el = &model.elements[i];
                        (mw.max(el.width), mh.max(el.height))
                    });

            let inner_cols = if inner_indices.is_empty() {
                0
            } else {
                ((inner_indices.len() as f64).sqrt().ceil() as usize).max(1)
            };
            let inner_rows = if inner_cols == 0 {
                0
            } else {
                inner_indices.len().div_ceil(inner_cols)
            };

            let cell_w = (max_el_w + 24.0).max(150.0);
            let cell_h = (max_el_h + 26.0).max(84.0);
            actor.width = (inner_cols as f64 * cell_w + 60.0)
                .max(280.0)
                .max(badge_r * 2.0 + 40.0);
            actor.height = (inner_rows as f64 * cell_h + top_pad + 28.0)
                .max(240.0)
                .max(badge_r + 90.0);

            let col = idx % cols;
            let row = idx / cols;
            col_widths[col] = col_widths[col].max(actor.width);
            row_heights[row] = row_heights[row].max(actor.height);

            plans.push(ActorLayoutPlan {
                inner_indices,
                inner_cols,
                top_pad,
                cell_w,
                cell_h,
            });
        }

        let mut col_x = vec![margin_x; cols];
        for c in 1..cols {
            let stride = (col_widths[c - 1] + 120.0).max(420.0);
            col_x[c] = col_x[c - 1] + stride;
        }
        let mut row_y = vec![margin_y; rows];
        for r in 1..rows {
            let stride = (row_heights[r - 1] + 120.0).max(380.0);
            row_y[r] = row_y[r - 1] + stride;
        }

        for (idx, (actor, plan)) in model.actors.iter_mut().zip(plans).enumerate() {
            let col = idx % cols;
            let row = idx / cols;
            actor.x = col_x[col];
            actor.y = row_y[row];

            if plan.inner_cols == 0 {
                continue;
            }

            for (inner_pos, el_idx) in plan.inner_indices.into_iter().enumerate() {
                let ic = inner_pos % plan.inner_cols;
                let ir = inner_pos / plan.inner_cols;
                let el = &mut model.elements[el_idx];
                el.x = actor.x + 30.0 + ic as f64 * plan.cell_w + (plan.cell_w - el.width) * 0.5;
                el.y = actor.y
                    + plan.top_pad
                    + ir as f64 * plan.cell_h
                    + (plan.cell_h - el.height) * 0.5;
            }
        }

        // Re-center each dependency midpoint between its depender and dependee anchors
        for dep in &mut model.dependencies {
            let start_pt = dep
                .depender_element_id
                .as_deref()
                .and_then(|id| model.elements.iter().find(|e| e.id == id))
                .map(|e| (e.x + e.width * 0.5, e.y + e.height * 0.5))
                .or_else(|| {
                    model
                        .actors
                        .iter()
                        .find(|a| a.id == dep.depender_actor_id)
                        .map(|a| (a.x + a.width * 0.5, a.y + a.height * 0.5))
                });
            let end_pt = dep
                .dependee_element_id
                .as_deref()
                .and_then(|id| model.elements.iter().find(|e| e.id == id))
                .map(|e| (e.x + e.width * 0.5, e.y + e.height * 0.5))
                .or_else(|| {
                    model
                        .actors
                        .iter()
                        .find(|a| a.id == dep.dependee_actor_id)
                        .map(|a| (a.x + a.width * 0.5, a.y + a.height * 0.5))
                });

            if let (Some((sx, sy)), Some((ex, ey))) = (start_pt, end_pt) {
                let (dep_w, dep_h) = auto_element_size(dep.dependum_kind, &dep.dependum_name);
                dep.x = (sx + ex) * 0.5 - dep_w * 0.5;
                dep.y = (sy + ey) * 0.5 - dep_h * 0.5;
            }
        }
    }
}

fn resolve_optional_hex_color(color: Option<&str>) -> Result<Option<String>, DomainError> {
    match color {
        None => Ok(None),
        Some(raw) if raw.trim().is_empty() => Ok(None),
        Some(raw) => normalize_hex_color(raw).map(Some).ok_or_else(|| {
            DomainError::InvalidData(format!(
                "Invalid hex color '{raw}'. Expected #rgb or #rrggbb."
            ))
        }),
    }
}

pub fn default_element_size(kind: ElementKind) -> (f64, f64) {
    let profile = element_size_profile(kind);
    (profile.min_width, profile.min_height)
}
