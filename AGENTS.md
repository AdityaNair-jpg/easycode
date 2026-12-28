# Guide for coding agents

## Commits

Make multiple small commits, even for the smallest changes, so a bug is easy to trace to the change that caused it.

- One change per commit. If the message needs an "and", split it
- Commit as you go, not all at once at the end
- Every commit should still type-check, so `git bisect` works
- Say what the change does in a short line, such as "Add a progress bar"
