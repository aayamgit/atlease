import { formatINR } from '@atlease/shared';
import { Linking } from 'react-native';
import { AppText, Button, Card, ErrorState, ListRow, LoadingState, Screen } from '@/components/ui';
import { useMyHome } from '@/lib/queries';
import { bedShort } from './tenant/parts';

export default function StudentHomeScreen() {
  const { data, isLoading, error, refetch, isRefetching } = useMyHome();

  return (
    <Screen title="Home" refreshing={isRefetching} onRefresh={() => void refetch()}>
      {isLoading ? (
        <LoadingState />
      ) : error || !data ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <>
          <AppText variant="title">Hi, {data.student.name.split(' ')[0]}</AppText>
          {data.bed ? (
            <Card>
              <AppText variant="caption" color="textSecondary">
                Your bed
              </AppText>
              <AppText variant="heading">{bedShort(data.bed.label)}</AppText>
              <AppText color="textSecondary">
                Room {data.bed.roomNumber} · {data.bed.floorName}
              </AppText>
            </Card>
          ) : (
            <Card>
              <AppText>You do not have a bed right now.</AppText>
            </Card>
          )}
          {data.stay ? (
            <Card>
              <ListRow title={data.stay.status === 'reserved' ? 'Moving in on' : 'Staying since'} right={<AppText>{data.stay.admissionDate}</AppText>} />
              <ListRow title="Monthly rent" right={<AppText>{formatINR(data.stay.monthlyRent)}</AppText>} />
              <ListRow title="Caution money" right={<AppText>{formatINR(data.stay.cautionMoney)}</AppText>} />
            </Card>
          ) : null}
          {data.hostel ? (
            <Card>
              <AppText variant="subheading">{data.hostel.name}</AppText>
              <AppText color="textSecondary">
                {data.hostel.address ? `${data.hostel.address.line1}, ${data.hostel.address.city}` : ''}
              </AppText>
              {data.hostel.contactPhone ? (
                <Button
                  title="Call hostel"
                  variant="secondary"
                  onPress={() => void Linking.openURL(`tel:${data.hostel?.contactPhone}`)}
                />
              ) : null}
            </Card>
          ) : null}
        </>
      )}
    </Screen>
  );
}
