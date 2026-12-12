# Contributing

We are a team of 4 developers sharing one repository. `main` is protected: all changes land through pull requests.

## Workflow
1. Pick or create an issue. Assign yourself and move it to **In progress** on the project board.
2. Branch from the latest `main`:
   - `feat/<short-name>` new feature
   - `fix/<short-name>` bug fix
   - `docs/<short-name>` documentation
   - `chore/<short-name>` tooling, deps, CI
3. Keep PRs small (aim for under ~400 changed lines) and focused on one thing.
4. Open a PR using the template. Link the issue with `Closes #123`.
5. Open it as a **draft** early if you want feedback.
6. Get **1 approving review** from another dev and green CI.
7. **Squash and merge.** Delete the branch after merging.

## Reviews
- Aim to review within 1 working day.
- Review for correctness, readability, tests and accessibility.
- Use "Request changes" only for real blockers; prefix optional comments with `nit:`.
- The author merges once approved, so they can handle last-minute conflicts.

## Commit messages
Use [Conventional Commits](https://www.conventionalcommits.org/): `feat: add 7-day forecast card`, `fix: round location before API call`.

## Code standards (from M0 onward)
- TypeScript strict mode; no `any` without a comment explaining why.
- `npm run lint`, `npm run typecheck` and `npm test` must pass locally before you push.
- New UI needs keyboard access and an axe check.
- PRs that change alert logic (severity, dedupe, location matching) need **2 approving reviews**.
- Show official alert text verbatim; summaries go beside it, never instead of it.
- New external data source goes behind an adapter in `src/adapters/` with cached responses. API keys live only in environment variables, never in the repo.

## Decisions
Significant technical choices get a short ADR in `docs/adr/NNNN-title.md` (context, decision, consequences), merged by PR like everything else.

## Ownership
See the team table in the [README](README.md) and section 8 of the [plan](docs/PLAN.md). Ownership means you drive the area, not that others can't touch it.
