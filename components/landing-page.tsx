import { ArrowRight, Github } from "lucide-react";
import Link from "next/link";
import { LandingFeatures, LandingHeroFrame, LandingReveal, type LandingDemoCopy } from "@/components/landing-motion";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { createDemoConversations } from "@/lib/chat/demo-data";
import { demoPath, githubRepoUrl } from "@/lib/routes";

const demoConversations = createDemoConversations(Date.parse("2026-10-31T12:00:00.000Z"));
const note = demoConversations[0];
const research = demoConversations[1];
const researchSource = research?.messages[1]?.sources?.[0];

const demo: LandingDemoCopy = {
  noteTitle: note?.title ?? "Tighten the team note",
  researchTitle: research?.title ?? "Room file size and App Router",
  question: note?.messages[0]?.content ?? "",
  reply: note?.messages[1]?.content ?? "",
  researchQuestion: research?.messages[0]?.content ?? "",
  researchReply: research?.messages[1]?.content ?? "",
  memoryLine: "Room files stay at 5 MB per file.",
  sourceLabel: `${researchSource?.domain ?? "nextjs.org"} · ${researchSource?.title ?? "Getting Started: App Router"}`,
};

const stack = [
  { name: "Next.js", detail: "with React" },
  { name: "Fastify", detail: "API" },
  { name: "Supabase Postgres + Drizzle ORM", detail: "" },
  { name: "Vitest + Playwright", detail: "" },
] as const;

export function LandingPage() {
  return <div className="landing">
    <a className="skip-link" href="#content">Skip to content</a>
    <SiteHeader />
    <main id="content">
      <section className="landing-hero landing-shell" aria-labelledby="landing-hero-title">
        <div className="landing-hero-copy">
          <h1 id="landing-hero-title">
            <span className="landing-hero-line">A personal AI workspace</span>{" "}
            <span className="landing-hero-line">for thinking, writing, and</span>{" "}
            <span className="landing-hero-line">code.</span>
          </h1>
          <p className="landing-lede">Choose Fast, Balanced, or High per question, keep context in Rooms, and pick up any conversation where you left it.</p>
          <div className="landing-actions">
            <Link className="landing-button" href={demoPath}>Try the demo <ArrowRight size={16} aria-hidden="true" /></Link>
            <a className="landing-button landing-button-secondary" href={githubRepoUrl} target="_blank" rel="noopener noreferrer">View on GitHub <Github size={16} aria-hidden="true" /></a>
          </div>
          <p className="landing-note">No sign-up. The demo uses recorded replies.</p>
        </div>
        <LandingHeroFrame demo={demo} />
      </section>

      <p className="landing-sr">
        Example conversation from the public demo. User: {demo.question} Nibie: {demo.reply} User: {demo.researchQuestion} Nibie: {demo.researchReply}
      </p>

      <LandingFeatures demo={demo} />

      <section className="landing-shell landing-block landing-built" id="how-its-built" aria-labelledby="landing-built-title">
        <div className="landing-built-grid">
          <div>
            <h2 id="landing-built-title">How it&apos;s built</h2>
            <p className="landing-lede landing-built-lede">A full-stack TypeScript app. <a href={githubRepoUrl} target="_blank" rel="noopener noreferrer">Read the source on GitHub</a>.</p>
          </div>
          <ul className="landing-stack">
            {stack.map((item, index) => <li key={item.name}>
              <LandingReveal delay={index * 80}>
                <span>{item.name}</span>
                {item.detail ? <span>{item.detail}</span> : null}
              </LandingReveal>
            </li>)}
          </ul>
        </div>
      </section>

      <section className="landing-final landing-shell" aria-labelledby="landing-final-title">
        <LandingReveal>
          <h2 id="landing-final-title">See it in 30 seconds.</h2>
        </LandingReveal>
        <LandingReveal delay={80}>
          <Link className="landing-button" href={demoPath}>Try the demo <ArrowRight size={16} aria-hidden="true" /></Link>
        </LandingReveal>
      </section>
    </main>
    <SiteFooter />
  </div>;
}
