# Shared household state in the client

`App` takes an optional `household` session. With one, every screen reads and writes the shared records through `src/state/sharedHousehold.ts`. Without one, the app keeps using this browser's own saved data, exactly as before. The two never mix: shared mode does not read, change, import, or upload the browser's `whats-for-dinner.app-state` value.

## Connecting sign-in

`SessionGate` passes the session to `App`, or nothing when sign-in is not configured. `access` is the member list and tablet codes, which Household shows:

```tsx
<SessionGate>{(household, access) => <App household={household} access={access} />}</SessionGate>
```

- `getAccessToken` gives tokens for one person only (`accessTokenFor` in `src/session/session.ts`): `null` once that person is signed out or someone else has signed in, and an error when that is unknown, such as offline. The store asks for a renewed token once after a 401. `SessionGate` also remounts `App` when the person changes. Together these mean one person's change can never be sent as another's.
- `shoppingOnly` is true for someone who joined with a tablet code. `App` then leaves out every control except checking off shopping (`useCanEdit` in `src/ui/canEdit.ts`), and the store refuses any other commit as `shopping-only`. The server decides for itself, so this is only for the screens.
- `onUnsaved` reports an unsaved change and whether it was settled or lost. The callback given at mount is used throughout.

**When a session ends with an unsaved change**, the change is dropped with the rest of the household's data, and a notice says that the last change may not have been saved. It stays, across a new sign-in, until someone presses OK or the page is reloaded. Nothing more is sent for it, although a write already on its way may still land. The change is not kept for a later sign-in, because the next person to use a shared tablet may be someone else. Choosing Sign out with an unsaved change asks first.

## What the store guarantees

`createSharedHousehold(session)` exposes `getSnapshot`, `subscribe`, `refresh`, `commit`, `reapply`, `retry`, `settled`, `isSaved`, `discardDraft`, and `renew` (which supplies a newer token source). Later screens should use these and not add their own persistence.

- **One revision.** Loading pins every page to one household revision and starts again if it changes midway.
- **Changed records only.** `commit(next, from)` compares `next` with the last saved records. `from` must be the `state` object that `next` was worked out from; if the state has moved on, the commit is refused as `stale`. Carry it, with the plan and slot ids, through any preview or confirmation.
- **Honest status.** `save` is `pending`, `saved`, `failed`, `signed-out`, `rejected`, or `conflict`. Edits made while a save is pending go out together in the next write. Every other unsaved state blocks new edits until the person decides; trying one brings the notice back into view and keeps what was typed in a form.
- **Safe retry.** After a lost connection or a 5xx the write may have landed. `retry()` repeats it with the same idempotency key. `discardDraft()` reloads first.
- **Shopping marks go together.** When someone else saved first and the draft only marks shopping items, `mergeShoppingMarks` in `src/domain/sharedShopping.ts` puts those marks onto their version, and they are sent again without a question. It still becomes a conflict when both marked one ingredient differently, when the dinner or recipe an item was for has changed, or when a household rule such as a restriction has. A dinner counts as changed after any edit to its recipe, even its title. After five newer versions in a row, or when their version cannot be loaded, the mark waits as `failed` and can be retried.
- **No other silent merging.** On a conflict, `state` is the household's version, `draft` is the unsaved change, and `base` is what the draft was made from. That is enough to show a comparison. If `refreshFailed` is also set, the last check failed: `state` may be out of date, and is still `base` if the household's version never loaded. `reapply` is blocked until a refresh succeeds. `reapply(next, state)` saves a change reviewed against `state`; until it is accepted the draft stays. `commit` stays blocked, so an unrelated edit cannot replace the draft.
- **Stale previews.** `serverVersion` changes whenever `state` is replaced from the server. Drop previews and controls built before it. Refresh runs on load, on return to the app, on request, and before each week, repair, or shopping confirmation. While a failed or refused save waits for a decision, a refresh only checks access. While a conflict waits, it loads the household's version again, and the comparison says that it changed again. An expired sign-in found by a refresh is reported only as `refreshFailed`. `SessionGate` handles an ended session itself; if the server refuses even a renewed token, the gate treats that as a connection problem and keeps the session.
- **Screens that follow along.** While Shop or Today is open and visible, `useLiveUpdates` in `src/ui/useLiveUpdates.ts` checks for changes every 15 seconds, and every 2 minutes once the device has not been touched, and nothing has changed, for 5 minutes. Opening one of them, or touching an idle one, checks at once. A check is one request; only a new revision loads the household again. Plan, Recipes, and Household do not follow, because their previews and forms would be reset under someone's hands (one left open there while Shop follows is still reset, and Plan says so), and neither does Today while a dinner is being changed or given feedback.
- **Revoked access.** A 403 removes all household content from memory. The screen then says so, and its button starts over at sign-in, which takes a new code.
- **Reconnecting.** When the browser reports that it is online again, a `failed` save is retried once, and otherwise the household is refreshed. A conflict or a refused save still waits for a person.

## Saving a change after someone else's

On a conflict, `SaveConflict` shows this person's change beside the household's version, field by field, with what it was before. Nothing is saved until they choose. `reapplyChange(base, draft, current)` in `src/domain/unsavedChange.ts` works out what "save my change too" would save:

- Changes to different records or fields are both kept. Where both changed the same field, theirs is replaced only after both values were shown.
- It refuses, and says why, wherever putting the two together would be a guess: a dinner that one of them changed and the other cooked or recorded, two different edits of one restriction, cooking that started on a meal which now needs a check, a compatibility check made against other ingredients or restrictions, a second answer about the same dinner, a week on dates that are now planned, linked recipes or leftovers that both changed, or a shopping trip for a list that changed. The change is then made again from the household's version.
- A compatibility confirmation is kept only if it covered every restriction and ingredient in the result. Otherwise the meal needs a new check, and the comparison says how many do.

Unsaved changes live only in memory, so nothing about the household is left on a shared tablet. Leaving the page with one asks first where the browser supports that prompt; mobile browsers may not.

## Limits that come from the records API

- Nothing can be deleted. A commit that would remove a meal, recipe, plan, or history entry is refused as `removal`. Reset, backup import, and replacing an untouched week are therefore not offered in shared mode; an overlapping week is repaired dinner by dinner.
- A write holds at most 100 records. A long import, and answers to many compatibility checks, are split across writes that each hold whole meals with their recipes, so part of an import can be saved when the rest is not. Clearing compatibility checks is also split, always before the restriction or diner change that caused it. The items of a long new shopping list may also be saved ahead of the trip that refers to them. Anything else over the limit is refused as `too-large`.
- A meal cannot be unmarked as covering a leftover dinner while an unfinished dinner relies on it. The API would then refuse every save on those dinners. Choosing "Stop planning leftovers" in the leftover repair replaces them in the same save, so it is accepted.
- Leftovers are used by linking a dinner to them. Their record stays active; only changing the source dinner or correcting its feedback deactivates it, permanently.
- A shopping item's text and links are fixed once recorded, and so is every confirmed trip. Only whether the item is checked, unavailable, or spoils soon can change. A changed recipe adds new items.
- Every write compares the revision of the whole household, so two people who save different things at the same moment conflict. Shopping marks are put together by the client. For anything else, the second person is asked what to do.
- Nothing says which records a new revision changed, so following a change loads the whole household again: one request for each kind of record, and more for a kind with over 100.
- A conflict names the person who made the newest change to the affected records when the API gives one, and otherwise says that someone else did.
