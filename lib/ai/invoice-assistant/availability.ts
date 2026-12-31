// Server-side only: a provider key is not permission to transmit client data.
// The unpaid provider is usable only for explicitly enabled, fictional local
// development. A deployment (including previews) cannot enable this demo by
// setting the flag. Keep this check at the request boundary, not just the UI.
type Environment = Record<string, string | undefined>;

export function isInvoiceAssistantDemoEnabled(env: Environment = process.env): boolean {
  return (
    env.NODE_ENV === "development" &&
    !env.VERCEL &&
    !env.VERCEL_ENV &&
    env.INVOICE_AI_SYNTHETIC_DEMO === "true"
  );
}

// Preserve the maintainer's intentional prompt debugging as a separate,
// explicit opt-in for fictional examples in local development only.
export function isSyntheticPromptDebugEnabled(env: Environment = process.env): boolean {
  return (
    isInvoiceAssistantDemoEnabled(env) &&
    env.INVOICE_AI_DEBUG_SYNTHETIC_PROMPTS === "true" &&
    !env.SENTRY_DSN &&
    !env.NEXT_PUBLIC_SENTRY_DSN
  );
}

export const AI_UNAVAILABLE_MESSAGE =
  "AI drafting is unavailable here. You can still create, save and export invoices manually.";
