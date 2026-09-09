# Multi-photo document capture (front and back)

Right now each document slot accepts a single photo, so an ID's back side can't be attached.

## What changes

- Every document slot accepts **multiple photos**, kept together under that one document.
- Photos of an ID show clear prompts: **Front** and **Back** as the first two shots, then any extra pages.
- Camera slots open the phone camera directly (rear camera), and the user can keep adding shots one after another.
- Each attached photo appears as a small thumbnail with its own remove button, plus a count like "2 photos attached".
- The review step shows how many photos were attached per document instead of just a tick.
- A document counts as complete once at least one photo is attached; for National ID and Guarantor ID a gentle note appears if only one side has been taken.

## Technical notes

- `DocumentUploadCard.tsx`: switch from a single `uploadedPath` string to `paths: string[]`, `onUploaded(path)` appending and `onRemove(path)`. Add `multiple` and `capture="environment"` on the file input, loop uploads with the existing 10 MB per-file check, and render signed-URL thumbnails via `createSignedUrls` on the `loan-documents` bucket. Optional `slotLabels={["Front","Back"]}` prop drives the guidance text.
- `Applications.tsx`: `uploads` state becomes `Record<string, string[]>`; handlers append/filter. The value written to `loan_applications.documents` becomes arrays per key (the `duplicate_override_reason` string key stays as-is). Step 4 review lists counts.
- Readers of `documents` (`LoanDetail.tsx`, `DisburseLoanDialog.tsx`) only read `duplicate_override_reason`, so they are unaffected; no database or storage changes needed.
