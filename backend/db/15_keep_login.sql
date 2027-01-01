-- SAZY: a weak network no longer logs people out. Needs 01 to 14 first. Safe to run again.
-- family: every token that comes from one login. replaced_by: the token given in exchange for this one.
begin;
alter table login.refresh_tokens add column if not exists family uuid;
alter table login.refresh_tokens add column if not exists replaced_by uuid;
create index if not exists refresh_tokens_family on login.refresh_tokens (family);
commit;
select 'keep login ready' as result;
