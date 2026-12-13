import { SiteFooter as NibieFooter } from "@nibie/ui";
import { getProductName } from "@/lib/config/branding";
import { chatPath, githubRepoUrl } from "@/lib/routes";

/*
 * The shared Nibie footer (@nibie/ui) with Chat's own columns first and the other Nibie products under them.
 * The credit line from DESIGN.md §6 stays, in the bottom bar.
 */
export function SiteFooter() {
  const productName = getProductName();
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
          { label: `Open ${productName}`, href: chatPath },
        ],
      },
      {
        title: "Project",
        links: [
          { label: "Privacy", href: "/privacy" },
          { label: "Source on GitHub", href: githubRepoUrl },
        ],
      },
    ]}
    copyright={`© 2026 ${productName}`}
    bottom={<p className="m-0">Built by Muhammad Habiibullah</p>}
  />;
}
