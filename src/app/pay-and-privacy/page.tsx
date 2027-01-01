import Link from 'next/link';
import { currentUser } from '@/lib/queries';
import { Shell } from '../AccountViews';
import { Doc, DocSection } from '@/components/Doc';

export const metadata = {
  title: 'How IOI handles your pay details · IOI',
  description: 'What IOI keeps when you tell it how you’re paid, what stays out, and how to remove or delete it.',
};

export default async function PlansAndPrivacyPage() {
  const { user } = await currentUser();
  return (
    <Shell current="/pay-and-privacy" email={user?.email ?? null} width="plan">
      <Doc
        title="How IOI handles your pay details"
        lede="Commission software is built for the company: it tracks what you’re owed once a deal is done. IOI is built for you. It shows what a deal pays before you sign it, what a discount will cost you, and where your next accelerator is. To do that it needs to know how you’re paid, and it treats that carefully."
        updated="January 1, 2027"
      >
        <DocSection title="What IOI keeps">
          <ul>
            <li>
              <b>How a deal pays you.</b> How quota is measured, what a deal pays, where accelerators start, bonuses and
              limits, kept as numbers.
            </li>
            <li>
              <b>Anything extra you choose to add.</b> Your role, who you sell to, industry, company size, time in role,
              and an earnings range. All optional.
            </li>
            <li>
              <b>A way to find your pay setup again.</b> Your account, and a random ID in your browser.
            </li>
          </ul>
        </DocSection>

        <DocSection title="What stays out">
          <ul>
            <li>
              <b>Files or documents.</b> There’s nothing to upload. IOI only takes what you type or say about how you’re paid.
            </li>
            <li>
              <b>Your company’s name</b>, your customers, or anyone’s name. IOI never asks for them.
            </li>
            <li>
              <b>Your deals.</b> What you enter on the deal page is never part of your pay setup. It stays in your account.
            </li>
            <li>
              <b>Your exact pay.</b> Earnings are a range, and optional.
            </li>
          </ul>
          <p>
            When you describe how you’re paid, IOI uses AI to turn your words into those rules. IOI doesn’t keep your words.
          </p>
        </DocSection>

        <DocSection title="How your pay setup is used">
          <p>
            It runs your numbers in IOI. Pay setups are also combined anonymously to improve IOI and in its products and
            reports. No one outside IOI sees yours, and IOI never shares or sells an individual one.
          </p>
          <p>
            <b>Remove my pay setup</b>, on the <Link href="/pay">How you’re paid page</Link>, removes every one you’ve confirmed. Signed in,
            you can also delete your account from the <Link href="/privacy">privacy page</Link>.
          </p>
        </DocSection>

        <DocSection title="Common questions">
          <ul>
            <li>
              <b>Can my employer see this?</b> IOI has no employer accounts and doesn’t connect to your company’s
              systems. Like any online service, whoever runs IOI can access what’s saved in your account, so leave
              customer names out if that matters to you.
            </li>
            <li>
              <b>Is this what I’ll be paid?</b> It’s an estimate from what you tell IOI. Your employer and its payroll
              decide what you’re actually paid.
            </li>
            <li>
              <b>What does it cost?</b> Nothing. There’s no password either: we email you a link and a code.
            </li>
          </ul>
        </DocSection>
      </Doc>
    </Shell>
  );
}
