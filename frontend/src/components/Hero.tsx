import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChartNoAxesColumn, CircleCheck, ListPlus, Phone, Plus } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { COLORS } from "../lib/verdict";
import Navbar from "./Navbar";
import Dot from "./ui/Dot";
import Wave from "./ui/Wave";

/** Where a piece comes in the order they appear. */
const order = (i: number) => ({ '--i': i }) as React.CSSProperties;

const Line: React.FC<{ i: number; left: string; right?: React.ReactNode }> = ({ i, left, right }) => (
  <div className="pop flex justify-between gap-3 border-b border-line py-2" style={order(i)}><span>{left}</span>{right}</div>
);

const Meter: React.FC<{ i: number; name: string; percent: number }> = ({ i, name, percent }) => (
  <div className="pop py-1.5" style={order(i)}>
    <div className="flex justify-between"><span>{name}</span><span className="font-medium">{percent}%</span></div>
    <div className="mt-1.5 h-2 rounded-full bg-[#dfe6f3]"><div className="grow h-2 rounded-full bg-cobalt" style={{ width: `${percent}%` }} /></div>
  </div>
);

/** The stacked cards, back to front: each is wider and lighter than the one behind it. */
const CARDS = [
  {
    title: 'Create questions', width: '91%', tint: '#d9e4f5', link: 'Create a module', to: '/modules/new',
    text: 'Write the questions you want every lead to answer. Give the AI a tone to follow, and translate any question to Hindi with one click.',
    preview: <><Line i={0} left="1. What is your monthly income?" /><Line i={1} left="2. How much would you like to borrow?" /><div className="pop py-2 text-sub" style={order(2)}>3. Add a question</div></>,
  },
  {
    title: 'AI calling', width: '94%', tint: '#e6edf9', link: 'Start a call', to: '/call', phone: true,
    text: 'Upload a list of contacts and let the AI make the first call. Pick English or Hindi and one of six voices, then follow the conversation live.',
    preview: <div className="pop pr-28 sm:pr-24" style={order(0)}><p className="mb-2 text-sub">Speaking with Aarav, 00:12</p><Wave /></div>,
  },
  {
    title: 'AI evaluation', width: '97%', tint: '#f2f6fc', link: 'See call results', to: '/analytics#recent',
    text: 'When a call ends, you get a yes, no or maybe with a short reason. Every question has its answer beside it, along with the full transcript.',
    preview: <><Line i={0} left="Aarav" right={<Dot color={COLORS.yes}>Yes</Dot>} /><Line i={1} left="Diya" right={<Dot color={COLORS.maybe}>Maybe</Dot>} /><Line i={2} left="Rohan" right={<Dot color={COLORS.no}>No</Dot>} /></>,
  },
  {
    title: 'Smart analytics', width: '100%', tint: '#ffffff', link: 'Open analytics', to: '/analytics',
    text: 'See which leads to call back first, how many calls were completed, and which module brings in the most qualified leads.',
    preview: <><Meter i={0} name="Personal Loan Check" percent={43} /><Meter i={1} name="Home Visit" percent={25} /></>,
  },
];

const FEATURES = [
  { Icon: ListPlus, motion: 'icon-list', title: 'Create questions', text: 'Build custom lead qualification questions.', points: ['Your own questions and AI persona', 'Translate any question to Hindi', 'Reuse a module for every campaign'] },
  { Icon: Phone, motion: 'icon-ring', title: 'AI calling', text: 'Let an AI assistant make the first call.', points: ['Call one lead or a whole CSV list', 'English or Hindi, with six voices', 'Watch the transcript live'] },
  { Icon: CircleCheck, motion: 'icon-check', title: 'AI evaluation', text: 'Get a yes, no or maybe from every conversation.', points: ['A clear verdict with the reason', 'Every question next to its answer', 'Full transcript saved'] },
  { Icon: ChartNoAxesColumn, motion: 'icon-bars', title: 'Smart analytics', text: 'Track conversion rates for each module.', points: ['Best leads listed first', 'Results by week, month or year', 'Call again in one click'] },
];

const FeatureStack: React.FC = () => {
  const [open, setOpen] = useState<number | null>(null);

  return (
    <div className="mx-auto flex w-[min(700px,100%)] flex-col items-center text-ink">
      {CARDS.map(({ title, width, tint, link, to, text, preview, phone }, i) => {
        const isOpen = open === i;
        return (
          <div key={title} className="deck relative" style={{ width, zIndex: i + 1, marginTop: i ? -14 : 0, animationDelay: `${0.15 + i * 0.12}s` }}>
            {/* The whole card can be clicked; the heading button does the same for keyboards. */}
            <article className="deck-card nav relative" data-open={isOpen} style={{ background: tint, paddingBottom: i < CARDS.length - 1 ? 14 : 0 }} onClick={() => setOpen(isOpen ? null : i)}>
              <h2>
                <button type="button" aria-expanded={isOpen} aria-controls={`feature-${i}`} className="display flex min-h-[clamp(52px,8.6svh,76px)] w-full items-center justify-between gap-4 rounded-[14px] px-5 text-left text-2xl">
                  {title}
                  <Plus aria-hidden="true" strokeWidth={1.6} className="plus size-6 shrink-0" />
                </button>
              </h2>
              <div id={`feature-${i}`} className="reveal" data-open={isOpen}>
                <div>
                  <div className="grid gap-x-8 gap-y-3 px-5 pb-4 sm:grid-cols-2">
                    <div className="min-h-26">{preview}</div>
                    <div className="pop" style={order(2)}>
                      <p className="mb-3 text-sm leading-normal text-sub">{text}</p>
                      <Link to={to} className="pill min-h-9.5" onClick={(event) => event.stopPropagation()}>{link}</Link>
                    </div>
                  </div>
                </div>
              </div>
              {phone && isOpen && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[14px]">
                  <div className="drop"><img className="sway absolute -top-5 right-14 w-13 sm:right-auto sm:left-[36%]" src="/phone.png" alt="" /></div>
                </div>
              )}
            </article>
          </div>
        );
      })}
    </div>
  );
};

/** The second page. Its cards fly in the first time it is scrolled to. */
const Features: React.FC = () => {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setSeen(true);
      observer.disconnect();
    }, { threshold: 0.2 });
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section id="features" ref={ref} className={`daylight flex min-h-svh flex-col px-5 pt-16 text-ink ${seen ? 'seen' : ''}`}>
      <div className="m-auto w-full max-w-[1120px] py-6">
        <div className="fly mb-8 text-center">
          <h2 className="display text-[clamp(34px,3.6vw,50px)] leading-none">From first question to <em>final</em> answer</h2>
          <p className="mt-3 text-base">Everything you need to find the leads worth your time.</p>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ Icon, motion, title, text, points }, i) => (
            <div key={title} className="fly" style={order(i + 1)}>
              <article className="feature panel h-full">
                <div className={`icon ${motion} mb-4 grid size-11 place-items-center rounded-[9px] bg-tint text-cobalt`}><Icon aria-hidden="true" strokeWidth={1.8} className="size-5.5" /></div>
                <h3 className="display text-2xl">{title}</h3>
                <p className="mt-1 mb-3 leading-normal">{text}</p>
                <ul>{points.map((point) => <li key={point} className="border-t border-line py-2 text-sm text-sub">{point}</li>)}</ul>
              </article>
            </div>
          ))}
        </div>
      </div>
      <footer className="mx-auto flex w-full max-w-[1120px] flex-wrap gap-x-6 py-4 text-sm">
        <span className="mr-auto font-semibold">Vok.AI</span><Link to="/terms" className="hover:underline">Terms</Link><Link to="/privacy" className="hover:underline">Privacy</Link><span>Built by Sandeep Mehta</span>
      </footer>
    </section>
  );
};

const Hero: React.FC = () => {
  const { user, startDemo } = useAuth();
  const navigate = useNavigate();
  const [demoStatus, setDemoStatus] = useState<'idle' | 'starting' | 'failed'>('idle');

  const handleDemo = async () => {
    setDemoStatus('starting');
    try {
      await startDemo();
      navigate('/call');
    } catch {
      setDemoStatus('failed');
    }
  };

  return (
    <>
      <Navbar />
      {/* Fills the first screen. The spare height is shared around the heading and the cards, and shrinks as a card opens. */}
      <div className="flex min-h-[calc(100svh-48px)] flex-col justify-evenly px-4 py-3">
        <header className="text-center text-white">
          <h1 className="display text-[clamp(38px,min(4.6vw,9.4svh),84px)] leading-none">Call back the <em>right</em> leads</h1>
          <p className="mx-auto mt-3 max-w-[620px] text-base leading-normal">Vok.AI phones every lead, asks your questions, and tells you who qualifies and why.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            {user
              ? <Link to="/call" className="pill">Start a call</Link>
              : <button type="button" className="pill" onClick={handleDemo} disabled={demoStatus === 'starting'}>{demoStatus === 'starting' ? 'Starting demo...' : 'Try the demo'}</button>}
            <a href="#features" className="pill pill-light">See features</a>
          </div>
          {demoStatus === 'failed' && <p role="alert" className="notice notice-error mx-auto mt-4 w-fit">The demo could not start. Please try again in a minute.</p>}
        </header>
        <FeatureStack />
      </div>
      <Features />
    </>
  );
};

export default Hero;
