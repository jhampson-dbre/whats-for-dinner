# Shared household state in the client

`App` takes an optional `household` session. With one, every screen reads and writes the shared records through `src/state/sharedHousehold.ts`. Without one, the app keeps using this browser's own saved data, exactly as before. The two never mix: shared mode does not read, change, import, or upload the browser's `whats-for-dinner.app-state` value.

## Connecting sign-in

```tsx
<App household={{ householdId, getAccessToken: async () => currentTokenOrNull }} />
```

Return a fresh access token, or `null` when the person must sign in again. Mount `App` once per signed-in person, with a React `key` that changes when the person changes, so one person's unsaved change can never be sent as another's. `src/main.tsx` does not pass a session yet; the sign-in work adds it.

## What the store guarantees

`createSharedHousehold(session)` exposes `getSnapshot`, `subscribe`, `refresh`, `commit`, `retry`, and `discardDraft`. Later screens should use these and not add their own persistence.

- **One revision.** Loading pins every page to one household revision and starts again if it changes midway.
- **Changed records only.** `commit(next, from)` compares `next` with the last saved records. `from` must be the `state` object that `next` was worked out from; if the state has moved on, the commit is refused as `stale`. Carry it, with the plan and slot ids, through any preview or confirmation.
- **Honest status.** `save` is `pending`, `saved`, `failed`, `signed-out`, `rejected`, or `conflict`. Edits made while a save is pending go out together in the next write. Every other unsaved state blocks new edits until the person decides.
- **Safe retry.** After a lost connection or a 5xx the write may have landed. `retry()` repeats it with the same idempotency key. `discardDraft()` reloads first.
- **No merging.** On a conflict, `state` is the household's version, `draft` is the unsaved change, and `base` is what the draft was made from. That is enough to show a comparison. Reapplying means making the change again from `state`.
- **Stale previews.** `serverVersion` changes whenever `state` is replaced from the server. Drop previews and controls built before it. Refresh runs on load, on return to the app, on request, and before each week, repair, or shopping confirmation.
- **Revoked access.** A 403 removes all household content from memory.

Unsaved changes live only in memory, so nothing about the household is left on a shared tablet. Leaving the page with one asks first.

## Limits that come from the records API

- Nothing can be deleted. A commit that would remove a meal, recipe, plan, or history entry is refused as `removal`. Reset, backup import, and replacing an untouched week are therefore not offered in shared mode; an overlapping week is repaired dinner by dinner.
- A write holds at most 100 records. Clearing compatibility checks is split across writes, always before the restriction or diner change that caused it. Anything else over the limit is refused as `too-large`, including confirming one week's shopping with 100 or more separate ingredients.
- Shopping is fixed once confirmed, so several trips per week need an API change.
- Records do not say who changed them, so a conflict cannot name the person.
