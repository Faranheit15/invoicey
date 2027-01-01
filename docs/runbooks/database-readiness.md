# Database readiness and existing daily cron

Invoicey uses its existing Vercel Cron schedule, `0 6 * * *` (11:30 IST),
on `/api/cron/keep-alive`. Hobby cron execution can be delayed within the
scheduled hour. It is not a guarantee of uptime, and missed runs are not
automatically retried. Do not increase the schedule or add another warmer.

Set `CRON_SECRET` as a private Production environment variable in Vercel.
Vercel supplies it as a Bearer token. The route returns 401 without a valid
secret, 503 on connection or ping failure, and `{"ok":true}` only after
the database answers a ping. It reads no invoice collection and never
returns or logs invoice counts. Atlas Free clusters pause after 30 days
of inactivity with zero connections; a genuine connected ping is enough
for this check. A paused cluster may need manual resumption.

Inspect the existing production cron's runtime logs within the plan's
retention window; a log saying `MongoDB connected` alone is not proof
that the ping succeeded. The fixed message `Keep-alive DB check succeeded`
confirms the ping. If it fails, check the fixed connect/ping category,
not raw errors, user records, credentials or counts.

The public `/api/health` still returns the same status and three boolean
check categories. Its database connect-plus-ping deadline remains two
seconds; the losing connection is shared rather than cancelled. A single
503 followed by a 200 does not establish that Atlas was paused. Look at
the new fixed-category logs (`Health DB check deadline: connect`,
`Health DB check deadline: ping`, or `Health DB check failed: setup/connect/ping`).
They distinguish which stage had not finished; they do not establish a
network or provider root cause. Do not report readiness as healthy on a
failed ping. Investigate repeat failures without adding probe traffic.
