# Where the support address appears

DailyPulse's support address is `support@condorllc.org`. To switch to a new
one, change every place below. In the code, `grep -rn SUPPORT-EMAIL` finds the
marked spots.

## In this repo

| Where | What to change |
| --- | --- |
| `supabase/functions/_shared/notices.ts` | `SUPPORT_EMAIL`: the reply-to and the address in all 7 subscription emails (yearly reminder, price change, welcome, plan changed, cancellation, payment problem, circle paused). Redeploy `subscription-notices` and `revenuecat-webhook`. |
| `docs/legal/build_site_pages.py` | `SUPPORT_EMAIL`: the footer of the Terms, Privacy and Support pages. |
| `docs/legal/terms.md` | Contact line at the end of the Terms. |
| `docs/legal/privacy.md` | "Questions or requests" line at the end. |
| `docs/legal/support.md` | Twice: how to reach us, and how to delete an account without the app. |
| `supabase/templates/sign-in-code.html` | Last line of the sign-in code email. |

After changing the legal pages, rebuild them with `build_site_pages.py` and
republish them on condorllc.org.

The app's own screens don't show a support address today. The Support page is
reached from the store listings.

## Outside this repo

| Where | What to change |
| --- | --- |
| Supabase: Authentication > Emails > Templates | Re-paste the sign-in code template into both "Magic link" and "Confirm signup". |
| App Store Connect: the app version page | Support URL (the Support page), and the contact email for App Review if it uses the support address. |
| Google Play Console: the store listing contact details | Contact email, which shows publicly on the store listing. Check the website and privacy policy links too. |
| Google Workspace | The inbox people write to. A new domain can be added as an extra domain so support@ lands in the same inbox. |
