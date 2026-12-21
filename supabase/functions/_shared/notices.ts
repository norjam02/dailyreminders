// What goes in a subscription notice email, and when one is due. No network
// or database access here, so it can be tested on its own.

export type Store = "apple" | "google";
export type Billing = "monthly" | "yearly";

export type Plan = { size: "standard" | "plus"; billing: Billing };

// US list prices, as in the Terms. The store charges the local equivalent.
export const LIST_PRICES: Record<string, string> = {
  "standard:monthly": "$4.99 a month",
  "standard:yearly": "$49 a year",
  "plus:monthly": "$9.99 a month",
  "plus:yearly": "$99 a year",
};

export function planFrom(maxMembers: number, billing: string | null): Plan {
  return { size: maxMembers > 4 ? "plus" : "standard", billing: billing === "yearly" ? "yearly" : "monthly" };
}

export function planName(plan: Plan): string {
  return plan.size === "plus" ? "DailyPulse Plus (up to 10 people)" : "DailyPulse Standard (up to 4 people)";
}

export const MANAGE_URLS: Record<Store, string> = {
  apple: "https://apps.apple.com/account/subscriptions",
  google: "https://play.google.com/store/account/subscriptions",
};

const CANCEL_STEPS: Record<Store, string> = {
  apple: "On your iPhone, open Settings, tap your name, then Subscriptions, then DailyPulse.",
  google: "On your Android phone, open Google Play, tap your profile picture, then Payments and subscriptions, then Subscriptions, then DailyPulse.",
};

const STORE_NAMES: Record<Store, string> = { apple: "the App Store", google: "Google Play" };

// The subscription as RevenueCat reports it, reduced to what we need.
export type StoreState = {
  willRenew: boolean;
  expiresAt: number | null; // ms
  firstPurchasedAt: number | null; // ms
  price: string | null; // e.g. "$49.00", when RevenueCat reports it
};

const DAY = 24 * 60 * 60 * 1000;

// Is the once-a-year notice due today? Yearly plans hear 7 to 30 days before
// they renew. Monthly plans hear once they've been paying about a year; the
// database then holds the next one back for 330 days.
export function annualNoticeDue(billing: Billing, state: StoreState, now: number): boolean {
  if (!state.willRenew || state.expiresAt === null || state.expiresAt <= now) return false;
  if (billing === "yearly") {
    const daysLeft = (state.expiresAt - now) / DAY;
    return daysLeft >= 7 && daysLeft <= 30;
  }
  return state.firstPurchasedAt !== null && now - state.firstPurchasedAt >= 335 * DAY;
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export type Email = { subject: string; text: string; html: string };

function priceLine(plan: Plan, price: string | null): string {
  const list = LIST_PRICES[`${plan.size}:${plan.billing}`];
  if (!price) return `${list} (US price; your store charges the equivalent in your currency, plus any tax)`;
  return `${price} a ${plan.billing === "yearly" ? "year" : "month"}, plus any tax your store adds`;
}

function render(paragraphs: string[]): Email["html"] {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const linked = (s: string) => esc(s).replace(/(https:\/\/[^\s)]+?)([.,]?(?:\s|$))/g, '<a href="$1">$1</a>$2');
  return `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.5;color:#1A1A2E;max-width:560px">${paragraphs
    .map((p) => `<p>${linked(p).replace(/\n/g, "<br>")}</p>`)
    .join("")}</body></html>`;
}

// "Mom's circle", or "your circle" when the name is missing.
function circlePhrase(name: string | null): string {
  return name ? `${name}'s circle` : "your circle";
}

// SUPPORT-EMAIL: where people write for help. The reply-to and the address in
// every subscription email. docs/support-email.md lists every other place the
// address appears, so a new one can be swapped in everywhere at once.
export const SUPPORT_EMAIL = "support@condorllc.org";

const SIGNOFF = `Questions? Reply to this email or write to ${SUPPORT_EMAIL}.\n\nDailyPulse, from Condor LLC\n202 N Cedar Ave, Suite 1, Owatonna, MN 55060`;

export function annualNotice(args: {
  circleName: string | null;
  plan: Plan;
  store: Store;
  state: StoreState;
}): Email {
  const { circleName, plan, store, state } = args;
  const renews = state.expiresAt ? formatDate(state.expiresAt) : null;
  const paragraphs = [
    "Hi,",
    `This is your yearly reminder about the DailyPulse subscription for ${circlePhrase(circleName)}.`,
    [
      `Plan: ${planName(plan)}`,
      `You pay: ${priceLine(plan, state.price)}`,
      `How often: every ${plan.billing === "yearly" ? "year" : "month"}, through ${STORE_NAMES[store]}`,
      renews ? `Next renewal: ${renews}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
    "Nothing changes unless you want it to. Your subscription keeps renewing until you cancel.",
    `To cancel, do it at least 24 hours before it renews. ${CANCEL_STEPS[store]} Or go to ${MANAGE_URLS[store]}. Deleting the app doesn't cancel it.`,
    SIGNOFF,
  ];
  return {
    subject: "Your DailyPulse subscription: yearly reminder",
    text: paragraphs.join("\n\n"),
    html: render(paragraphs),
  };
}

export function priceChangeNotice(args: {
  circleName: string | null;
  plan: Plan;
  store: Store;
  oldPrice: string;
  newPrice: string;
  effective: string; // a date people can read, e.g. "March 1, 2027"
}): Email {
  const { circleName, plan, store, oldPrice, newPrice, effective } = args;
  const period = plan.billing === "yearly" ? "year" : "month";
  const paragraphs = [
    "Hi,",
    `The price of ${planName(plan)} is changing, and it's the plan you have for ${circlePhrase(circleName)}.`,
    [`Now: ${oldPrice} a ${period}`, `From your first renewal on or after ${effective}: ${newPrice} a ${period}`].join("\n"),
    `${STORE_NAMES[store] === "the App Store" ? "Apple" : "Google"} may also ask you to agree to the new price. If you don't, your subscription will end at the end of the period you've paid for.`,
    `If you'd rather cancel, do it at least 24 hours before your next renewal. ${CANCEL_STEPS[store]} Or go to ${MANAGE_URLS[store]}.`,
    SIGNOFF,
  ];
  return {
    subject: `DailyPulse price change from ${effective}`,
    text: paragraphs.join("\n\n"),
    html: render(paragraphs),
  };
}

// RevenueCat's v1 subscriber record, reduced to the circle subscription.
export function storeStateFrom(subscriber: unknown, entitlement: string): { product: string; state: StoreState } | null {
  // deno-lint-ignore no-explicit-any
  const s = subscriber as any;
  const ent = s?.entitlements?.[entitlement];
  if (!ent?.product_identifier) return null;
  const product: string = ent.product_identifier;
  const sub = s?.subscriptions?.[product] ?? {};
  const parse = (d: unknown) => (typeof d === "string" ? Date.parse(d) : null);
  const amount = sub?.price?.amount;
  const currency = sub?.price?.currency;
  let price: string | null = null;
  if (typeof amount === "number" && typeof currency === "string") {
    try {
      price = new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
    } catch {
      price = null;
    }
  }
  return {
    product,
    state: {
      willRenew: !sub.unsubscribe_detected_at && !sub.billing_issues_detected_at && !sub.refunded_at,
      expiresAt: parse(sub.expires_date ?? ent.expires_date),
      firstPurchasedAt: parse(sub.original_purchase_date ?? ent.purchase_date),
      price,
    },
  };
}

// ---------------------------------------------------------------------------
// Emails sent when RevenueCat reports a change to someone's subscription.
// Apple and Google already send a receipt for every charge and their own
// notice when a card fails, so these cover what the stores don't: what the
// circle can do now, and what happens to it.

export type SubscriberKind = "welcome" | "plan_change" | "cancellation" | "billing_issue" | "expiration";

// The parts of a RevenueCat webhook event we use. Field names are RevenueCat's.
export type StoreEvent = {
  id?: string;
  type?: string;
  store?: string;
  product_id?: string;
  new_product_id?: string;
  period_type?: string;
  expiration_at_ms?: number | null;
  grace_period_expiration_at_ms?: number | null;
  cancel_reason?: string;
};

// dailypulse_plus_yearly is Plus, billed yearly; dailypulse_monthly is
// Standard, billed monthly. Same rule as the server's access sync.
export function planFromProduct(product: string): Plan {
  return { size: /plus/i.test(product) ? "plus" : "standard", billing: /year|annual/i.test(product) ? "yearly" : "monthly" };
}

export function storeFromEvent(store: string | undefined): Store | null {
  if (store === "APP_STORE") return "apple";
  if (store === "PLAY_STORE") return "google";
  return null;
}

// Which email an event calls for, if any.
export function subscriberKind(event: StoreEvent): SubscriberKind | null {
  switch (event.type) {
    case "INITIAL_PURCHASE":
      return "welcome";
    case "PRODUCT_CHANGE":
      return event.new_product_id ? "plan_change" : null;
    case "CANCELLATION":
      // Only when they turned off renewal themselves. A failed charge gets the
      // payment problem email instead, and refunds are handled by the store.
      return event.cancel_reason === "UNSUBSCRIBE" || event.cancel_reason === "COMMITMENT_UNSUBSCRIBE"
        ? "cancellation"
        : null;
    case "BILLING_ISSUE":
      return "billing_issue";
    case "EXPIRATION":
      return "expiration";
    default:
      return null;
  }
}

const COMPANY: Record<Store, string> = { apple: "Apple", google: "Google" };
const ACCOUNT: Record<Store, string> = { apple: "App Store", google: "Google Play" };

function people(plan: Plan): number {
  return plan.size === "plus" ? 10 : 4;
}

function period(plan: Plan): string {
  return plan.billing === "yearly" ? "year" : "month";
}

function email(subject: string, paragraphs: string[]): Email {
  return { subject, text: paragraphs.join("\n\n"), html: render(paragraphs) };
}

const NO_CANCEL_ON_DELETE = "Deleting the app or your DailyPulse account doesn't cancel it.";

// The email for an event, or null when the event needs none.
export function subscriberEmail(event: StoreEvent, circleName: string | null): { kind: SubscriberKind; email: Email } | null {
  const kind = subscriberKind(event);
  const store = storeFromEvent(event.store);
  if (!kind || !store) return null;
  const product = kind === "plan_change" ? event.new_product_id! : event.product_id;
  if (!product) return null;
  const plan = planFromProduct(product);
  const until = typeof event.expiration_at_ms === "number" ? formatDate(event.expiration_at_ms) : null;
  const circle = circlePhrase(circleName);
  const cancelHow = `To cancel, do it at least 24 hours before it renews. ${CANCEL_STEPS[store]} Or go to ${MANAGE_URLS[store]}. ${NO_CANCEL_ON_DELETE}`;

  switch (kind) {
    case "welcome": {
      const trial = event.period_type === "TRIAL";
      return {
        kind,
        email: email("Your DailyPulse circle is on", [
          "Hi,",
          `Thanks for subscribing. ${circle[0].toUpperCase()}${circle.slice(1)} is on, so you can invite people and daily check-ins start at the times you chose.`,
          [
            `Plan: ${planName(plan)}`,
            `You pay: ${priceLine(plan, null)}, through your ${ACCOUNT[store]} account`,
            trial && until
              ? `Free trial: until ${until}. After that it renews automatically every ${period(plan)} until you cancel.`
              : `Renews: automatically every ${period(plan)} until you cancel${until ? `. Next renewal: ${until}` : ""}`,
          ].join("\n"),
          trial
            ? `To avoid being charged, cancel at least 24 hours before the trial ends. ${CANCEL_STEPS[store]} Or go to ${MANAGE_URLS[store]}. ${NO_CANCEL_ON_DELETE}`
            : cancelHow,
          "If you cancel, your circle stays on until the end of the period you've paid for.",
          SIGNOFF,
        ]),
      };
    }
    case "plan_change":
      return {
        kind,
        email: email("Your DailyPulse plan is changing", [
          "Hi,",
          `You've switched the DailyPulse plan for ${circle} to ${planName(plan)}, at ${priceLine(plan, null)}, through your ${ACCOUNT[store]} account. It renews automatically every ${period(plan)} until you cancel.`,
          `${COMPANY[store]} starts the new plan either right away or at your next renewal, depending on the change. Your ${ACCOUNT[store]} subscriptions page shows the date. Once it starts, your circle can hold up to ${people(plan)} people.`,
          cancelHow,
          SIGNOFF,
        ]),
      };
    case "cancellation":
      return {
        kind,
        email: email("Your DailyPulse subscription won't renew", [
          "Hi,",
          `Your DailyPulse subscription for ${circle} is cancelled and won't renew.${until ? ` Your circle stays on until ${until}.` : ""} After that, daily check-ins and alerts stop for everyone in it.`,
          "Changed your mind? Subscribe again from the Subscribe screen in DailyPulse before then, and nothing is interrupted.",
          SIGNOFF,
        ]),
      };
    case "billing_issue":
      return {
        kind,
        email: email("Action needed: DailyPulse couldn't renew", [
          "Hi,",
          `${COMPANY[store]} couldn't charge your payment method for the DailyPulse subscription for ${circle}.`,
          typeof event.grace_period_expiration_at_ms === "number" && event.grace_period_expiration_at_ms > Date.now()
            ? `Your circle stays on until ${formatDate(event.grace_period_expiration_at_ms)} while ${COMPANY[store]} tries again. If the payment hasn't gone through by then, check-ins and alerts will stop.`
            : `Check-ins and alerts are paused until the payment goes through. ${COMPANY[store]} keeps trying for a while, and your circle turns back on by itself once it does.`,
          `To fix it, update your payment method in your ${ACCOUNT[store]} account settings. ${CANCEL_STEPS[store]} Or go to ${MANAGE_URLS[store]}.`,
          SIGNOFF,
        ]),
      };
    case "expiration":
      return {
        kind,
        email: email("Your DailyPulse circle is paused", [
          "Hi,",
          `Your DailyPulse subscription for ${circle} has ended, so the circle is paused. Daily check-ins and alerts have stopped for everyone in it. Your circle and its settings are still saved.`,
          "To turn it back on, open DailyPulse and subscribe again from the Subscribe screen.",
          SIGNOFF,
        ]),
      };
  }
}
