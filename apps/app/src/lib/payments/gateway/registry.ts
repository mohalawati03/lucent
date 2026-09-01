import "server-only"

import type { PaymentProviderFactory } from "./types"
import { thawaniProvider } from "./providers/thawani"
import { tapProvider } from "./providers/tap"

/**
 * The provider registry (§8.5): a map from provider id to its factory, and
 * NOTHING ELSE. It holds no credentials and no Lucent account — resolving a
 * provider hands back a factory, and only the checkout orchestrator, having
 * loaded and decrypted ONE org's enabled connection, calls that factory with
 * that org's credentials. There is no code path here that could construct a
 * provider from a platform secret, because there is no platform secret to read.
 *
 * The enum public.payment_provider lists eight providers; the registry is left
 * open for all of them, but only the two built in step 14 are registered. Thawani
 * (Oman, baisa-native) and Tap (multi-currency GCC) are real; paymob, moyasar,
 * paytabs, telr, network_intl and stripe are future adapters — registering one
 * is the whole of adding it.
 */

const registry = new Map<string, PaymentProviderFactory>()

/** Register (or replace) a provider factory under its id. */
export const registerProvider = (factory: PaymentProviderFactory): void => {
  registry.set(factory.id, factory)
}

/** The factory for a provider id, or undefined if none is registered. */
export const getProvider = (id: string): PaymentProviderFactory | undefined =>
  registry.get(id)

/** The ids of every registered provider (for the settings UI's connect list). */
export const registeredProviderIds = (): string[] => [...registry.keys()]

// The two step-14 adapters. Both are scaffolded as typed throwing stubs that the
// Thawani and Tap builders fill in against this registry; registering them here
// is what lets the tree compile with the stubs in place.
registerProvider(thawaniProvider)
registerProvider(tapProvider)
