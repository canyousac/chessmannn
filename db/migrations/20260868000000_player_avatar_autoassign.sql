-- Migration: automatic IP-as-Logo avatar assignment
-- Purpose: every new player row gets one avatar from the mirrored 60-image pool
-- regardless of which path created it (organizer form, CSV import, or the
-- registration-approval function public.registration_resolve_player, which
-- inserts players in SQL and therefore bypassed application-side assignment).
-- The slug is chosen once at insert time and never changes afterwards.

create or replace function public.players_assign_avatar()
returns trigger
language plpgsql
as $$
declare
  pool text[] := array[
    'a5-carrying-whale',
    'airedale-terrier-dog',
    'alpaca',
    'amber-beetle-knight',
    'armadillo',
    'aurora-seal-spirit',
    'axolotl',
    'axolotl-glaucous',
    'baby-giraffe',
    'baby-hippopotamus',
    'baby-koala',
    'baby-narwhal',
    'baby-octopus',
    'baby-panda',
    'baby-pangolin',
    'baby-sea-turtle',
    'baby-sloth',
    'baby-tapir',
    'baby-zebra',
    'badger',
    'barking-deer',
    'bear-bean-head-right',
    'bear-close-set-eyes-left',
    'bear-moss-gray',
    'bigfin-reef-squid',
    'black-lop-rabbit',
    'bottlenose-dolphin',
    'brown-chick',
    'brown-duckling',
    'brown-river-otter',
    'butterfly',
    'cat-rounded-calibration',
    'chameleon',
    'chameleon-coral',
    'classic-fawn',
    'cloud-koi-familiar',
    'cloud-snail',
    'crystal-mole',
    'donkey',
    'ember-salamander-monk',
    'firefly',
    'flamingo',
    'fox-terracotta',
    'goose',
    'hedgehog-lavender',
    'horse',
    'kangaroo',
    'kiwi-bird',
    'lantern-jellyfish-charcoal',
    'leaf-sheep-sea-slug',
    'lemur',
    'lion-cub',
    'mole-cricket',
    'monkey',
    'monkey-face-orchid',
    'old-english-sheepdog',
    'orca',
    'panda-curator',
    'parrot',
    'pelican'
  ];
begin
  if new.avatar_slug is null then
    new.avatar_slug := pool[1 + floor(random() * array_length(pool, 1))::int];
  end if;
  return new;
end;
$$;

drop trigger if exists trg_players_assign_avatar on public.players;
create trigger trg_players_assign_avatar
  before insert on public.players
  for each row execute function public.players_assign_avatar();

-- One-time backfill for rows created before this trigger existed.
update public.players
set avatar_slug = (
  array[
    'a5-carrying-whale',
    'airedale-terrier-dog',
    'alpaca',
    'amber-beetle-knight',
    'armadillo',
    'aurora-seal-spirit',
    'axolotl',
    'axolotl-glaucous',
    'baby-giraffe',
    'baby-hippopotamus',
    'baby-koala',
    'baby-narwhal',
    'baby-octopus',
    'baby-panda',
    'baby-pangolin',
    'baby-sea-turtle',
    'baby-sloth',
    'baby-tapir',
    'baby-zebra',
    'badger',
    'barking-deer',
    'bear-bean-head-right',
    'bear-close-set-eyes-left',
    'bear-moss-gray',
    'bigfin-reef-squid',
    'black-lop-rabbit',
    'bottlenose-dolphin',
    'brown-chick',
    'brown-duckling',
    'brown-river-otter',
    'butterfly',
    'cat-rounded-calibration',
    'chameleon',
    'chameleon-coral',
    'classic-fawn',
    'cloud-koi-familiar',
    'cloud-snail',
    'crystal-mole',
    'donkey',
    'ember-salamander-monk',
    'firefly',
    'flamingo',
    'fox-terracotta',
    'goose',
    'hedgehog-lavender',
    'horse',
    'kangaroo',
    'kiwi-bird',
    'lantern-jellyfish-charcoal',
    'leaf-sheep-sea-slug',
    'lemur',
    'lion-cub',
    'mole-cricket',
    'monkey',
    'monkey-face-orchid',
    'old-english-sheepdog',
    'orca',
    'panda-curator',
    'parrot',
    'pelican'
  ])[1 + floor(random() * 60)::int]
where avatar_slug is null;

-- Rollback:
-- drop trigger if exists trg_players_assign_avatar on public.players;
-- drop function if exists public.players_assign_avatar();
