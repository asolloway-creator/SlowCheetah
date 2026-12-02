import { redirect } from 'next/navigation';

// Discounts became a lens on Closed Won; old links and bookmarks land there.
export default function Page() {
  redirect('/closed?lens=discounts');
}
