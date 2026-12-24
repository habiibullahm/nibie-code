"use client";

import { ArrowUp, Brain, Check, Clock, Folder, MessageSquare, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Brand, BrandMark } from "@/components/brand";

export type LandingDemoCopy = {
  noteTitle: string;
  researchTitle: string;
  question: string;
  reply: string;
  researchQuestion: string;
  researchReply: string;
  memoryLine: string;
  sourceLabel: string;
};

type FeatureState = "rooms" | "depth" | "pickup";
type FrameKind = "hero" | "feature";

const LOOP_MS = 14000;
const features: { state: FeatureState; title: string; copy: string }[] = [
  { state: "rooms", title: "Rooms", copy: "Keep a project's context, files, and threads together." },
  { state: "depth", title: "Choose the depth per question", copy: "Fast for quick answers, Balanced for everyday work, High when you need deeper reasoning." },
  { state: "pickup", title: "Pick up where you left off", copy: "Conversations are saved, so you can return to the same thread." },
];

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function progress(time: number, start: number, duration: number) {
  return clamp01((time - start) / duration);
}

function subscribeMedia(query: string, onStoreChange: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", onStoreChange);
  return () => media.removeEventListener("change", onStoreChange);
}

function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onStoreChange) => subscribeMedia(query, onStoreChange),
    () => window.matchMedia(query).matches,
    () => false,
  );
}

function researchParts(reply: string) {
  const [memory = "", rest = ""] = reply.split("\n\n");
  const body = rest.replace(" [1]", "");
  // The mock frame fits the Memory line and the Server Components sentence from the demo reply.
  const sentence = body.split(/(?<=\.)\s/)[0] ?? body;
  return { memory, body: sentence };
}

function Words({ text, time, start, duration }: { text: string; time: number; start: number; duration: number }) {
  const words = text.split(" ");
  return words.map((word, index) => {
    const opacity = time >= start ? progress(time, start + (duration * index) / words.length, 220) : 0;
    return <span className="lf-word" key={`${word}-${index}`} style={{ opacity }}>{word}{index < words.length - 1 ? " " : ""}</span>;
  });
}

function UserMessage({ text, style }: { text: string; style?: CSSProperties }) {
  return <div className="lf-msg lf-msg-user message-row user" style={style}>
    <div className="lf-bubble message-content user"><p>{text}</p></div>
    <div className="lf-avatar">Y</div>
  </div>;
}

function AssistantMessage({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return <div className="lf-msg lf-msg-assistant message-row assistant" style={style}>
    <div className="lf-badge"><BrandMark /></div>
    <div className="lf-assistant message-content assistant">
      <p className="lf-author message-author">Nibie</p>
      {children}
    </div>
  </div>;
}

function ResearchReply({ demo, memoryOpacity = 1, wordTime, stream }: {
  demo: LandingDemoCopy;
  memoryOpacity?: number;
  wordTime?: number;
  stream?: boolean;
}) {
  const { memory, body } = researchParts(demo.researchReply);
  return <>
    <div className="lf-memory" style={{ opacity: memoryOpacity }}><Brain size={12} aria-hidden="true" />Memory</div>
    <p>{stream && wordTime !== undefined ? <Words text={memory} time={wordTime} start={10000} duration={500} /> : memory}</p>
    <p>
      {stream && wordTime !== undefined ? <Words text={body} time={wordTime} start={10500} duration={600} /> : body}
      <sup className="lf-cite" style={stream && wordTime !== undefined ? { opacity: wordTime >= 11100 ? 1 : 0 } : undefined}>[1]</sup>
    </p>
    <div className="lf-source" style={stream && wordTime !== undefined ? { opacity: wordTime >= 11200 ? 1 : 0 } : undefined}>
      <b>1</b>{demo.sourceLabel}
    </div>
  </>;
}

function ProductFrame({
  demo,
  kind,
  className,
  frameRef,
  heroTime,
  featureState,
  showRoom,
  menuOpen,
  highSelected,
}: {
  demo: LandingDemoCopy;
  kind: FrameKind;
  className?: string;
  frameRef?: RefObject<HTMLDivElement | null>;
  heroTime?: number;
  featureState?: FeatureState;
  showRoom?: boolean;
  menuOpen?: boolean;
  highSelected?: boolean;
}) {
  const time = heroTime ?? 0;
  const fadeOut = progress(time, 13400, 600);
  const toRoom = progress(time, 8600, 800);
  const inRoom = toRoom * (1 - fadeOut);
  const typed = time >= 1000 && time < 3000 ? demo.question.slice(0, Math.min(demo.question.length, Math.floor((time - 1000) / 28) + 1)) : "";
  const userIn = progress(time, 3000, 400);
  const high = time >= 3400 && fadeOut < 0.5;
  const roomSelected = toRoom > 0.5 && fadeOut < 0.5;
  const feature = featureState ?? "rooms";
  const roomOpen = kind === "hero" ? false : (showRoom ?? feature === "rooms");
  const convRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (kind !== "hero") return;
    const conv = convRef.current;
    if (!conv) return;
    const sync = () => {
      if (!window.matchMedia("(max-width: 760px)").matches) return;
      for (const scene of conv.querySelectorAll<HTMLElement>(".lf-scene")) {
        if (scene.scrollHeight <= scene.clientHeight) {
          scene.scrollTop = 0;
          continue;
        }
        scene.scrollTop = scene.scrollHeight - scene.clientHeight;
        const reply = scene.querySelector<HTMLElement>(".lf-msg-assistant");
        if (!reply) continue;
        const sceneBox = scene.getBoundingClientRect();
        const replyBox = reply.getBoundingClientRect();
        if (replyBox.height <= scene.clientHeight && replyBox.top < sceneBox.top) {
          scene.scrollTop -= sceneBox.top - replyBox.top;
        }
      }
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(conv);
    for (const scene of conv.querySelectorAll(".lf-scene")) observer.observe(scene);
    return () => observer.disconnect();
  }, [kind, time]);

  return <div
    ref={frameRef}
    className={`landing-frame lf-frame${kind === "hero" ? " lf-hero-frame" : " lf-feature-frame"}${roomOpen ? " is-room" : ""}${className ? ` ${className}` : ""}`}
    aria-hidden="true"
  >
    <aside className="lf-side">
      <div className="lf-brand"><Brand /></div>
      <div className="lf-new"><Plus size={15} strokeWidth={2.2} /><span>New chat</span></div>
      <div className="lf-rooms"><Folder size={15} /><span>Rooms</span></div>
      <div className="lf-group">
        <p className="lf-label">Today</p>
        <div className={`lf-item${kind === "hero" ? (roomSelected ? "" : " is-on") : feature === "depth" ? " is-on" : ""}`}><MessageSquare size={14} /><span>{demo.noteTitle}</span></div>
      </div>
      <div className="lf-group">
        <p className="lf-label">Yesterday</p>
        <div className={`lf-item${kind === "hero" ? (roomSelected ? " is-on" : "") : feature === "depth" ? "" : " is-on"}`}><MessageSquare size={14} /><span>{demo.researchTitle}</span></div>
      </div>
    </aside>
    <div className="lf-room">
      <div className="lf-room-head"><Folder size={15} /><span>{demo.researchTitle}</span></div>
      <div className="lf-room-sec">
        <p className="lf-label">Threads</p>
        <div className="lf-room-thread"><MessageSquare size={14} /><span>{demo.researchTitle}</span></div>
      </div>
      <div className="lf-room-sec">
        <p className="lf-label">Memory</p>
        <div className="lf-room-mem"><Brain size={14} /><span>{demo.memoryLine}</span></div>
      </div>
    </div>
    <section className="lf-main">
      <header className="lf-head">
        <div className="lf-model">
          <span className="lf-dot" />
          <span>Nibie</span>
          <span className="lf-div">/</span>
          <span className="lf-ctx">
            <span style={{ opacity: kind === "hero" ? 1 - inRoom : feature === "depth" ? 1 : 0 }}>{kind === "hero" ? "A little room to think" : demo.noteTitle}</span>
            <span style={{ opacity: kind === "hero" ? inRoom : feature === "depth" ? 0 : 1 }}>{demo.researchTitle}</span>
          </span>
        </div>
      </header>
      <div className="lf-conv" ref={convRef}>
        {kind === "hero" ? <>
          <div className="lf-scene lf-empty" style={{ opacity: (1 - progress(time, 3000, 300)) + fadeOut * progress(time, 3000, 300) }}>A little room to think</div>
          <div className="lf-scene" style={{ opacity: (time >= 3000 ? 1 : 0) * (1 - toRoom) * (1 - fadeOut) }}>
            <UserMessage text={demo.question} style={{ opacity: userIn, transform: `translateY(${6 * (1 - userIn)}px)` }} />
            <AssistantMessage style={{ opacity: time >= 4400 ? 1 : 0 }}>
              {time < 5000 ? <div className="lf-dots" style={{ opacity: time >= 4400 ? progress(time, 4400, 150) : 0 }}><i /><i /><i /></div> : null}
              <p><Words text={demo.reply} time={time} start={5000} duration={1600} /></p>
            </AssistantMessage>
          </div>
          <div className="lf-scene" style={{ opacity: inRoom }}>
            <UserMessage text={demo.researchQuestion} />
            <AssistantMessage style={{ opacity: time >= 9600 ? 1 : 0 }}>
              <ResearchReply demo={demo} memoryOpacity={progress(time, 9600, 400)} wordTime={time} stream />
            </AssistantMessage>
          </div>
        </> : <>
          <div className="lf-scene" style={{ opacity: feature === "rooms" ? 1 : 0 }}>
            <UserMessage text={demo.researchQuestion} />
            <AssistantMessage><ResearchReply demo={demo} /></AssistantMessage>
          </div>
          <div className="lf-scene" style={{ opacity: feature === "depth" ? 1 : 0 }}>
            <UserMessage text={demo.question} />
            <AssistantMessage><p>{demo.reply}</p></AssistantMessage>
          </div>
          <div className="lf-scene" style={{ opacity: feature === "pickup" ? 1 : 0 }}>
            <div className="lf-saved"><Clock size={13} />Yesterday</div>
            <UserMessage text={demo.researchQuestion} />
            <AssistantMessage><ResearchReply demo={demo} /></AssistantMessage>
          </div>
        </>}
      </div>
      <div className="lf-dock">
        {kind === "feature" ? <div className={`lf-menu${menuOpen ? " is-open" : ""}`}>
          <div className="lf-menu-item"><span>Fast<small>Quick answers</small></span><Check className="lf-check" size={14} /></div>
          <div className={`lf-menu-item${highSelected ? "" : " is-hl"}`}><span>Balanced<small>Everyday work</small></span><Check className="lf-check" size={14} /></div>
          <div className={`lf-menu-item${highSelected ? " is-hl is-checked" : ""}`}><span>High<small>Deeper reasoning</small></span><Check className="lf-check" size={14} /></div>
        </div> : null}
        <div className={`lf-composer${kind === "hero" && (time < 3000 || time >= 13400) ? " is-focused" : ""}`}>
          <div className="lf-composer-text">
            {typed ? <span>{typed}</span> : <span className="lf-placeholder">Message Nibie…</span>}
            {kind === "hero" && (time < 3000 || time >= 13400) ? <span className="lf-caret" /> : null}
          </div>
          <div className="lf-tools">
            <div className="lf-modes">
              <span>Fast</span>
              <span className={(kind === "hero" ? !high : !highSelected) ? "is-on" : ""}>Balanced</span>
              <span className={(kind === "hero" ? high : highSelected) ? "is-on" : ""}>High</span>
            </div>
            <div className={`lf-send${typed ? " is-ready" : ""}${time >= 3000 && time < 3150 ? " is-press" : ""}`}><ArrowUp size={16} strokeWidth={2.3} /></div>
          </div>
        </div>
      </div>
    </section>
  </div>;
}

export function LandingHeroFrame({ demo }: { demo: LandingDemoCopy }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [time, setTime] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const frame = frameRef.current;
    if (!frame) return;
    let loop = 0;
    let last: number | null = null;
    let raf = 0;
    let visible = true;
    let hover = false;
    let started = false;
    const tick = (now: number) => {
      if (last == null) last = now;
      const delta = Math.min(100, now - last);
      last = now;
      if (visible && !hover) loop = (loop + delta) % LOOP_MS;
      setTime(loop);
      raf = requestAnimationFrame(tick);
    };
    const start = () => {
      if (started) return;
      started = true;
      raf = requestAnimationFrame(tick);
    };
    const timer = window.setTimeout(start, 1200);
    const observer = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? true;
    }, { threshold: 0.05 });
    observer.observe(frame);
    const canHover = window.matchMedia("(hover: hover)").matches;
    const enter = () => { hover = true; };
    const leave = () => { hover = false; };
    if (canHover) {
      frame.addEventListener("pointerenter", enter);
      frame.addEventListener("pointerleave", leave);
    }
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      observer.disconnect();
      frame.removeEventListener("pointerenter", enter);
      frame.removeEventListener("pointerleave", leave);
    };
  }, [reduce]);

  return <ProductFrame demo={demo} kind="hero" frameRef={frameRef} heroTime={reduce ? 12500 : time} />;
}

function useFeaturePlayback(state: FeatureState, play: boolean) {
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const animate = play && !reduce;
  const [anim, setAnim] = useState({ state, room: false, menu: false, high: false });

  useEffect(() => {
    if (!animate) return;
    let cancelled = false;
    const frames: number[] = [];
    const timers: number[] = [];
    if (state === "rooms") {
      frames.push(requestAnimationFrame(() => {
        frames.push(requestAnimationFrame(() => {
          if (!cancelled) setAnim({ state, room: true, menu: false, high: false });
        }));
      }));
    } else if (state === "depth") {
      timers.push(window.setTimeout(() => {
        if (!cancelled) setAnim({ state, room: false, menu: true, high: false });
      }, 250));
      timers.push(window.setTimeout(() => {
        if (!cancelled) setAnim({ state, room: false, menu: true, high: true });
      }, 1100));
    }
    return () => {
      cancelled = true;
      frames.forEach((id) => cancelAnimationFrame(id));
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [animate, state]);

  if (reduce || !play) {
    if (!play && !reduce) return { showRoom: false, menuOpen: false, highSelected: false };
    return { showRoom: state === "rooms", menuOpen: state === "depth", highSelected: state === "depth" };
  }
  const current = anim.state === state ? anim : { room: false, menu: false, high: false };
  return { showRoom: state === "rooms" && current.room, menuOpen: current.menu, highSelected: current.high };
}

function MiniFrame({ demo, state }: { demo: LandingDemoCopy; state: FeatureState }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [seen, setSeen] = useState(false);
  const playback = useFeaturePlayback(state, reduce || seen);

  useEffect(() => {
    const node = ref.current;
    if (!node || reduce) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries[0]?.isIntersecting) return;
      setSeen(true);
      observer.disconnect();
    }, { threshold: 0.45 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [reduce]);

  return <div ref={ref} className={`lf-mini lf-mini-${state}`}>
    <ProductFrame demo={demo} kind="feature" featureState={state} {...playback} />
  </div>;
}

export function LandingFeatures({ demo }: { demo: LandingDemoCopy }) {
  const [active, setActive] = useState(0);
  const desktop = useMediaQuery("(min-width: 901px)");
  const playback = useFeaturePlayback(features[active]?.state ?? "rooms", desktop);

  useEffect(() => {
    if (!desktop) return;
    const pick = () => {
      const mid = window.innerHeight / 2;
      let best = 0;
      let distance = Infinity;
      document.querySelectorAll<HTMLElement>(".landing-feat").forEach((node, index) => {
        const rect = node.getBoundingClientRect();
        const next = Math.abs((rect.top + rect.bottom) / 2 - mid);
        if (next < distance) {
          distance = next;
          best = index;
        }
      });
      setActive(best);
    };
    const frame = requestAnimationFrame(pick);
    window.addEventListener("scroll", pick, { passive: true });
    window.addEventListener("resize", pick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", pick);
      window.removeEventListener("resize", pick);
    };
  }, [desktop]);

  return <section className="landing-shell landing-block landing-features-block" id="features" aria-labelledby="landing-features-title">
    <h2 id="landing-features-title">What Nibie does.</h2>
    <div className="landing-feat-grid">
      <div className="landing-sticky">
        <ProductFrame demo={demo} kind="feature" className="lf-sticky-frame" featureState={features[active]?.state ?? "rooms"} {...playback} />
      </div>
      <div className="landing-feat-list">
        {features.map((feature, index) => <article className={`landing-feat${index === active ? " is-active" : ""}`} key={feature.state}>
          <MiniFrame demo={demo} state={feature.state} />
          <h3>{feature.title}</h3>
          <p>{feature.copy}</p>
        </article>)}
      </div>
    </div>
  </section>;
}

export function LandingReveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || reduce) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries[0]?.isIntersecting) return;
      setShown(true);
      observer.disconnect();
    }, { threshold: 0.2 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [reduce]);

  return <div ref={ref} className={`landing-reveal${reduce || shown ? " is-in" : ""}${className ? ` ${className}` : ""}`} style={{ transitionDelay: `${delay}ms` }}>{children}</div>;
}
