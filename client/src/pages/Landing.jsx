import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import "./Landing.css";

const FEATURES = [
  { title: "Your campus, as it happens.", label: "Home Feed", description: "Catch the moments your friends and campus community choose to share, all in one place." },
  { title: "A profile that feels like you.", label: "Profile", description: "Share a little about yourself, find your people, and follow the campus voices you want to hear from." },
  { title: "Keep the conversation going.", label: "Messaging", description: "Turn a hello into a real conversation with direct messages in one calm, familiar place." },
  { title: "Find what’s happening around you.", label: "Explore", description: "Look beyond your feed and discover posts and people from across your campus community." },
  { title: "A small moment, shared.", label: "Likes and Comments", description: "React to a post or leave a thought. The everyday details are where conversations begin." },
];

function usePinnedShowcase(trackRef) {
  const [enabled, setEnabled] = useState(() => window.matchMedia("(min-width: 901px) and (min-height: 651px) and (prefers-reduced-motion: no-preference)").matches);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 901px) and (min-height: 651px) and (prefers-reduced-motion: no-preference)");
    const update = (event) => setEnabled(event.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const [activeIndex, setActiveIndex] = useState(0);
  const activeRef = useRef(0);
  const [shownIndex, setShownIndex] = useState(0);
  const [phase, setPhase] = useState("in");
  const timerRef = useRef(null);

  const selectFeature = useCallback((nextIndex) => {
    const next = Math.max(0, Math.min(FEATURES.length - 1, nextIndex));
    if (next === activeRef.current) return;
    activeRef.current = next;
    setActiveIndex(next);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (!enabled) {
      setShownIndex(next);
      setPhase("in");
      return;
    }
    setPhase("out");
    timerRef.current = window.setTimeout(() => {
      setShownIndex(next);
      setPhase("in");
      timerRef.current = null;
    }, 240);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    let frame = 0;
    const updateFromScroll = () => {
      frame = 0;
      const track = trackRef.current;
      if (!track) return;
      const top = track.getBoundingClientRect().top + window.scrollY;
      const offset = Math.max(0, window.scrollY - top);
      selectFeature(Math.floor(offset / Math.max(1, window.innerHeight)));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(updateFromScroll);
    };
    updateFromScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [enabled, selectFeature, trackRef]);

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
  }, []);

  return { activeIndex, shownIndex, phase, enabled, selectFeature };
}

function ProductCard({ featureIndex, phase, animate }) {
  const cardRef = useRef(null);
  const [inView, setInView] = useState(false);
  const [tabVisible, setTabVisible] = useState(() => !document.hidden);
  const [demoStep, setDemoStep] = useState(0);

  useEffect(() => {
    const node = cardRef.current;
    if (!node) return undefined;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.15 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const updateVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  useEffect(() => {
    if (!animate || !inView || !tabVisible) return undefined;
    const interval = window.setInterval(() => setDemoStep((step) => (step + 1) % 6), 1450);
    return () => window.clearInterval(interval);
  }, [animate, inView, tabVisible, featureIndex]);

  useEffect(() => {
    if (featureIndex !== 0 || demoStep !== 4) return;
    const scroll = cardRef.current?.querySelector(".landing-feed-scroll");
    scroll?.scrollTo({ top: scroll.scrollHeight, behavior: "smooth" });
  }, [demoStep, featureIndex]);

  useEffect(() => {
    if (featureIndex !== 0 || demoStep !== 0) return;
    const scroll = cardRef.current?.querySelector(".landing-feed-scroll");
    scroll?.scrollTo({ top: 0, behavior: "auto" });
  }, [demoStep, featureIndex]);

  const feature = FEATURES[featureIndex];
  return <div className="landing-device" id="landing-product-card" ref={cardRef} aria-label={`SWISH ${feature.label} product preview`}>
    <div className="landing-device-bar"><span>swish</span><span aria-hidden="true">···</span></div>
    <div className={`landing-device-screen is-${phase}`} aria-live="polite" aria-atomic="true">
      {featureIndex === 0 && <FeedScene key={featureIndex} demoStep={demoStep} />}
      {featureIndex === 1 && <ProfileScene key={featureIndex} demoStep={demoStep} />}
      {featureIndex === 2 && <MessagesScene demoStep={demoStep} />}
      {featureIndex === 3 && <ExploreScene demoStep={demoStep} />}
      {featureIndex === 4 && <ReactionsScene key={featureIndex} demoStep={demoStep} />}
    </div>
  </div>;
}

function FeedScene({ demoStep }) {
  const [liked, setLiked] = useState(false);
  return <div className="landing-feed-scroll" tabIndex="0" aria-label="Scrollable sample home feed">
    <div className="landing-feed-heading"><span>Home</span><span>For you</span></div>
    <article className="landing-demo-post">
      <PostHeading initials="MC" username="maya.chen" detail="Today · Campus life" />
      <div className="landing-demo-image" role="img" aria-label="A warm afternoon on campus"><span>AFTERNOON<br />ON CAMPUS</span><small>01 / 06</small></div>
      <div className="landing-demo-actions"><button type="button" aria-pressed={liked} onClick={() => setLiked((value) => !value)}>{liked ? "♥ Liked" : "♡ Like"}</button><span>Comment</span><small>{liked ? 25 : 24} likes</small></div>
      <p><b>maya.chen</b> Took the long way back after class today.</p>
      {demoStep >= 2 && <p className="landing-demo-comment"><b>noah.k</b> The light is unreal this time of year.</p>}
    </article>
    {demoStep >= 2 && <article className="landing-demo-post landing-demo-post-next">
      <PostHeading initials="JL" username="jules.lee" detail="Yesterday · Around campus" />
      <div className="landing-demo-image landing-demo-image-second" role="img" aria-label="A quiet campus study table"><span>BETWEEN<br />CLASSES</span><small>02 / 06</small></div>
      <div className="landing-demo-actions"><span>♡ Like</span><span>Comment</span><small>18 likes</small></div>
      <p><b>jules.lee</b> Found a quiet corner for a little while.</p>
    </article>}
  </div>;
}

function PostHeading({ initials, username, detail }) {
  return <header className="landing-demo-heading"><i>{initials}</i><span><b>{username}</b><small>{detail}</small></span><span className="landing-more" aria-hidden="true">···</span></header>;
}

function ProfileScene({ demoStep }) {
  const [followOverride, setFollowOverride] = useState(null);
  const followed = followOverride ?? demoStep >= 3;
  return <div className="landing-scene-content">
    <div className="landing-scene-title">Profile <span>···</span></div>
    <div className="landing-profile-head"><i>MC</i><div><b>Maya Chen</b><small>@maya.chen</small><small>Design · Class of 2027</small></div><button type="button" aria-pressed={followed} onClick={() => setFollowOverride(!followed)}>{followed ? "Following" : "Follow"}</button></div>
    <div className="landing-profile-bio">Making things, finding good coffee, taking the scenic route.</div>
    <div className="landing-profile-stats"><span><b>18</b> posts</span><span><b>246</b> followers</span><span><b>182</b> following</span></div>
    <div className={`landing-profile-grid ${demoStep >= 3 ? "is-active" : ""}`} aria-label="Maya's recent posts"><i>Campus</i><i>Studio</i><i>Weekend</i><i>Notes</i><i>Friends</i><i>Details</i></div>
  </div>;
}

function MessagesScene({ demoStep }) {
  return <div className="landing-scene-content landing-messages-scene">
    <div className="landing-scene-title">Messages <span>···</span></div>
    <div className="landing-message-person"><i>JL</i><span><b>Jules Lee</b><small>@jules.lee · Campus</small></span><span className="landing-presence">Active</span></div>
    <div className="landing-message-thread"><time>Today, 2:14 PM</time><p className="landing-bubble">Hey, are you going to the student market after class?</p><p className="landing-bubble is-mine">I was thinking about it. What time?</p>{demoStep >= 3 && <p className="landing-bubble">Around four. I’ll meet you by the library?</p>}{demoStep >= 4 && <time className="landing-message-status">Delivered · just now</time>}</div>
    <div className="landing-message-compose"><span>Write a message…</span><b aria-hidden="true">↑</b></div>
  </div>;
}

function ExploreScene({ demoStep }) {
  return <div className="landing-scene-content">
    <div className="landing-scene-title">Explore <span>⌕</span></div>
    <div className="landing-explore-search">Search people and posts</div>
    <div className={`landing-explore-feed ${demoStep >= 3 ? "is-scrolled" : ""}`}>
      <article><span>Campus life</span><b>Little moments between classes</b><small>maya.chen · 24 likes</small></article>
      <article><span>Student clubs</span><b>Open studio this Friday</b><small>design.collective · 18 likes</small></article>
      <article><span>People</span><b>Find your campus community</b><small>People to discover</small></article>
      <article><span>Campus life</span><b>A quiet place to reset</b><small>jules.lee · 12 likes</small></article>
    </div>
  </div>;
}

function ReactionsScene({ demoStep }) {
  const [likeOverride, setLikeOverride] = useState(null);
  const liked = likeOverride ?? demoStep >= 1;
  return <div className="landing-scene-content">
    <div className="landing-scene-title">A post from your community <span>···</span></div>
    <PostHeading initials="AR" username="ari.rivera" detail="Today · Around campus" />
    <div className="landing-demo-image landing-reaction-image" role="img" aria-label="Late afternoon at the campus garden"><span>A GOOD DAY<br />TO TAKE THE LONG WAY</span></div>
    <div className="landing-demo-actions"><button type="button" aria-pressed={liked} onClick={() => setLikeOverride(!liked)}>{liked ? "♥ Liked" : "♡ Like"}</button><span>Comment</span><small>{liked ? 38 : 37} likes</small></div>
    <p className="landing-reaction-caption"><b>ari.rivera</b> Found a new favorite way back.</p>
    {demoStep >= 2 && <div className="landing-reaction-comment"><b>maya.chen</b><span>This is such a good spot 🌿</span><small>now</small></div>}
    <div className="landing-message-compose"><span>Add a comment…</span><b>Post</b></div>
  </div>;
}

export default function Landing() {
  const [menuOpen, setMenuOpen] = useState(false);
  const featureTrackRef = useRef(null);
  const { activeIndex, shownIndex, phase, enabled, selectFeature } = usePinnedShowcase(featureTrackRef);
  const closeMenu = () => setMenuOpen(false);
  const handleTabKeyDown = (event, index) => {
    let nextIndex = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % FEATURES.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + FEATURES.length) % FEATURES.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = FEATURES.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    selectFeature(nextIndex);
    event.currentTarget.parentElement.querySelectorAll('[role="tab"]')[nextIndex]?.focus();
  };

  return <main className="landing-page">
    <header className="landing-nav">
      <a className="landing-brand" href="#home" aria-label="SWISH home" onClick={closeMenu}>swish<span>.</span></a>
      <button className="landing-menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="landing-navigation" onClick={() => setMenuOpen((open) => !open)}>{menuOpen ? "Close" : "Menu"}</button>
      <nav id="landing-navigation" className={menuOpen ? "is-open" : ""} aria-label="Main navigation">
        <a href="#home" onClick={closeMenu}>Home</a><a href="#features" onClick={closeMenu}>Features</a><a href="#about" onClick={closeMenu}>About</a>
        <Link className="landing-nav-cta" to="/login" onClick={closeMenu}>Login</Link>
      </nav>
    </header>

    <section className="landing-experience" aria-label="SWISH product preview">
      <section className="landing-first-hero" id="home" aria-labelledby="landing-title">
        <p className="landing-eyebrow">A PLACE TO SHOW UP</p>
        <h1 id="landing-title">Good things happen when you show up.</h1>
        <p className="landing-lede">Share what's happening, find your people, and keep the conversation going with your campus community.</p>
        <div className="landing-hero-actions"><Link className="landing-button" to="/register">Get Started</Link><a className="landing-button secondary" href="#features">Explore</a></div>
      </section>
      <div className="landing-card-sticky">
        <ProductCard featureIndex={shownIndex} phase={phase} animate={enabled} />
        <p className="landing-preview-caption">A little closer to what's happening.</p>
        <div className="landing-feature-tabs" role="tablist" aria-label="Product preview features">
          {FEATURES.map((feature, index) => <button key={feature.label} type="button" role="tab" aria-selected={activeIndex === index} aria-controls="landing-product-card" onKeyDown={(event) => handleTabKeyDown(event, index)} onClick={() => selectFeature(index)}>{feature.label}</button>)}
        </div>
      </div>
      <div className="landing-feature-track" id="features" ref={featureTrackRef}>
        <section className={`landing-feature-copy is-${phase}`} id="landing-feature-copy" role="tabpanel" aria-live="polite" aria-atomic="true" aria-labelledby="landing-feature-title">
          <p className="landing-eyebrow">0{shownIndex + 1} — {FEATURES[shownIndex].label.toUpperCase()}</p>
          <h2 id="landing-feature-title">{FEATURES[shownIndex].title}</h2>
          <p>{FEATURES[shownIndex].description}</p>
        </section>
        <div className="landing-feature-markers" aria-hidden="true">{FEATURES.map((feature) => <div key={feature.label} />)}</div>
        <div className="landing-feature-list">
          {FEATURES.map((feature, index) => <article key={feature.label}>
            <p className="landing-eyebrow">0{index + 1} — {feature.label.toUpperCase()}</p><h2>{feature.title}</h2><p>{feature.description}</p>
          </article>)}
        </div>
      </div>
    </section>

    <section className="landing-about" id="about" aria-labelledby="landing-about-title">
      <p className="landing-eyebrow">WHY SWISH</p>
      <h2 id="landing-about-title">A little more connected to the place you’re in.</h2>
      <p>SWISH gives campus life a place to be shared: the people you meet, the moments in between, and the conversations that make a community feel close.</p>
    </section>
    <section className="landing-cta" aria-labelledby="landing-cta-title">
      <p className="landing-eyebrow">YOUR CAMPUS IS HERE</p>
      <h2 id="landing-cta-title">Show up as you are.</h2>
      <p>Make space for the people and moments around you.</p>
      <Link className="landing-button" to="/register">Sign Up</Link>
    </section>
    <footer className="landing-footer">
      <div><a className="landing-brand" href="#home">swish<span>.</span></a><p>© 2026 SWISH</p></div>
      <nav aria-label="Footer navigation"><a href="#home">Home</a><a href="#features">Features</a><a href="#about">About</a><Link to="/login">Login</Link><Link to="/register">Sign Up</Link></nav>
    </footer>
  </main>;
}
