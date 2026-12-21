// Online Tournaments, Phase 6 — invalidation entry point for live-game
// authorization.
//
// Lifecycle modules (provisioning, participation, account permissions) need to
// say "this player's, or this tournament's, remembered authorization is no
// longer valid" without taking on any gameplay concern. They import this thin
// module; the caches themselves stay where the authorization rules live.

export {
  forgetAuthorizedPlayer,
  forgetPlayerAuthorizations,
  forgetTournamentAuthorizations,
} from "@/services/online/boardGame.server";
