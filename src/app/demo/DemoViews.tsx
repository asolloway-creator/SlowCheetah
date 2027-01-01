'use client';

import { useEffect } from 'react';
import { DEMO_PLAN } from '@/lib/calc';
import { Shell } from '@/app/AccountViews';
import DealStage from '@/components/DealStage';
import HowItWorks from '@/components/HowItWorks';
import QuickCalc from '@/components/QuickCalc';
import { ClosingCta, LandingHero, WhyIoi } from '@/components/Landing';
import { OPENING_PTD, OPENING_QTD, SAMPLE } from '@/components/opening';

/** Never called: the sample card can't book a deal. */
const noSave = async () => ({});

/**
 * Signed out, everyone gets the same home page: the pitch beside the sample
 * card playing its story, a calculator for the visitor's own numbers, How it
 * works, why IOI and the closing ask.
 * Your own numbers live in an account ("See your own numbers" creates one); nothing is kept in the
 * browser.
 */
export function DemoDeal() {
  // Plans and flags an earlier version kept in this browser are no longer read.
  useEffect(() => {
    try {
      localStorage.removeItem('ioi-demo-v3');
      localStorage.removeItem('ioi-account');
    } catch {}
  }, []);

  return (
    <Shell current="/" email={null} width="full">
      <DealStage
        plan={DEMO_PLAN}
        ptd={OPENING_PTD}
        qtd={OPENING_QTD}
        demo
        onSave={noSave}
        initialDeal={SAMPLE}
        intro={<LandingHero />}
      />
      <QuickCalc />
      <HowItWorks />
      <WhyIoi />
      <ClosingCta />
    </Shell>
  );
}
