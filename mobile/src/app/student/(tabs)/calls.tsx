import { ComingSoon } from '@/screens/coming-soon-screen';

export default function StudentCallsScreen() {
  return (
    <ComingSoon
      title="Hostel Calls"
      intro="Calls from your warden show up here and as notifications."
      points={['Meal ready, parcel, visitor and warden calls', 'Reply Coming / Acknowledged / Not available', 'Notices from the hostel']}
    />
  );
}
