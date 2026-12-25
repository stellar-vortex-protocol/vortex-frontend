# Commands

The npm commands below are run from the repository root. For the in-app command palette, see [Command palette](#command-palette).

## Core

| Command | What it does | When to run it |
| --- | --- | --- |
| `npm run dev` | Starts the local development server with hot reload. | While developing locally. |
| `npm run build` | Produces a production build of the app. | Before opening a PR and to verify production output. |
| `npm run lint` | Runs the linter across the codebase. | Before committing and before opening a PR. |
| `npm test` | Runs the test suite. | Before committing and before opening a PR. |

## Doctor and checks

These commands are required by the PR template (`.github/PULL_REQUEST_TEMPLATE.md`) before merge. Run the relevant ones locally before opening a PR.

| Command | What it checks | When to run it |
| --- | --- | --- |
| `npm run doctor` | Verifies the local toolchain and environment are set up correctly. | After cloning, after dependency changes, and when something behaves unexpectedly. |
| `npm run check:env` | Validates that required environment variables are present and well-formed. | After changing `.env` files or when the app fails to start. |
| `npm run check:i18n` | Checks translation files for missing or malformed keys. | After adding or editing user-facing strings. |
| `npm run check:editorconfig` | Confirms files adhere to `.editorconfig` formatting rules. | Before opening a PR. |
| `npm run check:manifest` | Validates the app manifest is well-formed and consistent. | After editing the manifest or related config. |
| `npm run check:dependencies` | Flags dependency issues such as duplicates or disallowed versions. | After changing `package.json` or the lockfile. |
| `npm run check:bundle-size` | Checks the production bundle against size budgets. | Before opening a PR that changes shipped code. |
| `npm run check:story-coverage` | Reports components missing Storybook stories. | After adding or changing UI components. |
| `npm run check:merge-debris` | Detects leftover merge conflict markers and debris. Fails if a path cannot be read. | Before opening a PR and after resolving conflicts. |
| `npm run check:orphan-tests` | Finds test-like files whose names Vitest will not discover, and prints the source path each was expected to match. | After adding or renaming test files. |
| `npm run check:no-empty-modules` | Flags empty or placeholder modules that should be removed or filled in. | Before opening a PR. |
| `npm run check:single-ssrf-guard` | Ensures there is a single SSRF guard implementation rather than duplicates. | After touching network/request handling code. |

## Command palette modules

The command palette lives under `src/lib/commands/` and is split into:

- `registry.ts` — registers commands and resolves them by id.
- `fuzzy.ts` — scores and ranks commands against the user's query.
- `debounce.ts` — debounces palette input before matching.
- `recents.ts` — records recently run commands and persists them (see below).

### Recent commands

`src/lib/commands/recents.ts` records the commands a user has recently run from the palette so they can be surfaced first. History is capped at a fixed maximum number of entries; once the cap is reached, the oldest entries are dropped as new ones are recorded.

Recents are persisted through the `storage` facade (`src/lib/storage.ts`) using a key registered in `STORAGE_KEYS`. Do not read or write `localStorage` directly from this module — the storage facade is lint-enforced. For the storage rules and key conventions, see [persisted state](./persisted-state.md).

## Command palette

Palette commands are not a static list. They live in the registry in [`src/lib/commands/registry.ts`](../src/lib/commands/registry.ts), and code adds entries to it at runtime:

- **From a component:** call `useRegisterCommands(commands)`. The commands are removed when the component unmounts. Memoize the array with `useMemo`, because a new array re-registers every command.
- **Outside React:** call `registerCommand(command)`. It returns a function that unregisters the command.

The wallet, preference and solver commands are defined in [`src/components/BuiltinCommands.tsx`](../src/components/BuiltinCommands.tsx); add a general-purpose command to the list there. A registering component only has an effect while it is mounted.

> **Current state:** `src/components/CommandPalette.tsx` is an empty placeholder awaiting restoration, and `BuiltinCommands` is not mounted in `src/app/layout.tsx`. Until both are fixed, registered commands do not appear in the UI.

Each entry is a `CommandDefinition`:

| Field | Required | Purpose |
| --- | --- | --- |
| `id` | Yes | Unique, stable key. Registering an existing `id` replaces that command, and recents are stored by `id`. |
| `title` | Yes | Text shown in the palette and matched against the query. Use a translated string. |
| `group` | Yes | Section: `Navigation`, `Wallet`, `Preferences`, `Recent` or `Solvers`. |
| `run` | Yes | Function called when the command is activated. May be async. |
| `keywords` | No | Extra search terms. A keyword match ranks the command but is not highlighted. |
| `hint` | No | Short right-aligned text, such as a route. |
| `when` | No | Hides the command when it returns `false`. |
| `dangerous` | No | Requires a second Enter to confirm. |

For example, inside a component:

```tsx
const commands = useMemo<CommandDefinition[]>(
  () => [
    {
      id: "nav-analytics",
      title: t("commands.openAnalytics"),
      keywords: ["charts", "stats"],
      group: "Navigation",
      hint: "/analytics",
      run: () => router.push("/analytics"),
    },
  ],
  [router, t],
);

useRegisterCommands(commands);
```

Add the title's translation key to both `src/lib/i18n/messages/en.ts` and `es.ts`. Matching is a case-insensitive subsequence search over `title` and `keywords`; see [`src/lib/commands/fuzzy.ts`](../src/lib/commands/fuzzy.ts).

## Troubleshooting

If a check fails and you are unsure why, see the troubleshooting table in the project notes rather than duplicating it here.
