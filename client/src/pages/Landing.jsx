import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import SwishLogo from "../components/SwishLogo";
import SocialIcon from "../components/SocialIcon";
import Avatar from "../components/Avatar";
import "./Landing.css";

<<<<<<< HEAD
const SIDEBAR_DEMO_ITEMS = [
  ["home", 0],
  ["compass", 1],
  ["search", -1],
  ["message", 2],
  ["bell", -1],
  ["plus", -1],
  ["user", 3],
];

const FEATURES = [
  {
    id: "feed",
    label: "Home Feed",
    action: "Like, comment, and share campus moments",
    url: "swish.campus/home",
    railIndex: 0,
  },
  {
    id: "explore",
    label: "Explore",
    action: "Discover student clubs, events, and posts",
    url: "swish.campus/explore",
    railIndex: 1,
  },
  {
    id: "messages",
    label: "Messages",
    action: "Chat directly with friends and classmates",
    url: "swish.campus/messages",
    railIndex: 2,
  },
  {
    id: "profile",
    label: "Profile",
    action: "Showcase your bio, posts, and connections",
    url: "swish.campus/profile",
    railIndex: 3,
  },
];

// Pixel-exact cursor targets inside .landing-app-body
const CURSOR_KEYFRAMES = [
  // 0: Hover Like button on Home Feed
  { x: 92, y: 294, clicking: false, view: 0, liked: false, targetRail: -1 },
  // 1: Click Like button on Home Feed
  { x: 92, y: 294, clicking: true, view: 0, liked: true, targetRail: -1 },
  // 2: Glide to Explore icon in left rail (center: x=26, y=69)
  { x: 26, y: 69, clicking: false, view: 0, liked: true, targetRail: 1 },
  // 3: Click Explore icon -> pop Explore view & callout
  { x: 26, y: 69, clicking: true, view: 1, liked: true, targetRail: 1 },
  // 4: Inspect Explore feed
  { x: 220, y: 175, clicking: false, view: 1, liked: true, targetRail: -1 },
  // 5: Glide to Messages icon in left rail (center: x=26, y=149)
  { x: 26, y: 149, clicking: false, view: 1, liked: true, targetRail: 2 },
  // 6: Click Messages icon -> pop Messages view & callout
  { x: 26, y: 149, clicking: true, view: 2, liked: true, targetRail: 2 },
  // 7: Inspect Messages thread
  { x: 260, y: 220, clicking: false, view: 2, liked: true, targetRail: -1 },
  // 8: Glide to Profile icon in left rail (center: x=26, y=269)
  { x: 26, y: 269, clicking: false, view: 2, liked: true, targetRail: 3 },
  // 9: Click Profile icon -> pop Profile view & callout
  { x: 26, y: 269, clicking: true, view: 3, liked: true, targetRail: 3 },
  // 10: Inspect Profile grid
  { x: 220, y: 280, clicking: false, view: 3, liked: true, targetRail: -1 },
  // 11: Glide back to Home icon (center: x=26, y=29)
  { x: 26, y: 29, clicking: false, view: 3, liked: true, targetRail: 0 },
];

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = (e) => setReduced(e.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

function DemoCursor({ x, y, clicking }) {
  return (
    <div
      className={`landing-demo-cursor ${clicking ? "is-clicking" : ""}`}
      style={{ left: `${x}px`, top: `${y}px` }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
        <path
          d="M5 3l14 9-6.2 1.6L10 20 5 3Z"
          fill="#ffffff"
          stroke="#111113"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
      {clicking && <span className="landing-cursor-ripple" />}
    </div>
  );
}

function DemoPost({
  author,
  detail,
  imageTitle,
  imageMeta,
  caption,
  likesCount,
  liked = false,
  commentsCount = 3,
  commentPreview = null,
}) {
  return (
    <article className="landing-demo-post">
      <header className="landing-demo-heading">
        <Avatar user={{ name: author }} size={32} />
        <div className="landing-demo-author">
          <strong>{author}</strong>
          <small>{detail}</small>
        </div>
        <span className="landing-demo-more">
          <SocialIcon name="more" size={16} />
        </span>
      </header>

      <div className="landing-demo-image">
        <span>{imageTitle}</span>
        {imageMeta && <small>{imageMeta}</small>}
      </div>

      <div className="landing-demo-actions">
        <span className={`landing-demo-action ${liked ? "is-liked" : ""}`}>
          <SocialIcon name="heart" size={17} />
          <span>{liked ? "Liked" : "Like"}</span>
        </span>
        <span className="landing-demo-action">
          <SocialIcon name="message" size={17} />
          <span>Comment</span>
        </span>
        <small>
          {likesCount} likes · {commentsCount} comments
        </small>
      </div>

      <p className="landing-demo-caption">
        <strong>{author}</strong> {caption}
      </p>

      {commentPreview && (
        <p className="landing-demo-comment">
          <strong>{commentPreview.author}</strong> {commentPreview.text}
        </p>
      )}
    </article>
  );
}

function AnimatedShowcase({ activeFeature, onAutoFeature, manualOverride, reducedMotion }) {
  const frameRef = useRef(null);
  const [inView, setInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(() => !document.hidden);
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    const node = frameRef.current;
    if (!node) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { threshold: 0.15 }
    );
=======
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

>>>>>>> origin/main
    observer.observe(node);
    return () => observer.disconnect();
  }, [revealed]);

<<<<<<< HEAD
  useEffect(() => {
    const onVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const running = !reducedMotion && !manualOverride && inView && tabVisible;

  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => {
      setStepIndex((prev) => {
        const next = (prev + 1) % CURSOR_KEYFRAMES.length;
        onAutoFeature(CURSOR_KEYFRAMES[next].view);
        return next;
      });
    }, 1150);
    return () => window.clearInterval(timer);
  }, [running, onAutoFeature]);

  const kf = CURSOR_KEYFRAMES[stepIndex];
  const viewIndex = manualOverride ? activeFeature : kf.view;
  const feature = FEATURES[viewIndex] || FEATURES[0];
  const liked = manualOverride ? true : kf.liked;

  return (
    <div ref={frameRef} className="landing-browser" aria-hidden="true">
      <div className="landing-browser-chrome">
        <div className="landing-browser-dots">
          <span />
          <span />
          <span />
        </div>
        <div className="landing-browser-url">{feature.url}</div>
      </div>

      <div className="landing-app-frame">
        <div className="landing-app-topbar">
          <span className="landing-app-menu">
            <SocialIcon name="menu" size={16} />
          </span>
          <SwishLogo tone="dark" height={16} decorative />
          <span className="landing-app-topbar-meta">Campus</span>
        </div>

        <div className="landing-app-body">
          {!reducedMotion && !manualOverride && (
            <DemoCursor x={kf.x} y={kf.y} clicking={kf.clicking} />
          )}

          <div className="landing-app-rail">
            {SIDEBAR_DEMO_ITEMS.map(([icon, matchIndex]) => (
              <span
                key={icon}
                className={`landing-rail-icon ${
                  feature.railIndex === matchIndex ? "is-active" : ""
                } ${
                  !manualOverride && kf.clicking && kf.targetRail === matchIndex
                    ? "is-clicked"
                    : ""
                }`}
              >
                <SocialIcon name={icon} size={16} />
              </span>
            ))}
          </div>

          <div className="landing-app-feed" key={viewIndex}>
            {viewIndex === 0 && (
              <>
                <div className="landing-feed-heading">
                  <span>Home</span>
                  <span>Campus feed</span>
                </div>
                <DemoPost
                  author="Student"
                  detail="Today · Campus life"
                  imageTitle="AFTERNOON ON CAMPUS"
                  imageMeta="01 / 06"
                  caption="Took the long way back after class today."
                  likesCount={liked ? 25 : 24}
                  liked={liked}
                  commentsCount={4}
                  commentPreview={
                    liked
                      ? { author: "Senior Student", text: "The light on the quad is unreal today." }
                      : null
                  }
                />
              </>
            )}

            {viewIndex === 1 && (
              <>
                <div className="landing-feed-heading">
                  <span>Explore</span>
                  <span>Across campus</span>
                </div>
                <div className="landing-explore-search">Search people and posts</div>
                <div className="landing-explore-list">
                  <div className="landing-explore-item">
                    <span>Campus life</span>
                    <strong>Moments between classes</strong>
                    <small>Student · 24 likes</small>
                  </div>
                  <div className="landing-explore-item">
                    <span>Student clubs</span>
                    <strong>Open studio this Friday</strong>
                    <small>Design Club · 18 likes</small>
                  </div>
                  <div className="landing-explore-item">
                    <span>Study groups</span>
                    <strong>Quiet corner on the 3rd floor</strong>
                    <small>Study Group · 14 likes</small>
                  </div>
                </div>
              </>
            )}

            {viewIndex === 2 && (
              <div className="landing-messages-preview">
                <div className="landing-feed-heading">
                  <span>Messages</span>
                  <span>Direct</span>
                </div>
                <div className="landing-message-person">
                  <Avatar user={{ name: "Student" }} size={32} />
                  <div>
                    <strong>Student</strong>
                    <small>@student · Campus</small>
                  </div>
                  <span className="landing-presence">Active</span>
                </div>
                <div className="landing-message-thread">
                  <time>Today, 2:14 PM</time>
                  <p className="landing-bubble">
                    Are you heading to the student market after class?
                  </p>
                  <p className="landing-bubble is-mine">
                    Yes, wrapping up now. Meet by the library?
                  </p>
                  <p className="landing-bubble">Sounds good, see you in five.</p>
                </div>
                <div className="landing-demo-composer">
                  <span>Write a message…</span>
                  <span>↑</span>
                </div>
              </div>
            )}

            {viewIndex === 3 && (
              <div className="landing-profile-preview">
                <div className="landing-feed-heading">
                  <span>Profile</span>
                  <span>@student</span>
                </div>
                <div className="landing-profile-head">
                  <Avatar user={{ name: "Student" }} size={48} />
                  <div>
                    <strong>Student</strong>
                    <small>Campus · Class of 2027</small>
                  </div>
                </div>
                <div className="landing-profile-stats">
                  <span><strong>18</strong> posts</span>
                  <span><strong>246</strong> followers</span>
                  <span><strong>182</strong> following</span>
                </div>
                <div className="landing-profile-grid">
                  <span>Campus</span>
                  <span>Studio</span>
                  <span>Library</span>
                  <span>Events</span>
                  <span>Notes</span>
                  <span>Clubs</span>
                </div>
              </div>
            )}
          </div>
          <div className="landing-demo-callout" key={feature.id}>
            <span className="landing-callout-badge">{feature.label}</span>
            <span className="landing-callout-text">{feature.action}</span>
          </div>
        </div>
      </div>
    </div>
  );
=======
  return [ref, revealed];
>>>>>>> origin/main
}

export default function Landing() {
  const [menuOpen, setMenuOpen] = useState(false);
<<<<<<< HEAD
  const [activeFeature, setActiveFeature] = useState(0);
  const [manualOverride, setManualOverride] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const closeMenu = () => setMenuOpen(false);

  const handleSelectFeature = (index) => {
    setManualOverride(true);
    setActiveFeature(index);
  };

  return (
    <main className="landing-page">
      <header className="landing-nav">
        <a
          className="landing-brand"
          href="#home"
          aria-label="SWISH home"
          onClick={closeMenu}
        >
          <SwishLogo tone="dark" height={24} decorative />
        </a>
        <button
          className="landing-menu-toggle"
          type="button"
          aria-expanded={menuOpen}
          aria-controls="landing-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? "Close" : "Menu"}
        </button>
        <nav
          id="landing-navigation"
          className={menuOpen ? "is-open" : ""}
          aria-label="Main navigation"
        >
          <a href="#home" onClick={closeMenu}>Home</a>
          <a href="#features" onClick={closeMenu}>Features</a>
          <a href="#about" onClick={closeMenu}>About</a>
          <Link className="landing-nav-cta" to="/login" onClick={closeMenu}>
            Login
          </Link>
        </nav>
      </header>

      <section className="landing-hero" id="home" aria-labelledby="landing-title">
        <div className="landing-hero-copy">
          <p className="landing-eyebrow">A PLACE TO SHOW UP</p>
          <h1 id="landing-title">Good things happen when you show up.</h1>
          <p className="landing-lede">
            Share what&apos;s happening, find your people, and keep the conversation going with your campus community.
          </p>
          <div className="landing-hero-actions">
            <Link className="landing-button" to="/register">
              Get Started
            </Link>
            <a className="landing-button secondary" href="#features">
              Explore
            </a>
          </div>
        </div>

        <div className="landing-hero-visual" id="features">
          <AnimatedShowcase
            activeFeature={activeFeature}
            onAutoFeature={setActiveFeature}
            manualOverride={manualOverride}
            reducedMotion={reducedMotion}
          />
          <div className="landing-feature-pills" role="tablist" aria-label="App features">
            {FEATURES.map((feature, index) => (
              <button
                key={feature.id}
                type="button"
                role="tab"
                aria-selected={activeFeature === index}
                className={`landing-feature-pill ${
                  activeFeature === index ? "is-active" : ""
                }`}
                onClick={() => handleSelectFeature(index)}
              >
                {feature.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="landing-about" id="about" aria-labelledby="landing-about-title">
        <p className="landing-eyebrow">WHY SWISH</p>
        <h2 id="landing-about-title">A little more connected to the place you&apos;re in.</h2>
        <p>
          SWISH gives campus life a place to be shared: the people you meet, the moments in between, and the conversations that make a community feel close.
        </p>
      </section>

      <section className="landing-cta" aria-labelledby="landing-cta-title">
        <p className="landing-eyebrow">YOUR CAMPUS IS HERE</p>
        <h2 id="landing-cta-title">Show up as you are.</h2>
        <p>Make space for the people and moments around you.</p>
        <Link className="landing-button" to="/register">
          Sign Up
        </Link>
      </section>

      <footer className="landing-footer">
        <div>
          <a className="landing-brand" href="#home" aria-label="SWISH home">
            <SwishLogo tone="dark" height={20} decorative />
          </a>
          <p>© 2026 SWISH</p>
        </div>
        <nav aria-label="Footer navigation">
          <a href="#home">Home</a>
          <a href="#features">Features</a>
          <a href="#about">About</a>
          <Link to="/login">Login</Link>
          <Link to="/register">Sign Up</Link>
        </nav>
      </footer>
    </main>
=======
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
>>>>>>> origin/main
  );
}
