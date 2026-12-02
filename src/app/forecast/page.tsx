import { redirect } from 'next/navigation';

// Forecast and Pipeline became one page; old links and bookmarks land there.
export default function Page() {
  redirect('/pipeline');
}
