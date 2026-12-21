<!-- tarmac:start -->
## Tarmac Architecture Hygiene

This repository is mapped by **Tarmac** (`.tarmac/`). Follow these rules on every code change:

- **Sync Annotations With Logic:** When creating or editing architectural modules, control primitives, or non-trivial functions, keep top-of-function `@arch-archetype`, `@arch-rule`, `@arch-summary`, and `@arch-assumes` doc-comments accurate so AST body-hash drift checks stay green.
- **Strict `@arch-flow-step` Granularity:** Drop unnumbered `// @arch-flow-step <what + why>` comments above each cohesive logical phase, branch, security check, I/O boundary, or concurrency guard (~15–20 line ceiling per step). Never manually number steps (Tree-sitter auto-numbers sequentially and `2a`/`2b` for branches), and never collapse multi-phase functions or route factories under a single comment.
- **Call Out Risk Scopes:** Tag shared mutable state or locking steps inline with `[SHARED STATE]` or `[LOCK]`. Bridge dynamic/event-bus wiring with `// @arch-connects TargetA, TargetB`.
- **Respect Split State:** Never manually edit `.tarmac/arch.graph.json` (machine-generated) or `.tarmac/arch.layout.json` (human-pinned coordinates). Update `.tarmac/arch.manifest.yaml` only when adding/regrouping domains or Guided Tours, then run `tarmac scan`.
- **Peer-by-Default & Skill Routing:** Assume the developer is experienced—never volunteer unsolicited explanations. Load the `tarmac` skill for full annotation specs, `.tarmac/custom/` overrides, or when the developer explicitly asks to understand a concept/flow (using `tarmac mem`); load `tarmac-audit` before risky refactors or architectural reviews.
<!-- tarmac:end -->
