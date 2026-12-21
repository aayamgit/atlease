import { ComingSoon } from '@/screens/coming-soon-screen';

export default function StudentServicesScreen() {
  return (
    <ComingSoon
      title="Services"
      intro="Everyday hostel requests in one place."
      points={['Raise a complaint with photos', 'Apply for leave', 'Mess menu and meal opt-out', 'Visitor information']}
    />
  );
}
