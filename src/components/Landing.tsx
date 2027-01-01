'use client';

import Link from 'next/link';
import Sculpture from '@/components/Sculpture';
import { SHOWCASE_EVENT } from '@/components/useShowcase';
import { DEMO_PLAN } from '@/lib/calc';
import { fmt, fmtPctShort } from '@/lib/format';
import { OPENING_PTD, OPENING_QTD, SAMPLE } from '@/components/opening';
import { sampleAt } from '@/components/sampleFigures';
import { showcaseScript } from '@/components/showcase';

const Arrow = () => (
  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M4 10h11m-4.5-4.5L15 10l-4.5 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Brings the sample deal into view and plays its story from the start. */
function watchSample() {
  window.dispatchEvent(new Event(SHOWCASE_EVENT));
}

/**
 * The product's point, before anyone touches anything: the sample deal either
 * side of the line where its Quarterly Bonus goes. Run through the engine, so
 * the figures are the card's own.
 */
function Cliff() {
  const story = showcaseScript(DEMO_PLAN, SAMPLE, OPENING_PTD, OPENING_QTD);
  const kept = story && sampleAt(story.hold).bonus;
  const lost = story && sampleAt(story.ask).bonus;
  if (!story || !kept || !lost) return null;
  return (
    <figure className="cliff">
      <figcaption className="cliff-cap">
        {story.ask - story.hold === 1 ? 'One point' : `${story.ask - story.hold} points`} of discount, on a sample deal
      </figcaption>
      <div className="cliff-tiles">
        <p className="cliff-tile is-kept">
          <span className="cliff-pct">{fmtPctShort(story.hold)} off</span>
          <b className="cliff-fig">{fmt(kept.value)}</b>
          <span className="cliff-what">Quarterly Bonus kept</span>
        </p>
        <p className="cliff-tile is-lost">
          <span className="cliff-pct">{fmtPctShort(story.ask)} off</span>
          <b className="cliff-fig">&minus;{fmt(lost.value)}</b>
          <span className="cliff-what">Quarterly Bonus lost</span>
        </p>
      </div>
    </figure>
  );
}

/** The landing page's intro, beside the live result card. */
export function LandingHero() {
  return (
    <div className="hero">
      <h1 className="hero-h">
        Know what a deal pays. <br />
        <span className="hero-hl">And what it costs.</span>
      </h1>
      <p className="hero-lede">
        For sales reps: your commission, accelerator and bonus, <b>before you make the offer</b>.
      </p>
      <Cliff />
      <div className="hero-ctas">
        <Link className="btn btn-primary btn-lg" href="/signup">
          See your own numbers
          <span className="btn-arrow">
            <Arrow />
          </span>
        </Link>
        <button type="button" className="hero-try" onClick={watchSample}>
          Try it on a sample deal
          <Arrow />
        </button>
      </div>
      <p className="hero-note">Free. No password, just your email. Nothing to upload.</p>
    </div>
  );
}

/** What the name means, in one line: the bet the product is built on. */
export function WhyIoi() {
  return (
    <section className="why" aria-labelledby="why-h">
      <div className="container">
        <div className="why-brief">
          <h2 id="why-h">
            <span className="why-hl">Information</span> over incentive.
          </h2>
          <p>
            A contest buys a good week. Knowing what a discount costs you, while you can still say no, changes how the
            deal gets priced.
          </p>
        </div>
      </div>
    </section>
  );
}

/** The page's closing ask. */
export function ClosingCta() {
  return (
    <section className="closing" aria-labelledby="closing-h">
      <div className="container">
        <div className="closing-panel">
          <span className="closing-ring" aria-hidden="true" />
          <div className="closing-copy">
            <h2 id="closing-h">Stop finding out on payday.</h2>
            <p>Sample numbers are a demo. Tell IOI how you’re paid and every figure becomes yours.</p>
            <div className="hero-ctas">
              <Link className="btn btn-primary btn-lg" href="/signup">
                See your own numbers
                <span className="btn-arrow">
                  <Arrow />
                </span>
              </Link>
              <Link className="btn btn-line btn-lg" href="/login">
                Sign in
              </Link>
            </div>
          </div>
          <div className="closing-art" aria-hidden="true">
            <Sculpture kind="chart" id="sc-close-a" palette="light" className="closing-sculpture is-a" />
            <Sculpture kind="cube-sm" id="sc-close-b" palette="light" className="closing-sculpture is-b" />
          </div>
        </div>
      </div>
    </section>
  );
}
