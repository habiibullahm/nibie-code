import Link from "next/link";
import { SiteHeader as NibieHeader } from "@nibie/ui";
import { demoPath, githubRepoUrl } from "@/lib/routes";

/*
 * The shared Nibie header (@nibie/ui) with Chat's own links. The Products panel and the phone menu are native
 * popovers, so this is a server component now and the old menu state and listeners are gone.
 *
 * DESIGN.md §6: the header's Try the demo stays the outlined secondary button, so the hero keeps the only accent
 * button in the first viewport. That is why it goes in `actions` and not in the shared `cta`, which is always
 * primary. The phone menu still ends with the full-width primary button, as before.
 */
export function SiteHeader({ currentPage }: { currentPage?: "docs" | "privacy" }) {
  return <NibieHeader
    locale="en"
    product="chat"
    homeHref="/"
    navLabel="Primary"
    collapseAt="lg"
    nav={[
      { label: "Features", href: "/#features" },
      { label: "How it's built", href: "/#how-its-built" },
      { label: "Docs", href: "/docs", current: currentPage === "docs" },
      { label: "GitHub", href: githubRepoUrl },
      { label: "Sign in", href: "/login" },
    ]}
    actions={<div className="hidden lg:block">
      <Link className="landing-button landing-button-secondary landing-button-sm" href={demoPath}>Try the demo</Link>
    </div>}
    menuExtra={<Link className="landing-button" href={demoPath}>Try the demo</Link>}
  />;
}
