-- Step 26: a client may be saved without any phone (D-25). The notebook has children whose
-- parent's number is not written down yet; they still train and pay, so they go on file now and the
-- staff add the number later. The list and the card show them in red with the reason.
--
-- Nobody can be messaged without a number, so the reminder lists leave such a client out (the
-- WhatsApp link needs a phone, and one row without it must not break a whole screen). They still
-- count as debtors and show their status everywhere else.

alter table public.clients drop constraint clients_phone_or_parent;

comment on column public.clients.phone is
  'The client''s own phone (+77XXXXXXXXX). Null for a child reminded through the parent, or for a '
  'client whose number is not known yet (D-25): neither a phone nor a parent then.';

-- As in *_today_screen.sql, plus: only a client someone can be messaged at.
create or replace function public.reminders_due(
  p_today date default (now() at time zone 'Asia/Almaty')::date
)
returns table (
  client_id uuid,
  payment_id uuid,
  kind text,
  ends_on date
)
language sql
stable
set search_path = ''
as $$
  with settings as (
    select s.reminder_days from public.settings s limit 1
  ),
  due as (
    select
      cs.client_id,
      cs.payment_id,
      public.reminder_kind_for(cs.days_left, st.reminder_days) as kind,
      cs.ends_on
    from public.client_status(p_today) cs
    join public.clients c on c.id = cs.client_id
    cross join settings st
    where c.archived_at is null
      and cs.payment_id is not null
      and (c.phone is not null or c.parent_id is not null)
  )
  select d.client_id, d.payment_id, d.kind, d.ends_on
  from due d
  where d.kind is not null
    and not exists (
      select 1 from public.reminder_events re
      where re.payment_id = d.payment_id and re.kind = d.kind
    );
$$;

-- As in *_families_followup.sql, plus: the overdue tab lists only clients with a number.
create or replace function public.reminders_screen(
  p_tab text,
  p_today date default (now() at time zone 'Asia/Almaty')::date,
  p_date date default null,
  p_staff_id uuid default null,
  p_limit integer default 300
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_limit integer := greatest(least(coalesce(p_limit, 300), 1000), 0);
  v_day date := coalesce(p_date, p_today);
begin
  if p_tab = 'today' then
    return jsonb_build_object(
      'context', public.reminder_context(),
      'due', coalesce((
        select jsonb_agg(
          public.reminder_contact_json(c, pa, g.name, g.default_price, r.payment_id, r.kind, r.ends_on)
          order by r.ends_on, lower(c.last_name), lower(c.first_name), c.id
        )
        from public.reminders_due(p_today) r
        join public.clients c on c.id = r.client_id
        left join public.parents pa on pa.id = c.parent_id
        left join public.groups g on g.id = c.group_id and g.archived_at is null
      ), '[]'::jsonb),
      'opened', coalesce((
        select jsonb_agg(
          public.reminder_event_json(e, ob.full_name, mb.full_name)
            || jsonb_build_object(
              'last_name', c.last_name,
              'first_name', c.first_name,
              'parent_id', pa.id,
              'parent_name', pa.name
            )
          order by e.opened_at desc, e.id
        )
        from public.reminder_events e
        join public.clients c on c.id = e.client_id and c.deleted_at is null
        left join public.parents pa on pa.id = c.parent_id
        join public.staff ob on ob.id = e.opened_by
        left join public.staff mb on mb.id = e.marked_sent_by
        where e.opened_at >= (p_today::timestamp at time zone 'Asia/Almaty')
          and e.opened_at < ((p_today + 1)::timestamp at time zone 'Asia/Almaty')
      ), '[]'::jsonb)
    );
  elsif p_tab = 'overdue' then
    return jsonb_build_object(
      'context', public.reminder_context(),
      'overdue', coalesce((
        select jsonb_agg(o.row_json order by o.ends_on desc, o.sort_last, o.sort_first, o.id)
        from (
          select
            c.id,
            cs.ends_on,
            lower(c.last_name) as sort_last,
            lower(c.first_name) as sort_first,
            public.reminder_contact_json(
              c, pa, g.name, g.default_price, cs.payment_id, 'overdue', cs.ends_on
            ) || jsonb_build_object(
              'event',
              case when e.id is null then null
                   else public.reminder_event_json(e, ob.full_name, mb.full_name) end
            ) as row_json
          from public.client_status(p_today) cs
          join public.clients c on c.id = cs.client_id
          left join public.parents pa on pa.id = c.parent_id
          left join public.groups g on g.id = c.group_id and g.archived_at is null
          left join public.reminder_events e
            on e.payment_id = cs.payment_id and e.kind = 'overdue'
          left join public.staff ob on ob.id = e.opened_by
          left join public.staff mb on mb.id = e.marked_sent_by
          where cs.status = 'expired' and c.archived_at is null
            and (c.phone is not null or c.parent_id is not null)
          order by cs.ends_on desc, lower(c.last_name), lower(c.first_name), c.id
          limit v_limit
        ) o
      ), '[]'::jsonb)
    );
  elsif p_tab = 'history' then
    return jsonb_build_object(
      'events', coalesce((
        select jsonb_agg(h.row_json order by h.opened_at desc, h.id)
        from (
          select
            e.id,
            e.opened_at,
            public.reminder_event_json(e, ob.full_name, mb.full_name)
              || jsonb_build_object('last_name', c.last_name, 'first_name', c.first_name)
              as row_json
          from public.reminder_events e
          join public.clients c on c.id = e.client_id and c.deleted_at is null
          join public.staff ob on ob.id = e.opened_by
          left join public.staff mb on mb.id = e.marked_sent_by
          where e.opened_at >= (v_day::timestamp at time zone 'Asia/Almaty')
            and e.opened_at < ((v_day + 1)::timestamp at time zone 'Asia/Almaty')
            and (p_staff_id is null or e.opened_by = p_staff_id or e.marked_sent_by = p_staff_id)
          order by e.opened_at desc, e.id
          limit v_limit
        ) h
      ), '[]'::jsonb),
      'staff', coalesce((
        select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) order by s.full_name, s.id)
        from public.staff s
      ), '[]'::jsonb)
    );
  end if;
  raise exception 'invalid_tab' using errcode = '22023';
end;
$$;

-- As in *_families.sql, plus: the preview client has a number.
create or replace function public.reminder_settings_screen(
  p_today date default (now() at time zone 'Asia/Almaty')::date
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'context', public.reminder_context(),
    'preview', (
      select public.reminder_contact_json(
        c, pa, g.name, g.default_price, cs.payment_id, null, cs.ends_on
      )
      from public.clients c
      join public.client_status(p_today) cs on cs.client_id = c.id
      join public.groups g on g.id = c.group_id and g.archived_at is null
      left join public.parents pa on pa.id = c.parent_id
      where c.archived_at is null and cs.payment_id is not null
        and (c.phone is not null or c.parent_id is not null)
      order by lower(c.last_name), lower(c.first_name), c.id
      limit 1
    )
  );
$$;
