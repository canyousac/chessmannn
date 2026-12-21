# Phase 3 — Review Migrations

These are the Phase 3 database migrations, generated for **review only**. They are NOT auto-applied.

To apply against your Supabase project:

```bash
cp db/migrations/*.sql supabase/migrations/
supabase db push   # or via SQL editor in dashboard
```

## Order

1. `20260729000100_enums.sql`
2. `20260729000200_profiles_and_roles.sql`
3. `20260729000300_organizations.sql`
4. `20260729000400_clubs_players.sql`
5. `20260729000500_tournaments.sql`
6. `20260729000600_rounds_pairings_results.sql`
7. `20260729000700_player_round_state_history.sql`
8. `20260729000800_updated_at_triggers.sql`
9. `20260729000900_indexes_and_insert_guards.sql`
10. `20260729001000_bootstrap_default_org.sql`
11. `20260729001100_history_log_writer.sql`
12. `20260729001200_public_tournament_players.sql`
13. `20260729001300_player_lists.sql`
14. `20260729001400_player_archive.sql`
15. `20260729001500_events.sql`
16. `20260729001600_playoffs.sql`
17. `20260729001700_organization_logo.sql`
18. `20260803000100_registration_forms.sql`
19. `20260803000200_registrations.sql`
20. `20260803000300_public_registration.sql`
21. `20260803000400_organizer_registration_inbox.sql`
22. `20260803000500_registration_hardening.sql`
23. `20260803000600_registration_tournament_status_fix.sql`
24. `20260803000700_portable_public_token.sql`
25. `20260803000800_payment_foundation.sql`
26. `20260803000900_tournament_payment_settings.sql`
27. `20260803001000_registration_payments.sql`
28. `20260803001100_payment_verification.sql`
29. `20260803001200_payment_reporting.sql`
30. `20260804000100_registration_confirmation.sql`
31. `20260810000000_remove_ocr_subsystem.sql`
32. `20260811000000_registration_events_write_policy.sql`
33. `20260812000000_registration_payment_events_write_policy.sql`
34. `20260813000000_registration_number_on_approval.sql`
35. `20260814000000_paid_registration_single_approval.sql`
36. `20260815000000_notification_event_context.sql`
37. `20260816000000_notification_outbox.sql`
38. `20260817000000_notification_delivery_retry_metadata.sql`
39. `20260818000000_payment_reupload_state.sql`
40. `20260819000000_venue_details.sql`
41. `20260820000000_ticket_brand_and_submission_context.sql`
42. `20260821000000_in_app_notifications.sql`
43. `20260822000000_notification_center.sql`
44. `20260823000000_notification_center_latest_delivery.sql`
45. `20260824000000_notification_center_thread_attempts.sql`
46. `20260825000000_app_notification_dismissal.sql`
47. `20260826000000_registration_checkins.sql`
48. `20260827000000_public_tournament_checked_in.sql`
49. `20260828000000_registration_availability_source_of_truth.sql`
50. `20260829000000_tournament_scoped_registration_numbers.sql`
51. `20260830000000_public_tournament_registration_numbers.sql`
52. `20260831000000_notification_channel_settings_gate.sql`
53. `20260832000000_tournament_player_fields.sql`
54. `20260833000000_tournament_player_display.sql`
55. `20260834000000_tournament_checkin_display.sql`
56. `20260835000000_public_event_registration_index.sql`
57. `20260836000000_event_level_registration.sql`
58. `20260837000000_orbiter_enums.sql`
59. `20260838000000_academy_orbiter_foundation.sql`
60. `20260839000000_academy_orbiter_management.sql`
61. `20260850000000_payment_gateway_contract.sql`
62. `20260864000000_event_form_tournament_eligibility.sql`
63. `20260866000000_event_registration_entry_fee.sql`
64. `20260867000000_player_avatar.sql`
65. `20260868000000_player_avatar_autoassign.sql`
66. `20260869000000_public_status_venue_alignment.sql`
67. `20260870000000_public_status_register_path.sql`
68. `20260871000000_public_status_venue_matches_landing.sql`
69. `20260877000000_player_lichess_accounts.sql`
70. `20260878000000_online_tournament_mode.sql`
71. `20260886000000_event_entry_sync_on_approval.sql`
