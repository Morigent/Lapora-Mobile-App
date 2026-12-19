import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/common/AppButton';
import { AppCard } from '@/components/common/AppCard';
import { AppChip } from '@/components/common/AppChip';
import { AppText } from '@/components/common/AppText';
import { ErrorState, LoadingState } from '@/components/common/Feedback';
import { Icon } from '@/components/common/Icon';
import { IconButton } from '@/components/common/IconButton';
import { Screen } from '@/components/common/Screen';
import { StatusBadge } from '@/components/common/StatusBadge';
import { TextField } from '@/components/common/TextField';
import { ReportEvidence } from '@/components/report/ReportEvidence';
import { StatusTimeline, type StatusEvent } from '@/components/report/StatusTimeline';
import { border, radius, space } from '@/constants/design';
import { CATEGORY_LABEL, HAZARD_META } from '@/constants/reportMeta';
import { useLocationTracking } from '@/features/location/hooks/useLocationTracking';
import {
  loadReportDetail,
  loadReportStatusHistory,
  updateReportStatusRemote,
} from '@/features/reports/services/reportService';
import { useTheme } from '@/hooks/use-theme';
import { useAuthStore } from '@/stores/authStore';
import { useMapStore } from '@/stores/mapStore';
import { type Report, type ReportStatus } from '@/types/report';
import { formatCoordinates, formatShortStamp } from '@/utils/date';
import { formatAccuracy, formatDistance, haversineMeters } from '@/utils/geo';

const ADMIN_STATUS_OPTIONS: { value: ReportStatus; label: string }[] = [
  { value: 'under_review', label: 'Ditinjau' },
  { value: 'in_progress', label: 'Diproses' },
  { value: 'resolved', label: 'Selesai' },
  { value: 'rejected', label: 'Ditolak' },
];

/** Design screen 14. */
export default function ReportDetailScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const profile = useAuthStore((state) => state.profile);
  const viewerId = profile?.id ?? null;
  const canModerate = profile?.role === 'ADMIN' || profile?.role === 'OFFICER';
  const { point } = useLocationTracking();
  const [report, setReport] = useState<Report | null>(null);
  const [events, setEvents] = useState<StatusEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [nextStatus, setNextStatus] = useState<ReportStatus>('under_review');
  const [adminNotes, setAdminNotes] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const [adminFeedback, setAdminFeedback] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const found = id ? await loadReportDetail(id, viewerId) : null;
      if (cancelled) return;
      setReport(found);
      if (found) {
        setNextStatus(found.status === 'submitted' ? 'under_review' : found.status);
        setEvents((await loadReportStatusHistory(found.id)) as StatusEvent[]);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, viewerId]);

  const submitStatusUpdate = async () => {
    if (!report) return;
    setSavingStatus(true);
    setAdminFeedback(null);
    const result = await updateReportStatusRemote(report.id, nextStatus, adminNotes);
    setSavingStatus(false);
    if (!result.ok) {
      setAdminFeedback(result.message);
      return;
    }
    setReport(result.report);
    setAdminNotes('');
    setAdminFeedback('Status laporan berhasil diperbarui.');
    setEvents((await loadReportStatusHistory(report.id)) as StatusEvent[]);
  };

  if (loading) {
    return (
      <Screen contentStyle={styles.content}>
        <LoadingState label="Memuat detail laporan…" />
      </Screen>
    );
  }

  if (!report) {
    return (
      <Screen contentStyle={styles.content}>
        <ErrorState
          title="Laporan tidak ditemukan"
          body="Mungkin laporan ini sudah dihapus dari perangkat."
          primaryLabel="Kembali ke riwayat"
          onPrimary={() => router.replace('/(tabs)/history')}
        />
      </Screen>
    );
  }

  const distanceM = point ? haversineMeters(point, report.point) : null;
  const hazard = HAZARD_META[report.hazardLevel];

  return (
    <Screen bottomInset contentStyle={styles.content}>
      <View style={styles.head}>
        <IconButton icon="back" label="Kembali" onPress={() => router.back()} />
        <AppText variant="h3">Detail laporan</AppText>
        <View style={styles.headSpacer} />
      </View>

      <ReportEvidence report={report} />

      <View style={styles.titleBlock}>
        <View style={styles.badgeRow}>
          <View style={[styles.codeChip, { borderColor: colors.paper3 }]}>
            <AppText variant="meta" color="ink3">
              {report.code}
            </AppText>
          </View>
          <StatusBadge status={report.status} compact showIcon />
        </View>
        <AppText variant="h1">{report.title}</AppText>
        <AppText variant="bodySmall" color="ink3">
          {[report.address ?? 'Lokasi tidak diberi nama', distanceM != null ? `${formatDistance(distanceM)} dari kamu` : null]
            .filter(Boolean)
            .join(' · ')}
        </AppText>
      </View>

      <AppCard padding={16} shadow={false} background={colors.paper2}>
        <MetaRow label="Kategori" value={CATEGORY_LABEL[report.categoryId] ?? report.title} />
        <MetaRow label="Waktu lapor" value={formatShortStamp(report.capturedAt)} />
        <MetaRow label="Koordinat" value={formatCoordinates(report.point.latitude, report.point.longitude)} />
        <MetaRow label="Akurasi" value={formatAccuracy(report.accuracyM)} />
        <MetaRow label="Tingkat bahaya" value={hazard.label} />
      </AppCard>

      <View style={styles.section}>
        <AppText variant="label" color="ink3">
          DESKRIPSI
        </AppText>
        <AppText variant="body" color="ink2">
          {report.description}
        </AppText>
      </View>

      <View style={styles.reporterRow}>
        <View style={[styles.avatar, { borderColor: colors.ink }]}>
          <Icon name="user" size={16} color={colors.ink} />
        </View>
        <AppText variant="bodySmall" color="ink3">
          Dilaporkan oleh {report.authorName.split(' ')[0]} · warga
        </AppText>
      </View>

      <View style={styles.section}>
        <AppText variant="label" color="ink3">
          RIWAYAT STATUS
        </AppText>
        <StatusTimeline events={events} />
      </View>

      {canModerate ? (
        <AppCard padding={16} shadow={false} background={colors.paper2}>
          <View style={styles.adminPanel}>
            <AppText variant="label" color="ink3">
              PANEL VERIFIKASI ADMIN
            </AppText>
            <View style={styles.adminChips}>
              {ADMIN_STATUS_OPTIONS.map((opt) => (
                <AppChip
                  key={opt.value}
                  label={opt.label}
                  size="small"
                  selected={nextStatus === opt.value}
                  onPress={() => setNextStatus(opt.value)}
                />
              ))}
            </View>
            <TextField
              label="Catatan petugas (opsional)"
              value={adminNotes}
              onChangeText={setAdminNotes}
              placeholder="Misal: Tim lapangan sedang meninjau lokasi..."
              multiline
            />
            {adminFeedback ? (
              <AppText variant="bodySmall" color="accent">
                {adminFeedback}
              </AppText>
            ) : null}
            <AppButton
              label="Simpan Status"
              icon="check"
              loading={savingStatus}
              onPress={submitStatusUpdate}
            />
          </View>
        </AppCard>
      ) : null}

      <View style={styles.actions}>
        <AppButton
          label="Lihat di peta"
          variant="outline"
          icon="map"
          onPress={() => {
            const mapStore = useMapStore.getState();
            mapStore.setFilter({ area: 'city' });
            mapStore.setCenter(report.point);
            mapStore.select(report.id);
            router.push('/(tabs)/map');
          }}
        />
        {!canModerate ? (
          <AppButton label="Laporkan masalah lain" icon="camera" onPress={() => router.push('/report/camera')} />
        ) : null}
      </View>
    </Screen>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metaRow}>
      <AppText variant="bodySmall" color="ink3">
        {label}
      </AppText>
      <AppText variant="bodySmall" weight="600" style={styles.metaValue} numberOfLines={1}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: space.lg, paddingTop: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headSpacer: { width: 44 },
  titleBlock: { gap: space.sm },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  codeChip: { borderWidth: 1.2, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 3 },
  metaValue: { flex: 1, textAlign: 'right' },
  section: { gap: space.sm },
  reporterRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: border.hair,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: { gap: space.sm },
  adminPanel: { gap: space.md },
  adminChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
});
