# Authentication and campus role setup

The app uses Supabase Auth for email/password identity and Postgres RLS for authorization. Public event discovery remains available without signing in. Registration requires a verified session. Roster access is limited to the event organizer, a campus administrator for that event's campus, or a platform administrator.

## Configure and deploy

1. Review `auth_hierarchy.sql` against the existing tables, then run it once in the Supabase SQL Editor. It assumes `public.users(id, email, role)`, `public.events(id, organizer_id, capacity, ...)`, and `public.registrations(id, user_id, event_id, ...)`. It replaces existing RLS policies and API grants on these app tables, so review any custom policy that must be retained before applying it.
2. Set Supabase Auth's site URL and allowed redirect URLs to the deployed frontend origin. Keep email confirmation enabled for production.
   Use a short access-token lifetime appropriate for the app; revoking or deleting a user does not invalidate already-issued access tokens until they expire.
3. Configure frontend build variables from `.env.example`. `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are public values; never put a secret/service-role key in the frontend.
4. Keep `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` configured on the Flask API as they are today. The API validates bearer tokens with Supabase Auth and forwards the user's JWT to PostgREST so RLS remains active.
5. Redeploy both frontend and API. Do not configure permissive legacy policies that re-grant anonymous access to users or registrations.

New accounts receive only the `student` profile role. Elevated access is never accepted from signup metadata or request payloads. Create a campus and assign memberships through a trusted administrator session/SQL workflow, for example:

```sql
insert into public.campuses (name) values ('North Campus') returning id;
-- Use the returned campus UUID and an existing auth.users UUID:
insert into public.campus_memberships (campus_id, user_id, role)
values ('CAMPUS_UUID', 'AUTH_USER_UUID', 'campus_admin');

-- Reserve platform-wide access for a trusted operator only:
insert into public.platform_roles (user_id, role)
values ('AUTH_USER_UUID', 'platform_admin');
```

Role hierarchy:

| Role | Scope | Access |
| --- | --- | --- |
| `student` | Own account | Browse events, register for events, see own registrations |
| `organizer` | Assigned campus and owned events | Create/manage events assigned to them and read those attendee rosters |
| `campus_admin` | Assigned campus | Manage campus events and read campus rosters |
| `platform_admin` | Whole platform | Manage/read all campus events and rosters |

`campus_memberships` and `platform_roles` are not writable through the public Data API. Assign or revoke elevated roles only through a trusted administrative process. Existing events without `campus_id` remain publicly browsable; attach them to a campus before assigning campus-scoped management.
