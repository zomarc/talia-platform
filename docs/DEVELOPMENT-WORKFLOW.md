# Development Workflow

Canonical daily workflow for Talia local development and staging deployment.

## Local Development

Run UI and server in separate terminals:

```bash
# Terminal 1
cd talia-server
npm start

# Terminal 2
cd talia-ui
npm run dev
```

- UI: `http://localhost:5173`
- GraphQL: `http://localhost:4000/graphql`

## Typical Loop

1. Implement and test locally.
2. Validate changed panels/features in browser (**local** — see below).
3. Commit focused changes.
4. Deploy to staging using local deployment scripts.
5. Verify staging behavior and logs.

## Build, test, and browser checks (local by default)

**Dev is always local unless otherwise stated.** Build, unit tests, and UI verification target the laptop stack:

- UI: `http://localhost:5173`
- GraphQL: `http://localhost:4000/graphql` (or via the local UI proxy)

Do **not** treat staging or MVP as the default place to prove a change. Open or drive those hosts only when the user (or the task) explicitly asks for a remote check or deploy verification.

### Cursor agent browser (“Browser tabs”)

When an agent uses Cursor’s in-IDE browser, the chat may show a bare **Browser tabs** (or similar) tool chip with little explanation. That is **not**:

- a hung `npm` / Vite build,
- a stuck unit test run,
- or an authentication wait by default.

It is the agent listing or controlling IDE browser tabs (separate from your system Chrome). Prefer **`http://localhost:5173`** for those checks. MVP (`talia.celestyal.com`) may involve SSO — avoid it for routine layout/feature verification unless asked.

Agents should say in chat when they are about to use the IDE browser, and which URL (local vs remote).

## Staging Deployment (MiniPC)

Use the local deployment flow (tarball/scripts from laptop to MiniPC staging).  
For exact commands and options, use:

- `docs/ENVIRONMENTS-AND-DEPLOY.md` (primary)
- `docs/DEPLOYMENT.md` (operational details)
- `docs/AZURE-STAGING.md` (Azure VM stack details)

## Backend-Specific Workflow

For server schema/resolver/sync development conventions, use:

- `talia-server/DEVELOPMENT-GUIDE.md`

## Per-user persistence vs session state

| State | Scope | Where |
|---|---|---|
| Global criteria (date range e.g. `+60d`, duration, ship, composition, …) | **Per user** | `userProfileState.globalCriteria` (StatusBar save/load) |
| Last focus id | **Per user** | `userProfileState.lastFocusId` |
| Focus panel arrangement (Dockview layout) | **Per focus** (shared layout for that focus) | Focus row `layoutData.dockviewLayout` via explicit **Save Layout** |
| Panel full-width expand (↑ / tab double-click) | **Session only** | Framework: `talia-ui/src/lib/dockviewMaximize.js` (+ tab/Dashboard/CSS); not written to profile |

Role criteria remains a baseline; the user’s saved `globalCriteria` overlays it. Expand/restore must not persist into the user profile (exit maximize before focus save; sanitize on load). Do not reimplement expand or Dockview geometry CSS in focus panels, and do not call `api.layout()` to paper over sash resize — see `COMPONENT-STANDARDS.md` § Layout: Dockview and `.cursor/rules/talia-dockview-fullwidth-expand.mdc`.

## Notes

- Prefer project scripts over ad-hoc deployment commands.
- Keep component logic minimal and library-first; shared behaviors belong in shared hooks/config.
- Treat this file as the canonical workflow entry, not milestone history.
- Reminder: **local first** for build/test/browser; remote only when explicitly in scope (see above).

