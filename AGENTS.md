# Architecture rules

- Public learning-track membership uses a narrowly scoped, fixed-search-path database helper that returns only publication eligibility; this avoids invoking private administrator checks through parent-table policies.
- Anonymous and authenticated review reads use separate policies so public readers never execute private role checks.