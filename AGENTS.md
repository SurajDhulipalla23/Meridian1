# Notes for coding agents (Codex, Claude Code)

- Orientation: README.md. Design rationale: docs/DESIGN.md.
- Two skills drive the spec → agent pipeline; follow them exactly when asked to generate or fix an agent:
  - `.claude/skills/generate-agent/SKILL.md`
  - `.claude/skills/heal-agent/SKILL.md`
- Checks: `npm run typecheck`, `npm test`, `npm run agent:eval -- agents/<name>`.
- Never edit a frozen spec (`**/spec.json`, `examples/**/spec.v*.json`) or eval cases to make something pass.
