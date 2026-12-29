# Architecture rules

- Public learning-track membership uses a narrowly scoped, fixed-search-path database helper that returns only publication eligibility; this avoids invoking private administrator checks through parent-table policies.
- Anonymous and authenticated review reads use separate policies so public readers never execute private role checks.
- Anonymous reads of `service_providers` use column grants that exclude contact email and phone, and public queries select `PROVIDER_PUBLIC_COLUMNS`; a new public column needs both, because `select('*')` without a session is denied.
- `drizzle-kit` stays on 0.31 or later, because older versions lack the `generate` command that database changes rely on.
