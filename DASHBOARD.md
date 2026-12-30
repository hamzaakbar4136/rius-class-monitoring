# RIUS academic dashboard

## Rollout

1. Back up the Supabase database. On an existing installation with the RIUS tables and policies, open Supabase SQL Editor and run the whole file `supabase/dashboard.sql` in one query. The migration uses a transaction. On an empty database, run `supabase/schema.sql` first, then the dashboard migration, then provision the first administrator as described in `supabase/bootstrap-admin.sql`.
2. Keep the dashboard migration last if you reapply the base schema. It extends the policies, booking checks and role handling. The migration snapshots schedules currently stored in the database. Earlier overwritten versions cannot be recovered.
3. Deploy the application with the existing Supabase URL, browser key and server-only service key. Sign in as an administrator and open `/admin`. Confirm the expected timetable, assignments and teacher codes before recording attendance. Previously imported PDF schedules need to be reviewed and republished to include recovered periods.
4. For corrections that change a slot, section, room, subject code or teacher code, prefer a new effective date. Historical reports match attendance against the published schedule for each date using those fields. Retrospective edits can leave existing records unmatched. Use Excel export for the original incident records.

## Daily use

- The dashboard refreshes every 30 seconds while visible. Week starts Monday. Month and week include future scheduled periods. Completion is the proportion of scheduled periods checked. Ongoing uses Pakistan time. Enable alerts for changes in pending requests and absent counts while the dashboard is open.
- Choose a department or teacher before exporting. The status cards filter the detail list. Excel includes the filtered list plus summaries for the broader teacher and department selection. Use Print / PDF and select Save as PDF, or copy a summary to paste into WhatsApp.
- For imports choose the effective date and select all three PDFs or a spreadsheet. Inspect Review, Added and Removed. Confirm shared sessions or genuine exceptions before publishing. To restore a saved version choose Edit / restore, select the target effective date and publish after comparison.
- In Users, expand Manage roles and assignment. Assignments are initial filters and can be changed by a monitor. They do not restrict database access. Buildings come from room prefixes. Three-digit rooms use the leading digit as the floor. Labs and other named rooms may require manual filtering.
- Monitor attendance starts unchecked. Marking unchecked classes present leaves existing decisions intact. Corrections and undo queue locally. Keep the page open during connection loss and check that pending changes sync after reconnecting. Signing in or loading a fresh schedule needs internet.
- In Makeup approvals, approve a teacher request or use Absences → Arrange makeup. Direct bookings require a matching active teacher account. Entering proposal fields alone does not reserve a room. Approved bookings appear in monitoring. Mark the request completed when the makeup has been delivered. Use deactivation to retain accounts associated with booking history.

## Local checks

Run `node tests/academic.cjs`, `node tests/timetable.cjs` and `npm run build`. Run `node tests/timetable.cjs --december` with the three December PDFs in the project root. The optional database test uses an isolated PostgreSQL instance with simulated Supabase roles. Install it with `npm install --prefix .rius-tools --no-save @electric-sql/pglite` and run `node tests/dashboard-db.mjs`. No real login or database connection is used.
