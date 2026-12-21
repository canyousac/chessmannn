-- Migration: unique player avatars within an organization
-- Purpose: the random draw in players_assign_avatar() can give two players in
-- the same organization (and therefore the same standalone tournament or
-- event) the identical picture. The trigger now prefers a pool entry that no
-- other player in the same organization already has, falling back to a random
-- draw only when all 60 pool entries are taken.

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
  free text[];
begin
  if new.avatar_slug is null then
    select array(
      select slug
      from unnest(pool) as slug
      where not exists (
        select 1
        from public.players p
        where p.organization_id = new.organization_id
          and p.avatar_slug = slug
      )
    ) into free;

    if coalesce(array_length(free, 1), 0) > 0 then
      new.avatar_slug := free[1 + floor(random() * array_length(free, 1))::int];
    else
      -- Pool exhausted for this organization (more than 60 players): fall
      -- back to a random draw, duplicates are unavoidable.
      new.avatar_slug := pool[1 + floor(random() * array_length(pool, 1))::int];
    end if;
  end if;
  return new;
end;
$$;

-- One-time re-assignment: give every player a picture no other player in the
-- same organization has, keeping existing unique assignments untouched. Rows
-- are processed one at a time so earlier re-assignments are visible to later
-- ones within the same organization.
do $$
declare
  pool text[] := array[
    'a5-carrying-whale','airedale-terrier-dog','alpaca','amber-beetle-knight',
    'armadillo','aurora-seal-spirit','axolotl','axolotl-glaucous','baby-giraffe',
    'baby-hippopotamus','baby-koala','baby-narwhal','baby-octopus','baby-panda',
    'baby-pangolin','baby-sea-turtle','baby-sloth','baby-tapir','baby-zebra',
    'badger','barking-deer','bear-bean-head-right','bear-close-set-eyes-left',
    'bear-moss-gray','bigfin-reef-squid','black-lop-rabbit','bottlenose-dolphin',
    'brown-chick','brown-duckling','brown-river-otter','butterfly',
    'cat-rounded-calibration','chameleon','chameleon-coral','classic-fawn',
    'cloud-koi-familiar','cloud-snail','crystal-mole','donkey',
    'ember-salamander-monk','firefly','flamingo','fox-terracotta','goose',
    'hedgehog-lavender','horse','kangaroo','kiwi-bird',
    'lantern-jellyfish-charcoal','leaf-sheep-sea-slug','lemur','lion-cub',
    'mole-cricket','monkey','monkey-face-orchid','old-english-sheepdog','orca',
    'panda-curator','parrot','pelican'
  ];
  dup record;
  free text[];
begin
  for dup in
    select p.id, p.organization_id
    from public.players p
    where exists (
      select 1
      from public.players q
      where q.organization_id = p.organization_id
        and q.avatar_slug = p.avatar_slug
        and q.id <> p.id
    )
    order by p.organization_id, p.created_at
  loop
    -- Keep the earliest row of each duplicated slug; reassign only the rest.
    if exists (
      select 1
      from public.players q
      where q.organization_id = dup.organization_id
        and q.avatar_slug = (select avatar_slug from public.players where id = dup.id)
        and q.created_at < (select created_at from public.players where id = dup.id)
    ) then
      select array(
        select slug
        from unnest(pool) as slug
        where not exists (
          select 1
          from public.players p
          where p.organization_id = dup.organization_id
            and p.avatar_slug = slug
            and p.id <> dup.id
        )
      ) into free;

      if coalesce(array_length(free, 1), 0) > 0 then
        update public.players
        set avatar_slug = free[1 + floor(random() * array_length(free, 1))::int]
        where id = dup.id;
      end if;
    end if;
  end loop;
end;
$$;

-- Rollback: restore the previous random-draw function from
-- 20260868000000_player_avatar_autoassign.sql.
