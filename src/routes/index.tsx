import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { PublicResultsHeader } from "@/components/public/PublicResultsHeader";
import { isLandingSection } from "@/lib/public/landing-sections";
import { EmbeddedDemo } from "@/components/landing/EmbeddedDemo";
import landingCss from "@/components/landing/landing.css?url";
import clubsScreenshot from "@/assets/home-gallery/clubs.webp";
import registrationsScreenshot from "@/assets/home-gallery/registrations.webp";
import staffScreenshot from "@/assets/home-gallery/staff.webp";
import standingsScreenshot from "@/assets/home-gallery/standings.webp";
import tournamentsScreenshot from "@/assets/home-gallery/tournaments.webp";

// Public marketing homepage for chessmanager.in.
// Ported 1:1 from the supplied index.html — structure, copy and CSS preserved.
// The authenticated application lives under /tournaments and is untouched.

export const Route = createFileRoute("/")({
  beforeLoad: ({ location }) => {
    // Only explicit section deep links (e.g. /?section=features#features)
    // render the landing page; every normal visit still lands on discovery.
    const section = new URLSearchParams(location.searchStr).get("section");
    if (!isLandingSection(section)) {
      throw redirect({ to: "/tournaments", statusCode: 307 });
    }
  },
  head: () => ({
    meta: [
      { title: "ChessManager — Run tournaments, not spreadsheets" },
      {
        name: "description",
        content:
          "Pairings, standings and player registrations for one tournament — or a whole season of them grouped under a single event.",
      },
      { property: "og:title", content: "ChessManager — Run tournaments, not spreadsheets" },
      {
        property: "og:description",
        content:
          "Pairings, standings and player registrations for one tournament — or a whole season of them grouped under a single event.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "stylesheet", href: landingCss }],
  }),
  component: Landing,
});

function Landing() {
  return (
    <div className="lp">
      <PublicResultsHeader
        className="lp-shared-nav"
        activePage="landing"
        actions={
          <div className="navcta">
            <Link to="/auth" className="btn btn-ghost">
              Sign in
            </Link>
            <Link to="/auth" search={{ mode: "signup" }} className="btn btn-primary">
              Start free
            </Link>
          </div>
        }
      />

      <section className="hero">
        <div className="wrap hero-grid">
          <div>
            <div className="eyebrow">
              <span className="dot"></span>Now handling Swiss, round robin and knockout
            </div>
            <h1 className="display">
              Run the tournament.
              <br />
              Skip the spreadsheet.
            </h1>
            <p className="sub">
              Pairings, standings and player registrations for one tournament — or a whole season of
              them grouped under a single event. Nothing is forced into a hierarchy it doesn&apos;t
              need.
            </p>
            <div className="hero-actions">
              <Link to="/demo" className="btn btn-primary">
                Try Live Demo →
              </Link>
              <Link to="/auth" search={{ mode: "signup" }} className="btn btn-ghost">
                Create your first tournament
              </Link>
            </div>
            <p className="hero-note">No card required to get started.</p>
          </div>

          <div className="hero-product-shot hero-product-live">
            <div className="product-browser-bar">
              <span></span>
              <span></span>
              <span></span>
              <p>chessmanager.in/demo · live sample tournament</p>
            </div>
            {/* A real, scrollable workspace on sample data — loaded lazily so
                the marketing page stays light. */}
            <EmbeddedDemo />
          </div>
        </div>
      </section>

      <div className="stats">
        <div className="wrap">
          <div className="stat">
            <AnimatedStat value={1240} suffix="+" />
            <div className="label">Tournaments run</div>
          </div>
          <div className="stat">
            <AnimatedStat value={38000} suffix="+" />
            <div className="label">Players registered</div>
          </div>
          <div className="stat">
            <AnimatedStat value={190} />
            <div className="label">Clubs and federations</div>
          </div>
          <div className="stat">
            <AnimatedStat value={99.9} decimals={1} suffix="%" />
            <div className="label">Pairing accuracy</div>
          </div>
        </div>
      </div>

      <section id="features">
        <div className="wrap">
          <div className="section-head">
            <div className="kicker">Features</div>
            <h2>Everything an arbiter actually needs</h2>
            <p>
              Built around how tournaments really run — not a generic project board with chess terms
              bolted on.
            </p>
          </div>
          <div className="product-gallery">
            <article className="product-card product-card-wide">
              <div className="product-copy">
                <span className="product-number">01</span>
                <h3>Run every tournament from one workspace</h3>
                <p>See formats, status, dates and player counts at a glance.</p>
              </div>
              <div className="product-frame">
                <img
                  src={tournamentsScreenshot}
                  alt="ChessManager tournaments workspace showing three competitions"
                  loading="lazy"
                />
              </div>
            </article>
            <article className="product-card">
              <div className="product-copy">
                <span className="product-number">02</span>
                <h3>Turn registrations into a clear queue</h3>
                <p>Track published forms, incoming entries and approvals without spreadsheets.</p>
              </div>
              <div className="product-frame">
                <img
                  src={registrationsScreenshot}
                  alt="ChessManager registration forms and entry review counts"
                  loading="lazy"
                />
              </div>
            </article>
            <article className="product-card">
              <div className="product-copy">
                <span className="product-number">03</span>
                <h3>Keep player groups ready to reuse</h3>
                <p>Organize academy batches and rated players once, then use them anywhere.</p>
              </div>
              <div className="product-frame">
                <img
                  src={clubsScreenshot}
                  alt="ChessManager clubs page with reusable player groups"
                  loading="lazy"
                />
              </div>
            </article>
            <article className="product-card product-card-wide product-card-reverse">
              <div className="product-copy">
                <span className="product-number">04</span>
                <h3>Give the right access to every official</h3>
                <p>
                  Add staff and arbiters with focused permissions for smooth tournament operations.
                </p>
              </div>
              <div className="product-frame">
                <img
                  src={staffScreenshot}
                  alt="ChessManager staff and arbiters access management page"
                  loading="lazy"
                />
              </div>
            </article>
            <article className="product-card product-card-wide">
              <div className="product-copy">
                <span className="product-number">05</span>
                <h3>Publish standings players can follow live</h3>
                <p>Share a clean public page for results, pairings and tournament information.</p>
              </div>
              <div className="product-frame">
                <img
                  src={standingsScreenshot}
                  alt="Public ChessManager tournament standings after round five"
                  loading="lazy"
                />
              </div>
            </article>
          </div>
        </div>
      </section>

      <section id="how">
        <div className="wrap">
          <div className="section-head">
            <div className="kicker">How it works</div>
            <h2>From empty page to round one</h2>
          </div>
          <div className="steps">
            <div className="step">
              <div className="n">01</div>
              <h3>Create a tournament</h3>
              <p>
                Pick a format and dates. Decide standalone, or part of an event — you can change
                this later.
              </p>
            </div>
            <div className="step">
              <div className="n">02</div>
              <h3>Open registration</h3>
              <p>
                Share your tournament&apos;s page. Players sign up and ratings sync automatically.
              </p>
            </div>
            <div className="step">
              <div className="n">03</div>
              <h3>Run each round</h3>
              <p>
                Pairings generate on schedule. Enter results from any device, standings update
                instantly.
              </p>
            </div>
            <div className="step">
              <div className="n">04</div>
              <h3>Close it out</h3>
              <p>
                Final wall chart, exports, and rating submission ready the moment the last game
                ends.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section>
        <div className="wrap">
          <div className="section-head">
            <div className="kicker">Structure</div>
            <h2>Standalone or grouped — your call, per tournament</h2>
            <p>
              An event is just an optional folder. Nothing about a tournament changes based on
              whether it&apos;s inside one.
            </p>
          </div>
          <div className="split">
            <div className="split-card">
              <h3>⚑ Standalone tournament</h3>
              <p>
                Runs entirely on its own page — its own registration link, wall chart and results.
              </p>
              <div className="split-mini">
                <div className="split-row">
                  <span>City Club Championship</span>
                  <span className="dim">Oct 25</span>
                </div>
                <div className="split-row">
                  <span>School Under-14 Cup</span>
                  <span className="dim">Completed</span>
                </div>
              </div>
            </div>
            <div className="split-card">
              <h3>≡ Grouped under an event</h3>
              <p>
                Several tournaments sharing one event page, venue and branding — while each keeps
                its own bracket.
              </p>
              <div className="split-mini">
                <div className="split-row">
                  <span>Morning Blitz</span>
                  <span className="dim">Round 3</span>
                </div>
                <div className="split-row">
                  <span>Weekend Rapid</span>
                  <span className="dim">Draft</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section>
        <div className="wrap">
          <div className="cta-band">
            <h2>Your next tournament starts here</h2>
            <p>Set up pairings and registration in under five minutes.</p>
            <Link to="/auth" search={{ mode: "signup" }} className="btn btn-primary">
              Create your first tournament
            </Link>
          </div>
        </div>
      </section>

      <footer>
        <div className="wrap">
          <div className="logo">
            <img src="/favicon.svg" alt="ChessManager" className="logo-img" />
            chessmanager.in
          </div>
          <div className="fl">
            <a href="#features">Features</a>
            <a href="/support?page=help">Docs</a>
            <a href="#">Contact</a>
          </div>
        </div>
      </footer>
    </div>
  );
}

type AnimatedStatProps = {
  value: number;
  decimals?: number;
  suffix?: string;
};

function AnimatedStat({ value, decimals = 0, suffix = "" }: AnimatedStatProps) {
  const elementRef = useRef<HTMLDivElement>(null);
  const [displayValue, setDisplayValue] = useState(0);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplayValue(value);
      return;
    }

    let animationFrame = 0;
    const startAnimation = () => {
      const startedAt = performance.now();
      const duration = 1600;

      const update = (now: number) => {
        const progress = Math.min((now - startedAt) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 4);
        setDisplayValue(value * eased);

        if (progress < 1) {
          animationFrame = requestAnimationFrame(update);
        } else {
          setDisplayValue(value);
        }
      };

      animationFrame = requestAnimationFrame(update);
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        startAnimation();
      },
      { threshold: 0.35 },
    );
    observer.observe(element);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(animationFrame);
    };
  }, [value]);

  const formattedValue = displayValue.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return (
    <div ref={elementRef} className="num" aria-label={`${value.toLocaleString("en-US")} ${suffix}`}>
      {formattedValue}
      {suffix}
    </div>
  );
}
