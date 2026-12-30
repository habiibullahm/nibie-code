import { SiteFooter as NibieFooter } from "@nibie/ui";
import { githubRepoUrl } from "@/lib/routes";

/*
 * The shared Nibie footer (@nibie/ui) with Chat's own columns first and the other Nibie products under them.
 * The credit line from DESIGN.md §6 stays, in the bottom bar.
 */
export function SiteFooter() {
  return <NibieFooter
    locale="en"
    product="chat"
    blurb="Personal AI workspace."
    className="border-t border-line"
    columns={[
      {
        title: "Product",
        links: [
          { label: "Features", href: "/#features" },
          { label: "Docs", href: "/docs" },
          { label: "Changelog", href: "/changelog" },
        ],
      },
      {
        title: "Project",
        links: [
          { label: "Source on GitHub", href: githubRepoUrl },
        ],
      },
    ]}
    legal={[{ label: "Privacy", href: "/privacy" }]}
    bottom={<p className="m-0">Built by Muhammad Habiibullah</p>}
  />;
}
