import { useCallback, useEffect, useRef, useState } from "react";
import "./SwipeDemo.css";

/* Demo deck for the homepage hero. No Firebase, no real users:
   it only shows visitors how swiping and matching works. */
const DEMO_CARDS = [
  { id: "d1", title: "The portrait of fire",  artist: "Lucía Ferraro",  place: "Montevideo", medium: "Oil on canvas · 60×80",    ph: "sd-ph-1" },
  { id: "d2", title: "King in blue",          artist: "Andrei Popescu", place: "Bucharest",  medium: "Acrylic on board · 50×50", ph: "sd-ph-2" },
  { id: "d3", title: "The wood is changing",  artist: "Luca Bianchi",   place: "Torino",     medium: "Mixed media · 40×60",      ph: "sd-ph-3" },
  { id: "d4", title: "It will come",          artist: "Inês Duarte",    place: "Lisbon",     medium: "Gouache on paper · 30×40", ph: "sd-ph-4" },
  { id: "d5", title: "Salt and distance",     artist: "Stefan Müller",  place: "Vienna",     medium: "Oil on linen · 70×90",     ph: "sd-ph-5" },
];

const THRESHOLD = 90;
const MATCH_AFTER_LIKES = 2;
const MATCH_AFTER_SWIPES = 3;

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const PH = ["sd-ph-1", "sd-ph-2", "sd-ph-3", "sd-ph-4", "sd-ph-5"];

export default function SwipeDemo({ cards, yourWorkUrl, onJoin }) {
  // Cards from settings/homepage (admin "Swipe demo"), or the placeholder deck.
  const loading = cards === undefined;
  const deck = cards?.length >= 2
    ? cards.map((c, i) => ({ ...c, ph: PH[i % PH.length] }))
    : DEMO_CARDS;

  const [index, setIndex] = useState(0);
  const [likes, setLikes] = useState([]);
  const [swipes, setSwipes] = useState(0);
  const [match, setMatch] = useState(null);
  const [dx, setDx] = useState(0);
  const [dy, setDy] = useState(0);
  const [animating, setAnimating] = useState(false);
  const [leaving, setLeaving] = useState(null); // "left" | "right" | null
  const [touched, setTouched] = useState(false);

  const drag = useRef({ active: false, x: 0, y: 0, id: null });
  const rootRef = useRef(null);
  const timers = useRef([]);

  const hintTimers = useRef([]);

  // Hint timers are separate so stopping the hint never cancels a swipe in progress.
  const hintLater = (fn, ms) => { hintTimers.current.push(setTimeout(fn, ms)); };
  const clearHint = () => { hintTimers.current.forEach(clearTimeout); hintTimers.current = []; };
  const later = (fn, ms) => { timers.current.push(setTimeout(fn, ms)); };
  useEffect(() => () => { clearHint(); timers.current.forEach(clearTimeout); }, []);

  const card = deck[index % deck.length];
  const nextCard = deck[(index + 1) % deck.length];
  const thirdCard = deck[(index + 2) % deck.length];

  /* ── Hint: the top card nudges right, then left, so people see the gesture ── */
  const playHint = useCallback(() => {
    if (reducedMotion()) return;
    setAnimating(true);
    hintLater(() => setDx(110), 0);
    hintLater(() => setDx(-110), 900);
    hintLater(() => setDx(0), 1800);
    hintLater(() => setAnimating(false), 2300);
  }, []);

  useEffect(() => {
    if (touched || match || loading) return;
    const el = rootRef.current;
    if (!el) return;
    let loop;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        hintLater(playHint, 700);
        loop = setInterval(playHint, 7000);
      } else {
        clearInterval(loop);
      }
    }, { threshold: 0.5 });
    io.observe(el);
    return () => { io.disconnect(); clearInterval(loop); clearHint(); };
  }, [touched, match, playHint, loading]);

  const stopHint = () => {
    if (touched) return;
    clearHint();
    setTouched(true);
    setAnimating(false);
    setDx(0);
  };

  /* ── Swipe ── */
  const swipe = (dir) => {
    if (leaving || match) return;
    stopHint();
    setAnimating(true);
    setLeaving(dir);
    setDx(dir === "right" ? 520 : -520);
    setDy(dir === "right" ? -30 : 30);

    const liked = dir === "right" ? [...likes, card] : likes;
    const total = swipes + 1;

    later(() => {
      setLikes(liked);
      setSwipes(total);
      setLeaving(null);
      setAnimating(false);
      setDx(0);
      setDy(0);
      setIndex(i => i + 1);
      if (liked.length >= MATCH_AFTER_LIKES || (total >= MATCH_AFTER_SWIPES && liked.length > 0)) {
        setMatch(liked[liked.length - 1]);
      }
    }, 380);
  };

  const reset = () => {
    setMatch(null);
    setLikes([]);
    setSwipes(0);
  };

  /* ── Pointer drag (mouse and touch) ── */
  const onPointerDown = (e) => {
    if (leaving || match) return;
    stopHint();
    drag.current = { active: true, x: e.clientX, y: e.clientY, id: e.pointerId };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setAnimating(false);
  };
  const onPointerMove = (e) => {
    if (!drag.current.active) return;
    setDx(e.clientX - drag.current.x);
    setDy((e.clientY - drag.current.y) * 0.25);
  };
  const onPointerUp = () => {
    if (!drag.current.active) return;
    drag.current.active = false;
    if (dx > THRESHOLD) swipe("right");
    else if (dx < -THRESHOLD) swipe("left");
    else { setAnimating(true); setDx(0); setDy(0); later(() => setAnimating(false), 300); }
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowRight") swipe("right");
    if (e.key === "ArrowLeft") swipe("left");
  };

  const progress = Math.max(-1, Math.min(1, dx / THRESHOLD));
  const likeOpacity = Math.max(0, progress);
  const passOpacity = Math.max(0, -progress);

  if (loading) {
    // Real cards are still loading: show an empty card so the placeholders never flash.
    return (
      <div className="sd" ref={rootRef}>
        <div className="sd-label"><span className="sd-dot" /> Try it · drag the card</div>
        <div className="sd-stack"><div className="sd-card sd-card-loading" /></div>
        <div className="sd-actions" style={{ visibility: "hidden" }}><button className="sd-btn">✕</button></div>
      </div>
    );
  }

  return (
    <div className="sd" ref={rootRef}>
      <div className="sd-label">
        <span className="sd-dot" /> Try it · drag the card
      </div>

      {!match && (
        <>
          <div
            className="sd-stack"
            tabIndex={0}
            onKeyDown={onKeyDown}
            aria-label="Demo artwork deck. Use the left and right arrow keys to swipe."
          >
            <Card art={thirdCard} className="sd-card sd-card-3" />
            <Card art={nextCard} className="sd-card sd-card-2" />
            <div
              key={card.id + index}
              className={`sd-card sd-card-top${animating ? " is-animating" : ""}`}
              style={{ transform: `translate(${dx}px, ${dy}px) rotate(${dx * 0.06}deg)` }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              <CardBody art={card} />
              <div className="sd-stamp sd-stamp-like" style={{ opacity: likeOpacity }}>Resonates</div>
              <div className="sd-stamp sd-stamp-pass" style={{ opacity: passOpacity }}>Not for me</div>
            </div>
          </div>

          <div className="sd-actions">
            <button className="sd-btn sd-btn-pass" onClick={() => swipe("left")} aria-label="Not for me">✕</button>
            <span className="sd-hint">
              {swipes === 0 ? "Left to pass · right if it resonates" : `${likes.length} resonated · keep going`}
            </span>
            <button className="sd-btn sd-btn-like" onClick={() => swipe("right")} aria-label="Resonates">◇</button>
          </div>
        </>
      )}

      {match && (
        <div className="sd-match" role="dialog" aria-label="It's a match">
          <div className="sd-match-eyebrow">◇ It's a match</div>
          <div className="sd-match-pair">
            <div className="sd-match-art sd-match-left">
              <Art art={{ imageUrl: yourWorkUrl, ph: "sd-ph-you", title: "Your work" }} />
              <span>Your work</span>
            </div>
            <div className="sd-match-swap">⇄</div>
            <div className="sd-match-art sd-match-right">
              <Art art={match} />
              <span>{match.title}</span>
            </div>
          </div>
          <p className="sd-match-text">
            {match.artist ? match.artist.split(" ")[0] : "The artist"} also resonated with your work.
            Propose an exchange: your piece for theirs. No money, no galleries.
          </p>
          <button className="sd-match-cta" onClick={onJoin}>Join to swipe real work →</button>
          <button className="sd-match-again" onClick={reset}>Swipe again</button>
        </div>
      )}
    </div>
  );
}

function Card({ art, className }) {
  return (
    <div className={className} aria-hidden="true">
      <CardBody art={art} />
    </div>
  );
}

function Art({ art }) {
  return (
    <div className={`sd-art ${art.ph || ""}`}>
      {art.imageUrl && (
        <img
          src={art.imageUrl}
          alt={art.title || ""}
          draggable={false}
          loading="eager"
          onError={e => { e.currentTarget.style.display = "none"; }}
        />
      )}
    </div>
  );
}

function CardBody({ art }) {
  const byline = [art.artist, art.place].filter(Boolean).join(" · ");
  return (
    <>
      <Art art={art} />
      <div className="sd-meta">
        <div className="sd-title">{art.title}</div>
        {byline && <div className="sd-artist">{byline}</div>}
        {art.medium && <div className="sd-medium">{art.medium}</div>}
      </div>
    </>
  );
}
