-- Migration: 0058 - Orbiter enums
-- Purpose: Academy-side role/permission enums for the Admin + Orbiter foundation.
-- NOTE: enum values added here are deliberately NOT referenced in this file.
-- Postgres forbids using a newly added enum label in the same transaction, so
-- the structures that reference them live in the next migration.
-- Reversible: yes (see Down).

-- ORBITER joins the existing academy (organization) role hierarchy as a
-- non-member operational role: is_org_member() intentionally does not match it.
alter type public.org_role add value if not exists 'orbiter';

-- Membership lifecycle, independent from orbiter tournament access lifecycle.
do $$ begin
  create type public.member_status as enum ('active', 'suspended');
exception when duplicate_object then null; end $$;

-- Orbiter tournament-assignment lifecycle.
do $$ begin
  create type public.orbiter_access_status as enum ('active', 'expired', 'revoked');
exception when duplicate_object then null; end $$;

-- Tournament function surfaces an Orbiter can be granted, per assignment.
do $$ begin
  create type public.orbiter_permission as enum (
    'overview',
    'players',
    'checkin',
    'rounds',
    'standings',
    'playoff',
    'results'
  );
exception when duplicate_object then null; end $$;

-- Down:
-- drop type public.orbiter_permission;
-- drop type public.orbiter_access_status;
-- drop type public.member_status;
-- (org_role label 'orbiter' cannot be dropped; recreate the type to remove it)
