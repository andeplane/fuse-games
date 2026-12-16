import type { Context, ReactElement, ReactNode } from "react";
/** One context and the value it provides, typed together so a mismatch fails to compile. */
export type ProviderEntry = (children: ReactNode) => ReactElement;

export function provider<T>(context: Context<T>, value: T): ProviderEntry {
  return (children) => (
    <context.Provider value={value}>{children}</context.Provider>
  );
}

export function composeProviders(
  providers: readonly ProviderEntry[],
  leaf: ReactElement,
): ReactElement {
  return providers.reduceRight<ReactElement>(
    (inner, wrap) => wrap(inner),
    leaf,
  );
}
