import { AppText, Badge, Card, Screen } from '@/components/ui';

/** Placeholder for a module that is planned but not built yet. */
export function ComingSoon({ title, intro, points }: { title: string; intro: string; points: string[] }) {
  return (
    <Screen title={title}>
      <Card>
        <Badge label="Coming soon" tone="warning" />
        <AppText color="textSecondary">{intro}</AppText>
        {points.map((p) => (
          <AppText key={p}>• {p}</AppText>
        ))}
      </Card>
    </Screen>
  );
}
