# Reviewer agents

Agent definitions copied from [msitarzewski/agency-agents](https://github.com/msitarzewski/agency-agents) at commit `83294689da3832c0a9f223221148c411fd3eacc0`, under the MIT license in `LICENSE-agency-agents`. Claude Code picks up agents in this folder automatically.

| Agent | Use it to |
| --- | --- |
| `code-reviewer.md` | Review a change for correctness, security, maintainability, and tests |
| `security-architect.md` | Threat-model a feature and check access rules, sign-in, and data handling |
| `accessibility-auditor.md` | Check screens against WCAG 2.2 AA; many users are older parents |
| `mobile-app-builder.md` | Check React Native and Expo patterns, push, camera, and offline behavior |
| `reality-checker.md` | Decide whether a build is ready for the pilot, based on evidence |
| `legal-document-review.md` | First-pass review of legal documents such as the Terms of Use; flags risky and missing clauses for a lawyer |
| `legal-compliance-checker.md` | Check documents and features against regulations, such as auto-renewal and app store rules |
| `data-privacy-officer.md` | Review the Privacy Policy and how the app handles personal data |
| `ux-researcher.md` | Walk the buyer's and the parent's paths as someone new to the app |
| `sre.md` | Check that reminders and alerts arrive, and what happens when they don't |
| `privacy-engineer.md` | Check how personal data flows through the code, storage and third parties |

The last three were added October 9, 2026 from commit `f99f6aa910a442b0197b768ce0ea7751e35e2060`. They are not lawyers; their reviews are first passes for an attorney.

The last three rows were added December 17, 2026 from commit `dca2ec4dfad654e7e0b355786aa79566ecdeb7d1`. There is no agent for app store and subscription rules, so that review used a checklist.

The first review using them is in `docs/review-2026-10-05.md`.
