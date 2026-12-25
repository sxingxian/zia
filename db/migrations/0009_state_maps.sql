-- Zia 0009: maps of single states. The United States is too big for one map, so it comes state by state: US-NY.
-- (0008 belongs to ride sharing, which is merged separately.)

alter table app.map_packs drop constraint map_packs_country_check;
alter table app.map_packs add constraint map_packs_country_check check (country ~ '^([A-Z]{2}|US-[A-Z]{2})$');
