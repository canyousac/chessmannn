# Registration rules

- Edit Form reuses the feedback builder's scoped question-row and picker styles, with registration-specific field icons; existing registration properties, engine mutations, system-field safeguards and workspace saving remain authoritative.
- Edit Form's participant preview reuses RegistrationPreview and the shared renderer/compiler with local-only answers and validation; phones show the editor only — the Edit/Preview switch is not rendered below the 768px mobile breakpoint, mirroring the feedback builder — and Restart remounts controls without touching the organizer draft or submission services.

- The form workspace saves with the shared FloatingSaveBar (no header save button); the layout renders it after the Outlet on every tab, and Discard reverts the shared draft to the saved form via `editor.discard`.

- RegistrationWorkspaceHeader reuses CenterTitleRow for both screen sizes; the editor retains all Save and Share behavior so presentation cannot fork workflow.

- Form details renders deletion last; the layout owns its mutation and confirmation dialog, shared through the editor context to preserve deletion safeguards.

- Confirmed status pages use one responsive StatusConfirmation presentation with scoped styles and the existing payload/action helpers, so the layout cannot fork payment or registration truth.
- Status-page avatars reuse PlayerAvatar and disclose only the saved avatar slug via a server-only lookup bound to the validated registration token; player records stay private.
- Entries summary colors divide by tournament; unassigned entries keep Event Players' striped amber treatment, never a tournament tone.
- Attendee previews keep saved player avatars (incl. parent-entry links); unlinked pending entries use stable unused library pictures — no initials, no new players, approval unchanged.
- Register-another-player links preserve the originating path and use an explicit fresh-player marker to bypass completed resume snapshots; refresh and payment-resume links unchanged.
- Event and token registration landings share form-token branding and attendee queries, so alternate entry URLs cannot omit host details or player counts.

- Public registration sharing uses one shared control for QR, download, copy, open and close/reopen, so every entry point behaves consistently.
- Registration Details: no public preview; Content shares the Markdown editor and event/branding saves to keep stored/public formatting aligned.
- Full-page registration review preserves merged audit trails, guarded mutations, parent payments and shared refunds; presentation cannot fork workflow truth.
- Shared registration links use shareableRegistrationPath: tournament forms are `/t/<slug>/register` (slug→token resolved server-side, published or closed only), event forms `/register/event/<slug>`; `/register/<token>` keeps working. Both routes render the shared PublicRegistrationFlow.
- Share cards (public page and registration form) can rename the link: ShareLinkEditor edits the tournament/event slug through the existing update functions (manager-only via useEditShareSlug); duplicates surface as SLUG_TAKEN_MESSAGE.
- Public landing right-column groups fit beside the banner by measured banner height (250–720px clamp), with unframed wrappers preserving natural group heights; overflow goes to `.below` on desktop (above 1000px), while mobile retains its existing card stack.
- The phone field's country code is a fixed, non-editable chip over the input and never part of its value; the text inset is applied inline because the registration shell's scoped field-grid rule flattens input padding, so a utility class cannot move the caret or placeholder clear of the chip's divider.
- Photo is a palette preset that saves an image-only `file` field (no new DB field type); the renderer picks the photo control via isPhotoField, public pages upload through server-issued signed slots in the private payment-proofs bucket under `<org>/photos/<form>/`, both submit paths reject photo paths outside that form's prefix, organizers view via signed URLs and self-edit keeps the stored photo.
- The palette's Custom field preset opens CustomFieldForm and adds a field via addCustomField (registered answer types only), so organizer-named fields reuse existing types and need no schema change.
