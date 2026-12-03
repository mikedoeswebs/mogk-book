import { redirect } from 'next/navigation';

// Lapsed players are now one signal ("Early drop-off") on the check-ins list.
export default function LapsedPlayersPage() {
  redirect('/admin/players/check-ins');
}
