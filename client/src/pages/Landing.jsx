import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import "./Landing.css";

const FEATURES = [
  {
    id: "home-feed",
    label: "Home Feed",
    title: "Your campus, as it happens.",
    description:
      "Catch the moments your friends and campus community choose to share, all in one place.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2.5" />
        <path d="M7 9h10M7 13h6" />
      </svg>
    ),
  },
  {
    id: "profile",
    label: "Profile",
    title: "A profile that feels like you.",
    description:
      "Share a little about yourself, find your people, and follow the campus voices you want to hear from.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="8.5" r="3.5" />
        <path d="M5 19.5c1.6-3.3 4.1-5 7-5s5.4 1.7 7 5" />
      </svg>
    ),
  },
  {
    id: "messaging",
    label: "Messaging",
    title: "Keep the conversation going.",
    description:
      "Turn a hello into a real conversation with direct messages in one calm, familiar place.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4.5 6.5A2.5 2.5 0 0 1 7 4h10a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 17 16h-5.2L7 19.8V16H7a2.5 2.5 0 0 1-2.5-2.5v-7Z" />
      </svg>
    ),
  },
  {
    id: "explore",
    label: "Explore",
    title: "Find what’s happening around you.",
    description:
      "Look beyond your feed and discover posts and people from across your campus community.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4 4" />
      </svg>
    ),
  },
  {
    id: "likes-and-comments",
    label: "Likes and Comments",
    title: "A small moment, shared.",
    description:
      "React to a post or leave a thought. The everyday details are where conversations begin.",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 19.5s-7-4.4-7-9.8A4.2 4.2 0 0 1 12 6.8a4.2 4.2 0 0 1 7 2.9c0 5.4-7 9.8-7 9.8Z" />
      </svg>
    ),
  },
];

function useScrollReveal() {
  const ref = useRef(null);
  const [revealed, setRevealed] = useState(
    () =>
      typeof window === "undefined" ||
      typeof window.IntersectionObserver !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  useEffect(() => {
    if (revealed) return undefined;
    const node = ref.current;
    if (!node) return undefined;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -32px 0px" }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [revealed]);

  return [ref, revealed];
}

export default function Landing() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [featuresRef, featuresVisible] = useScrollReveal();
  const [aboutRef, aboutVisible] = useScrollReveal();
  const [ctaRef, ctaVisible] = useScrollReveal();

  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const scrollToSection = useCallback((event, sectionId) => {
    event.preventDefault();
    setMenuOpen(false);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const behavior = reducedMotion ? "auto" : "smooth";

    if (sectionId === "home") {
      window.history.replaceState(null, "", "#home");
      window.scrollTo({ top: 0, behavior });
      return;
    }

    const target = document.getElementById(sectionId);
    if (!target) return;

    const nav = document.querySelector(".landing-nav");
    const navHeight = nav ? nav.getBoundingClientRect().height : 0;
    const targetTop = Math.max(0, target.getBoundingClientRect().top + window.scrollY - navHeight);

    window.history.replaceState(null, "", `#${sectionId}`);
    window.scrollTo({ top: targetTop, behavior });
  }, []);

  return (
    <div className="landing-page">
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <a
            className="landing-brand"
            href="#home"
            aria-label="SWISH home"
            onClick={(event) => scrollToSection(event, "home")}
          >
            swish<span>.</span>
          </a>

          <button
            className="landing-menu-toggle"
            type="button"
            aria-expanded={menuOpen}
            aria-controls="landing-navigation"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? "Close" : "Menu"}
          </button>

          <nav
            id="landing-navigation"
            className={menuOpen ? "is-open" : ""}
            aria-label="Main navigation"
          >
            <a href="#home" onClick={(event) => scrollToSection(event, "home")}>
              Home
            </a>
            <a href="#features" onClick={(event) => scrollToSection(event, "features")}>
              Features
            </a>
            <a href="#about" onClick={(event) => scrollToSection(event, "about")}>
              About
            </a>
            <Link className="landing-nav-cta" to="/login" onClick={closeMenu}>
              Login
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="landing-hero" id="home" aria-labelledby="landing-title">
          <div className="landing-container landing-hero-inner">
            <p className="landing-eyebrow">A PLACE TO SHOW UP</p>
            <h1 id="landing-title">Good things happen when you show up.</h1>
            <p className="landing-lede">
              Share what&apos;s happening, find your people, and keep the conversation going with
              your campus community.
            </p>
            <div className="landing-hero-actions">
              <Link className="landing-button" to="/register">
                Get Started
              </Link>
              <a
                className="landing-button secondary"
                href="#features"
                onClick={(event) => scrollToSection(event, "features")}
              >
                Explore
              </a>
            </div>
          </div>
        </section>

        <section
          className="landing-features"
          id="features"
          aria-labelledby="landing-features-title"
          ref={featuresRef}
        >
          <div className="landing-container">
            <header className={`landing-section-header${featuresVisible ? " is-visible" : ""}`}>
              <p className="landing-eyebrow">FEATURES</p>
              <h2 id="landing-features-title">Everything your campus needs to stay close.</h2>
              <p>
                Simple, familiar tools built around everyday moments — without the noise.
              </p>
            </header>

            <div className="landing-feature-grid">
              {FEATURES.map((feature, index) => (
                <article
                  key={feature.id}
                  className={`landing-feature-card${featuresVisible ? " is-visible" : ""}`}
                  style={{ "--card-delay": `${index * 55}ms` }}
                >
                  <div className="landing-feature-card-top">
                    <span className="landing-feature-icon">{feature.icon}</span>
                    <span className="landing-feature-meta">
                      <span className="landing-feature-num">0{index + 1}</span>
                      <span aria-hidden="true">·</span>
                      <span>{feature.label}</span>
                    </span>
                  </div>
                  <h3>{feature.title}</h3>
                  <p>{feature.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section
          className="landing-about"
          id="about"
          aria-labelledby="landing-about-title"
          ref={aboutRef}
        >
          <div className={`landing-container landing-about-inner${aboutVisible ? " is-visible" : ""}`}>
            <div className="landing-about-heading">
              <p className="landing-eyebrow">WHY SWISH</p>
              <h2 id="landing-about-title">A little more connected to the place you’re in.</h2>
            </div>
            <div className="landing-about-copy">
              <p>
                SWISH gives campus life a place to be shared: the people you meet, the moments in
                between, and the conversations that make a community feel close.
              </p>
              <p className="landing-about-note">
                Designed as a campus-focused social network where students can follow friends,
                discover what&apos;s happening nearby, and stay in touch without the clutter.
              </p>
            </div>
          </div>
        </section>

        <section
          className="landing-cta"
          aria-labelledby="landing-cta-title"
          ref={ctaRef}
        >
          <div className={`landing-container landing-cta-inner${ctaVisible ? " is-visible" : ""}`}>
            <p className="landing-eyebrow">YOUR CAMPUS IS HERE</p>
            <h2 id="landing-cta-title">Show up as you are.</h2>
            <p>Make space for the people and moments around you.</p>
            <div className="landing-cta-actions">
              <Link className="landing-button" to="/register">
                Get Started
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container landing-footer-inner">
          <div className="landing-footer-brand">
            <a
              className="landing-brand"
              href="#home"
              aria-label="SWISH home"
              onClick={(event) => scrollToSection(event, "home")}
            >
              swish<span>.</span>
            </a>
            <p>© 2026 SWISH</p>
          </div>
          <nav aria-label="Footer navigation">
            <a href="#home" onClick={(event) => scrollToSection(event, "home")}>
              Home
            </a>
            <a href="#features" onClick={(event) => scrollToSection(event, "features")}>
              Features
            </a>
            <a href="#about" onClick={(event) => scrollToSection(event, "about")}>
              About
            </a>
            <Link to="/login">Login</Link>
            <Link to="/register">Sign Up</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
