import { ComingSoon } from '@/screens/coming-soon-screen';

export default function ComplaintsScreen() {
  return (
    <ComingSoon
      title="Complaints"
      intro="Track maintenance and student complaints from raised to closed."
      points={[
        'Electricity, plumbing, cleaning, Wi-Fi, furniture, food and more',
        'Photos, priority, staff assignment and deadlines',
        'Raised → Assigned → In progress → Resolved → Closed',
      ]}
    />
  );
}
