import { ComingSoon } from '@/screens/coming-soon-screen';

export default function HostelCallScreen() {
  return (
    <ComingSoon
      title="Hostel Call"
      intro="Call students with one tap. Built on Firebase push notifications."
      points={[
        'Breakfast / lunch / dinner ready, parcel received, visitor waiting and custom calls',
        'Send to one student, a room, a floor, the whole hostel or all hostels',
        'Students answer: Acknowledged, Coming, Not available',
        'See who received, opened and answered',
      ]}
    />
  );
}
