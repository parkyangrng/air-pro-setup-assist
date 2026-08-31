# AIR Pro Setup Assist

A Chrome Manifest V3 side-panel extension that follows the architecture of the supplied `AIR_onboarding` extension and adapts it to the AIR Pro / Nova APIs observed in the supplied Paladar HAR.

The setup flow is:

1. Name the agent.
2. Add the company website and create the AIR Pro agent.
3. Select and add website FAQ, reservation, and food-order skills.
4. Find an active Google Calendar connection and create the reservation skill.
5. Test the included dummy order backend and create a food-order skill, optionally with a real AIR custom action.
6. Select a phone number and publish, or explicitly publish without a number.

After a successful **Connect number & publish** action, the side panel displays an orange confetti celebration. It then navigates the existing AIR Pro website tab to the new agent profile and refreshes the page with cache bypass. Publishing without a phone number does not trigger the celebration or redirect.

The side panel can toggle between **Setup Assist** and **Chat**. Chat reports progress, routes setup requests, lists live agents from Nova, handles `describe the <agent name>`, opens agent profiles, and can use Claude for other free-form conversation. Assistant replies print progressively and the conversation stays scrolled to the newest text. When a user asks to set up a new agent, chat asks permission before resetting the local wizard and handing off to Setup Assist at step 1. Account-changing actions remain in Setup Assist and run immediately when their buttons are selected.

The interface uses RingCentral-inspired orange branding across the launcher, side panel, controls, chat bubbles, and debug window.

After agent creation, the persistent **Open agent profile** shortcut opens:

```text
https://assistant.ringcentral.com/workers/{workerId}/details/{versionId}/settings/profile
```

Both IDs come from the create-assistant API response; no worker or version ID is hard-coded.

## Claude conversation engine

Open **Chat → Claude conversation engine**, provide an Anthropic API key, choose a model, and enable the engine. The default is `claude-sonnet-4-20250514`, and the model ID remains editable.

- The key is stored separately in `chrome.storage.local`, not in setup or chat state.
- The key and message content never appear in the debug log.
- Chat messages are sent to Anthropic only when Claude is enabled.
- `list agents` and `describe the <agent name>` always use Nova directly, even when Claude is enabled.
- Claude receives only a small non-secret setup-status summary and recent conversation turns.

To disable Claude, clear the checkbox and save. Deterministic setup commands continue to work without Claude.

## Agent chat commands

- `list agents` — calls `GET /ai/nova/v1/accounts/~/assistants` and shows names, IDs, versions, and publish status.
- `describe the Paladar` — resolves the agent by name, loads its versions, and reports its current profile, greeting, language, scope, and available skill names.
- `open agent profile` — opens the created agent using its response IDs.
- `show setup status`, `configure reservation`, `configure food orders`, `connect a phone number`, and `open debug` remain available.

## Debug window

Use the `⌘` button in the side-panel header or ask chat to open debug. The separate popup window shows:

- whether a session token is available;
- token length, capture time, and sanitized source URL—but never token contents;
- API method, Nova path, response status, latency, and concise errors;
- authentication and extension lifecycle events.

Debug state is stored in `chrome.storage.session` and clears when the browser session ends. Request bodies and response bodies are intentionally excluded because they may contain customer information.

## What came from the Paladar HAR

The extension implements the successful request sequence recorded for Paladar:

- `POST /ai/nova/v1/accounts/~/assistants`
- `POST /ai/nova/v1/accounts/~/assistants/{assistantId}/agents` for `PublicRAG`
- `GET /ai/nova/v1/integration/connections`
- `POST /ai/nova/v1/accounts/~/assistants/{assistantId}/agents` for `HybridAction`
- `POST /ai/nova/v1/accounts/~/phone-numbers/search`
- `POST /ai/nova/v1/accounts/~/assistants/{assistantId}/versions/{versionId}/publish`

The reservation skill uses the six Google Calendar actions seen in the HAR: Create Event, List Calendars, Cancel Event, Get Event, Free/Busy, and Search Events. IDs are isolated in `shared/payload-builders.js` so they can be updated if RingCentral changes the catalog.

No HAR cookies, bearer tokens, verification tokens, secret keys, account IDs, connection IDs, assistant IDs, deployment IDs, phone numbers, or personal profile data are copied into this project.

## Install the extension

1. Open `chrome://extensions` in Chrome 116 or later.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this `air-pro-setup-assist` folder.
5. Open and sign in to `https://assistant.ringcentral.com/`.
6. Refresh that page once after installing so the token-capture content script loads.
7. Click **AIR Pro setup** on the page or the extension toolbar icon.

The extension observes the bearer token already used by the AIR Pro page. It stores the token only in `chrome.storage.session`, which clears on browser restart. It never stores the token in local setup state or logs it.

## Run the dummy order backend

The demo backend uses only Node.js built-ins:

```bash
cd mock-order-backend
npm start
```

It listens on `http://127.0.0.1:8787` and provides:

- `POST /orders` — accept a demo pickup order
- `GET /orders` — list in-memory orders
- `GET /health` — health check
- `GET /openapi.json` — the custom-integration contract

Orders are intentionally in memory and disappear when the process stops.

### Important production boundary

RingCentral's cloud cannot call `127.0.0.1`. To let a live AIR Pro agent submit orders:

1. Deploy the dummy API or the restaurant order API on a public HTTPS host.
2. Change the server URL in `mock-order-backend/openapi.json`.
3. Import that OpenAPI document as an AIR Pro custom integration and create a connection.
4. In setup step 5, paste the resulting service name, action ID, and connection ID.
5. Recreate the order skill so it contains the connected integration tool.

Without those three identifiers, step 5 creates a clearly labeled tool-less demo skill. It can collect and confirm order details but must not claim that it wrote to a production backend.

## Safety and behavior

- Setup buttons write directly to RingCentral without opening a browser confirmation dialog.
- API paths are constrained to the Nova API root and reject absolute or traversal paths.
- Phone publishing first fetches the current version and PBX deployment instead of hard-coding IDs.
- “Published” and “phone-connected” are stored as separate states.
- Confetti and agent-profile refresh run only when both publish and phone assignment succeed.
- RingCentral license errors are surfaced verbatim. The Paladar sample returned “No available licenses to assign number(s)” for number assignment, then successfully published without a number.
- Reset removes only the extension's local wizard state. It does not delete remote RingCentral resources.

## Validate

```bash
npm test
npm run validate
```

## Project structure

```text
background.js                 session token + Nova API relay
content/token-capture.js      MAIN-world Authorization observer
content/content.js            token bridge + floating launcher
debug/                        sanitized popup diagnostics
shared/payload-builders.js    HAR-derived request payloads
sidepanel/                    setup/chat toggle and six-step setup UI
mock-order-backend/           local demo API + OpenAPI contract
tests/                        payload and package validation
```

## Known assumptions

- The project targets the AIR Pro surface at `assistant.ringcentral.com`, not the older AIR surface at `service.ringcentral.com`.
- Google Calendar action IDs match the supplied HAR and may be tenant/catalog-version dependent.
- Google OAuth is completed in AIR Pro's integration UI. The extension discovers and uses an existing connection; it does not intercept OAuth credentials.
- The Nova API is an observed private product API and may change without notice. Errors are surfaced without silently falling back to guessed payloads.
