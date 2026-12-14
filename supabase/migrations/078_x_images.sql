-- X Growth images: attach an uploaded image or a generated card to a draft; remember which scouted tweets had images. Safe to re-run.
alter table x_drafts  add column if not exists image_url  text;      -- public URL in the x-media bucket
alter table x_drafts  add column if not exists image_text text;      -- suggested headline for an image card
alter table x_scouted add column if not exists has_media  boolean not null default false;

insert into storage.buckets (id, name, public) values ('x-media', 'x-media', true) on conflict (id) do nothing;
drop policy if exists x_media_owner_write on storage.objects;
create policy x_media_owner_write on storage.objects for all
  using (bucket_id = 'x-media' and public.is_app_owner())
  with check (bucket_id = 'x-media' and public.is_app_owner());
