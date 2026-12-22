import type { StudentDetailDTO, StudentDocumentKind } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { hostelPhotoSource, pickPhotos, uploadStudentDocument } from '@/lib/photos';
import { NAVY, Panel, sym } from './parts';

type Doc = StudentDetailDTO['documents'][number];

const GROUPS: ReadonlyArray<{ title: string; icon: SymbolViewProps['name']; items: ReadonlyArray<{ kind: StudentDocumentKind; label: string }> }> = [
  {
    title: 'Photos',
    icon: sym('person', 'person'),
    items: [
      { kind: 'student_photo', label: 'Student photo' },
      { kind: 'guardian_photo', label: 'Parent photo' },
    ],
  },
  {
    title: 'Identity documents',
    icon: sym('person.text.rectangle', 'badge'),
    items: [
      { kind: 'student_id_proof', label: 'Student Aadhaar card' },
      { kind: 'guardian_id_proof', label: 'Parent Aadhaar card' },
      { kind: 'institution_id', label: 'College / office ID card' },
    ],
  },
];
const TOTAL = GROUPS.reduce((n, g) => n + g.items.length, 0);

/** The tenant's photos and ID papers: what is there, add what is missing, replace or view one. */
export function DocumentsTab({ student, canEdit }: { student: StudentDetailDTO; canEdit: boolean }) {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<StudentDocumentKind | null>(null);
  const [viewing, setViewing] = useState<Doc | null>(null);

  const latest = new Map<StudentDocumentKind, Doc>();
  for (const d of student.documents) latest.set(d.kind, d);
  const done = GROUPS.flatMap((g) => g.items).filter((i) => latest.has(i.kind)).length;

  const upload = async (kind: StudentDocumentKind) => {
    try {
      const [uri] = await pickPhotos(1);
      if (!uri) return;
      setBusy(kind);
      await uploadStudentDocument(student.id, kind, uri);
      await queryClient.invalidateQueries({ queryKey: ['student', student.id] });
    } catch (err) {
      Alert.alert('Could not upload', err instanceof ApiError ? err.message : 'Please check the internet and try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <View style={styles.head}>
        <View style={styles.headRow}>
          <AppText variant="heading" style={[styles.title, { color: NAVY }]}>
            Photos & documents
          </AppText>
          <AppText color="textSecondary">
            {done} of {TOTAL}
          </AppText>
        </View>
        <View style={[styles.track, { backgroundColor: theme.border }]}>
          <View style={[styles.fill, { backgroundColor: theme.success, width: `${(done / TOTAL) * 100}%` }]} />
        </View>
        {canEdit ? (
          <AppText variant="caption" color="textSecondary">
            Tap + to upload a photo or document. Tap a photo to see it.
          </AppText>
        ) : null}
      </View>

      {GROUPS.map((group) => (
        <Panel key={group.title} title={group.title}>
          {group.items.map((item, i) => {
            const doc = latest.get(item.kind);
            const isImage = doc?.contentType.startsWith('image/');
            return (
              <View key={item.kind} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }]}>
                <Pressable
                  disabled={!doc || !isImage}
                  accessibilityLabel={doc ? `View ${item.label}` : undefined}
                  onPress={() => doc && setViewing(doc)}
                  style={[styles.tile, { backgroundColor: theme.primarySoft }]}>
                  {doc && isImage ? (
                    <Image source={hostelPhotoSource(doc.path)} style={styles.image} contentFit="cover" />
                  ) : doc ? (
                    <AppText variant="label" color="primary">
                      PDF
                    </AppText>
                  ) : (
                    <SymbolView name={group.icon} size={28} tintColor={NAVY} />
                  )}
                </Pressable>
                <View style={styles.flex}>
                  <AppText variant="subheading" style={{ color: NAVY }}>
                    {item.label}
                  </AppText>
                  {doc ? (
                    <AppText variant="caption" style={{ color: theme.success }}>
                      Added
                    </AppText>
                  ) : null}
                </View>
                {canEdit ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={doc ? `Replace ${item.label}` : `Add ${item.label}`}
                    disabled={busy !== null}
                    onPress={() => void upload(item.kind)}
                    style={({ pressed }) => [styles.addBtn, { backgroundColor: theme.primarySoft }, pressed && styles.pressed]}>
                    {busy === item.kind ? (
                      <ActivityIndicator color={NAVY} />
                    ) : (
                      <SymbolView name={doc ? sym('arrow.triangle.2.circlepath', 'autorenew') : sym('plus', 'add')} size={22} tintColor={NAVY} />
                    )}
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </Panel>
      ))}

      <Modal visible={viewing !== null} transparent animationType="fade" onRequestClose={() => setViewing(null)} statusBarTranslucent>
        <Pressable style={styles.viewer} onPress={() => setViewing(null)} accessibilityLabel="Close">
          {viewing ? <Image source={hostelPhotoSource(viewing.path)} style={styles.full} contentFit="contain" /> : null}
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  head: { gap: Spacing.sm },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 21 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.md },
  tile: { width: 56, height: 56, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  addBtn: { width: 42, height: 42, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center' },
  full: { width: '100%', height: '80%' },
});
