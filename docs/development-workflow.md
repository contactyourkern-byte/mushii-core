# MUSHII development workflow

## Source of truth

The GitHub repository is the canonical home for MUSHII source code, tests, documentation and configuration templates. A feature is not complete while its only copy exists in a local Termux working tree.

## Normal change flow

1. Inspect the current repository, roadmap and security rules before editing.
2. Create a focused branch from the latest `main`.
3. Implement the change in GitHub, keeping source, tests and documentation together.
4. Open a pull request to `main`.
5. Let GitHub Actions run dependency audit, tests, automatic syntax checks across all JavaScript under `src/`, `test/`, `session-portal/` and `scripts/`, and the default-runtime smoke test.
6. Review the diff, CI result and security implications before merging.
7. Pull the merged change into Termux and run target-device checks where hardware or Android behavior matters.

Do not bypass review by force-pushing to `main` or making undocumented local-only changes.

## Termux's role

Termux is the target runtime and device-validation environment. Use it to verify supported Node.js behavior, installation compatibility, process lifecycle, Android storage permissions and later WhatsApp transport behavior.

Do not use Termux as the primary place to design new features. When a device-only discovery requires a code change, move that change to a GitHub branch and review it through the same pull-request process.

## GitHub coding agents

GitHub Copilot coding agent and other repository-aware agents may implement bounded tasks from issues or pull requests. They must follow [the repository agent instructions](../.github/copilot-instructions.md), read the architecture and security documents, add tests, and report unverified items. Agent output is proposed code, not automatic approval.

Use agents for bounded work such as documentation, isolated modules, tests, refactors and code review. Do not delegate account pairing, credential handling or a live WhatsApp connection without explicit owner oversight.

## Secrets and runtime state

Keep these outside GitHub:

- `.env` and owner tokens;
- WhatsApp credentials and Signal keys;
- session exports and private auth directories;
- private user data, message bodies and phone numbers;
- production API keys and database credentials.

Use GitHub Secrets only for CI or deployment values that genuinely need to be available to a workflow. Never put a long-lived WhatsApp auth state in GitHub Secrets or a public frontend.

## Definition of done

A change is ready for review when its behavior is documented, tests cover the important success and failure paths, `npm test` and `npm run check` pass, CI has completed, secrets are absent from the diff, and remaining limitations are stated honestly. `npm run check` automatically discovers JavaScript files in the source, test, static Portal and scripts directories, so new files do not need to be manually appended to `package.json`.
