# Formline principles

Copy this into the new repo.

**Principle:** From day one, the repository enforces the rules. Do not rely on the next agent, or the next review, to remember them.

1. **Repo is law.** Chat, memory, and other models are input. Code, tests, and locked docs decide.

2. **Owner decides product. Agents implement.** If intent is ambiguous, stop and ask. Do not invent a default.

3. **Authorize in gates.** Docs first. Then docs OK. Then implementation OK for one slice. Docs OK is not code OK.

4. **One slice at a time.** Small authorized moves. No “while you’re here.”

5. **Start with zero exceptions.** A clean repo has no legacy violations. Do not create allowlists “just in case.” If a rule cannot hold, change the rule with owner OK. Do not quietly exempt a file.

6. **Encode architecture as tests.** Layer rules, money rules, data-integrity rules, import rules. Same check, same fail. A comment cannot stop the next agent; a red test can.

7. **Reviews must be checkable.** Every material claim needs a path, a test, or a pasted run. If it cannot be re-checked, it is opinion.

8. **External reviews are not orders.** Verify against the checkout. If reviewers conflict, repo evidence wins. Stop wording loops.

9. **CI is the merge seatbelt.** Analyze + test on every PR. Local agent say-so is not enough.

10. **Agents do not run the irreversible buttons.** Owner runs tests, commits, merges, deploys. Never claim a check passed unless that run was actually seen.

11. **Tripwire, not proof.** Structural scans catch common agent mistakes. Write down what they cannot see. Do not pretend they are full enforcement.

12. **Durable truth over chat.** Handover lives in the repo. New chats start from those docs, not from yesterday’s conversation.

13. **Keep briefs boring and complete.** Trigger, preconditions, transaction, side effects, failure, recovery, evidence. Then a pass/fail table.

14. **Audit later with caps, if needed.** Cheap signals first. Rank findings. Stop at a finding/pass limit. Speculative items are not work. On a clean repo, prevention comes first; audit is for drift, not for day one.
