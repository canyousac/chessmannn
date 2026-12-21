// Content-free "campaigns changed" broadcast topic. Carries no campaign data,
// so a spoofed message can only cause a harmless re-read of the public RPC.
// Complements the promo_campaign_signals postgres_changes feed (DB trigger),
// which still works when the admin tab closes before broadcasting.
export const CAMPAIGN_BROADCAST_TOPIC = "fullpage-campaign-broadcast";
export const CAMPAIGN_BROADCAST_EVENT = "changed";
