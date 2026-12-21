-- Migration: 0001 - Enums and reference types
-- Purpose: Create all enum types used across the schema.
-- Reversible: yes (drop types in reverse order).

create type public.app_role as enum ('admin', 'organizer', 'viewer');
create type public.org_kind as enum ('club', 'school', 'federation', 'academy', 'other');
create type public.org_role as enum ('owner', 'admin', 'member');
create type public.player_type as enum ('generic', 'fide', 'cfc');
create type public.pairing_system as enum ('dutch_swiss', 'round_robin', 'manual');
create type public.tournament_status as enum ('draft', 'registration', 'running', 'finished', 'archived');
create type public.round_status as enum ('pending', 'paired', 'in_progress', 'completed');
create type public.result_code as enum ('1-0', '0-1', '0.5-0.5', 'bye', 'forfeit_w', 'forfeit_b', 'unplayed');

-- Down:
-- drop type public.result_code;
-- drop type public.round_status;
-- drop type public.tournament_status;
-- drop type public.pairing_system;
-- drop type public.player_type;
-- drop type public.org_role;
-- drop type public.org_kind;
-- drop type public.app_role;
