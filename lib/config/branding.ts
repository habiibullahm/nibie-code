export function getProductName(env?: NodeJS.ProcessEnv | Record<string, string | undefined>) {
  // Read process.env.NEXT_PUBLIC_APP_NAME directly when env is omitted so Next.js inlines it into client bundles.
  const raw = env ? env.NEXT_PUBLIC_APP_NAME : process.env.NEXT_PUBLIC_APP_NAME;
  return raw?.trim() || "Nibie Chat";
}

// Static file for the mark. The in-app lockup draws the same artwork inline so it follows data-theme.
export const brandAssets: { mark: string | null } = { mark: "/brand/mark.svg" };

// The wordmark is the product name with a capital first letter on each word, set in the heading weight of the lockup.
export function getWordmark(env?: NodeJS.ProcessEnv | Record<string, string | undefined>) {
  const name = getProductName(env);
  return name.split(" ").map((word) => word.slice(0, 1).toUpperCase() + word.slice(1).toLowerCase()).join(" ");
}
