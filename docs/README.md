# Drishti Documentation

Welcome to the Drishti docs. This index links to everything you need to operate, develop, and extend the platform.

## Start here

| Audience                     | Read this                                             |
| ---------------------------- | ----------------------------------------------------- |
| First-time evaluator         | [Getting Started](getting-started.md)                 |
| Annotator / data admin       | [User Guide](user-guide.md)                           |
| Backend / frontend developer | [Development](development.md) + [Architecture](architecture.md) |
| SRE / DevOps                 | [Deployment](deployment.md)                           |
| API integrator               | [API Reference](API_Reference.md)                     |

## Full table of contents

### Setup & operations

- [Getting Started](getting-started.md) — clone, configure, run locally
- [Deployment](deployment.md) — Docker Compose, GPU, production checklist
- [Cloud Storage](cloud-storage.md) — Cloudflare R2, presigned URLs, local fallback

### Concepts

- [Architecture](architecture.md) — system diagram, request lifecycle, async flow
- [Data Model](data-model.md) — Django models, status machines, indexes
- [Quality Assurance](quality-assurance.md) — detectors, thresholds, suppression
- [AI admin](ai-admin.md): checks annotated images by itself (frame graph, judge model, modes, guardrails)
- [MCP server](mcp.md): tools for Claude, sign-in, security and setup

### Working with Drishti

- [User Guide](user-guide.md) — roles, workflows, keyboard shortcuts
- [API Reference](API_Reference.md) — every REST endpoint with examples

### Building Drishti

- [Development](development.md) — repo layout, code style, PR conventions

## Related

- [Root README](../README.md) — pitch and quick start
- [Technical deep-dive](../TECHNICAL.md) — version pinning and architectural detail
- [Changelog](../CHANGELOG/) — day-by-day release notes
