-- The privacy policy and terms shown beside the shift texts consent box.
-- Carriers expect both where consent is given. The public addresses and the
-- wording are settings rows (sms.privacy_url, sms.privacy_text, sms.terms_url,
-- sms.terms_text) that an owner or admin fills in. Crew cannot read settings,
-- so this function hands a signed-in person of the company just these values.
create or replace function public.text_policy_links()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(replace(s.key, 'sms.', ''), s.value), '{}'::jsonb)
  from public.settings s
  where s.company_id = private.current_company_id()
    and s.key in ('sms.privacy_url', 'sms.privacy_text', 'sms.terms_url', 'sms.terms_text')
$$;
revoke all on function public.text_policy_links() from public, anon;
grant execute on function public.text_policy_links() to authenticated;
