# Payment components

- Payment QR selection uses a browser-only image editor and uploads the selected pixels through the existing organization upload/save flow; no separate crop metadata can diverge from the payer image.
- The status page shows CompletePaymentScreen for PayU resumes, due manual (QR/bank) payments (payKind="manual") and manual proofs awaiting verification (stage="review"); the manual button only opens the existing proof-upload step and review is display-only, so organizer verification is unchanged.
- Participant phone and desktop payment layouts reuse PaymentQrImage for QR enlargement and downloads; the viewer keeps its download action outside the scrolling image region so short screens cannot hide it.
