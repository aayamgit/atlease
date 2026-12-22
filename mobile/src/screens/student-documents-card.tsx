import { STUDENT_DOCUMENT_KINDS, STUDENT_DOCUMENT_LABELS, type StudentDetailDTO, type StudentDocumentKind } from '@atlease/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { AppText, Card } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ApiError } from '@/lib/api';
import { hostelPhotoSource, pickPhotos, uploadStudentDocument } from '@/lib/photos';

/** The tenant's photos and ID papers: see what is there, add what is missing or replace one. */
export function StudentDocumentsCard({ student, canEdit }: { student: StudentDetailDTO; canEdit: boolean }) {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<StudentDocumentKind | null>(null);

  // The newest file of each kind.
  const latest = new Map<StudentDocumentKind, StudentDetailDTO['documents'][number]>();
  for (const d of student.documents) latest.set(d.kind, d);

  const add = async (kind: StudentDocumentKind) => {
    try {
      const [uri] = await pickPhotos(1);
      if (!uri) return;
      setBusy(kind);
      await uploadStudentDocument(student.id, kind, uri);
      await queryClient.invalidateQueries({ queryKey: ['student', student.id] });
      await queryClient.invalidateQueries({ queryKey: ['students'] });
    } catch (err) {
      Alert.alert('Could not upload', err instanceof ApiError ? err.message : 'Please check the internet and try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <AppText variant="subheading">Photos & documents</AppText>
      <View style={styles.grid}>
        {STUDENT_DOCUMENT_KINDS.map((kind) => {
          const doc = latest.get(kind);
          const isImage = doc?.contentType.startsWith('image/');
          return (
            <Pressable
              key={kind}
              disabled={!canEdit || busy !== null}
              accessibilityRole="button"
              accessibilityLabel={`${STUDENT_DOCUMENT_LABELS[kind]}${doc ? ', added. Tap to replace' : ', add'}`}
              onPress={() => void add(kind)}
              style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
              <View style={[styles.thumb, { borderColor: doc ? theme.border : theme.primary, backgroundColor: doc ? theme.surfaceMuted : theme.primarySoft }]}>
                {busy === kind ? (
                  <ActivityIndicator color={theme.primary} />
                ) : doc && isImage ? (
                  <Image source={hostelPhotoSource(doc.path)} style={styles.image} contentFit="cover" />
                ) : doc ? (
                  <AppText variant="label" color="textSecondary">
                    PDF
                  </AppText>
                ) : (
                  <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} size={26} tintColor={theme.primary} />
                )}
              </View>
              <AppText variant="caption" color={doc ? 'text' : 'primary'} numberOfLines={2} style={styles.label}>
                {STUDENT_DOCUMENT_LABELS[kind]}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {canEdit ? (
        <AppText variant="caption" color="textSecondary">
          Tap a box to add a photo, or to replace one.
        </AppText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.md },
  item: { width: 96, gap: 4 },
  thumb: { width: 96, height: 96, borderRadius: Radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  image: { width: '100%', height: '100%' },
  label: { textAlign: 'center' },
  pressed: { opacity: 0.7 },
});
