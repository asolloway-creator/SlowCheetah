import Link from 'next/link';
import { currentUser } from '@/lib/queries';
import { Shell } from '../AccountViews';
import { Doc, DocSection } from '@/components/Doc';

export const metadata = {
  title: 'Terms · IOI',
  description: 'The terms for using IOI and for the pay details you describe.',
};

export default async function TermsPage() {
  const { user } = await currentUser();
  return (
    <Shell current="/terms" email={user?.email ?? null} width="plan">
      <Doc
        title="Terms"
        lede="Using IOI means agreeing to these terms. They’re short on purpose."
        updated="January 1, 2027"
      >
        <DocSection title="IOI’s numbers are estimates">
          <p>
            IOI runs your pay setup and the deals you enter through its own math. That’s useful for seeing what a deal and a discount
            are worth, but it isn’t payroll. Your employer and its payroll decide what you’re actually paid, and IOI can’t
            promise its numbers match them.
          </p>
        </DocSection>

        <DocSection title="Describing your pay">
          <p>
            There’s nothing to upload. You type or say how you’re paid, and IOI turns that into rules and numbers. IOI calls
            this your pay setup: the rates, quota and bonus terms you tell it about. When you confirm it, you’re telling IOI
            that:
          </p>
          <ul>
            <li>it describes your own pay, as best you know it;</li>
            <li>what you typed or said is your own description, in your own words;</li>
            <li>telling IOI how you’re paid doesn’t break a confidentiality promise you’ve made;</li>
            <li>it leaves out company names, customer names, anyone’s name, price lists and financial results.</li>
          </ul>
        </DocSection>

        <DocSection title="What IOI may do with confirmed pay setups">
          <p>
            Confirmed pay setups are kept as rules and numbers, without your words, your company or your deals, as described in{' '}
            <Link href="/pay-and-privacy">how IOI handles your pay details</Link>. You give IOI a permanent, worldwide, royalty-free
            right to use them in combined, anonymous form: to run and improve IOI, and in IOI’s products, services and
            reports, including paid ones.
          </p>
          <p>
            IOI never sells or shares an individual pay setup and never shows a group of fewer than 10. You can remove yours
            from future use at any time with <b>Remove my pay setup</b>.
          </p>
        </DocSection>

        <DocSection title="Using IOI fairly">
          <p>
            Don’t scrape IOI, overload it, try to get around its limits, or feed it pay setups that aren’t real. Keep the email
            account you sign in with secure, since sign-in links go there.
          </p>
        </DocSection>

        <DocSection title="The usual">
          <p>
            IOI is provided as is, without warranties of any kind. To the extent the law allows, IOI isn’t liable for
            decisions made using its numbers, or for indirect or consequential losses. These terms may change; the current
            version always lives here, with its date.
          </p>
        </DocSection>
      </Doc>
    </Shell>
  );
}
