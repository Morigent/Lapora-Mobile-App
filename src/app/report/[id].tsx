import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, Modal, StyleSheet, View } from 'react-native';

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
  { value: 'under_review', label: 'Teruskan Teknisi' },
  { value: 'in_progress', label: 'Minta Revisi' },
  { value: 'resolved', label: 'Konfirmasi Selesai' },
  { value: 'rejected', label: 'Tolak Laporan' },
];

const OFFICER_STATUS_OPTIONS: { value: ReportStatus; label: string }[] = [
  { value: 'in_progress', label: 'Sedang Dikerjakan' },
  { value: 'pending_confirmation', label: 'Ajukan Selesai' },
  { value: 'pending_rejection', label: 'Laporkan Tidak Valid' },
];

/** Design screen 14. */
export default function ReportDetailScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const profile = useAuthStore((state) => state.profile);
  const viewerId = profile?.id ?? null;
  const isOfficer = profile?.role === 'OFFICER';
  const isAdmin = profile?.role === 'ADMIN';
  const canModerate = isAdmin || isOfficer;
  const statusOptions = isOfficer ? OFFICER_STATUS_OPTIONS : ADMIN_STATUS_OPTIONS;
  const { point } = useLocationTracking();
  const [report, setReport] = useState<Report | null>(null);
  const [events, setEvents] = useState<StatusEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [nextStatus, setNextStatus] = useState<ReportStatus>(
    isOfficer ? 'in_progress' : 'under_review',
  );
  const [adminNotes, setAdminNotes] = useState('');
  const [proofPhotoUri, setProofPhotoUri] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [savingStatus, setSavingStatus] = useState(false);
  const [adminFeedback, setAdminFeedback] = useState<string | null>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const found = id ? await loadReportDetail(id, viewerId) : null;
      if (cancelled) return;
      setReport(found);
      if (found) {
        if (isOfficer) {
          setNextStatus(
            found.status === 'in_progress' ? 'pending_confirmation' : 'in_progress',
          );
        } else if (found.status === 'pending_confirmation') {
          setNextStatus('resolved');
        } else if (found.status === 'pending_rejection') {
          setNextStatus('rejected');
        } else {
          setNextStatus(found.status === 'submitted' ? 'under_review' : found.status);
        }
        setEvents((await loadReportStatusHistory(found.id)) as StatusEvent[]);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, viewerId, isOfficer]);

  const openProofCamera = async () => {
    setAdminFeedback(null);
    if (!permission?.granted) {
      const granted = await requestPermission();
      if (!granted.granted) {
        setAdminFeedback('Izin kamera diperlukan untuk melampirkan foto bukti.');
        return;
      }
    }
    setCameraOpen(true);
  };

  const snapProofPhoto = async () => {
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    try {
      const pic = await cameraRef.current.takePictureAsync({ quality: 0.72 });
      if (pic?.uri) {
        setProofPhotoUri(pic.uri);
        setCameraOpen(false);
      }
    } catch {
      setAdminFeedback('Gagal mengambil foto bukti. Coba lagi.');
    } finally {
      setCapturing(false);
    }
  };

  const submitStatusUpdate = async () => {
    if (!report) return;
    if (
      (nextStatus === 'pending_confirmation' || nextStatus === 'pending_rejection') &&
      adminNotes.trim().length < 5
    ) {
      setAdminFeedback('Tulis catatan laporan lapangan minimal 5 karakter untuk Admin.');
      return;
    }
    setSavingStatus(true);
    setAdminFeedback(null);
    const result = await updateReportStatusRemote(
      report.id,
      nextStatus,
      adminNotes,
      proofPhotoUri,
    );
    setSavingStatus(false);
    if (!result.ok) {
      setAdminFeedback(result.message);
      return;
    }
    setReport(result.report);
    setAdminNotes('');
    setProofPhotoUri(null);
    setAdminFeedback(
      isOfficer
        ? 'Laporan tugas berhasil dikirim ke Admin.'
        : 'Status laporan berhasil diperbarui.',
    );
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
              {isOfficer ? 'PANEL LAPORAN TEKNISI' : 'PANEL VERIFIKASI ADMIN'}
            </AppText>
            <View style={styles.adminChips}>
              {statusOptions.map((opt) => (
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
              label={isOfficer ? 'Laporan lapangan untuk Admin' : 'Catatan admin / verifikasi'}
              value={adminNotes}
              onChangeText={setAdminNotes}
              placeholder={
                isOfficer
                  ? 'Jelaskan hasil pekerjaan atau alasan laporan tidak valid...'
                  : 'Misal: Dikonfirmasi selesai sesuai foto bukti teknisi...'
              }
              multiline
            />
            {proofPhotoUri ? (
              <View style={styles.proofWrap}>
                <Image source={{ uri: proofPhotoUri }} style={styles.proofPreview} resizeMode="cover" />
                <View style={styles.proofActions}>
                  <AppButton
                    label="Foto ulang"
                    variant="outline"
                    size="small"
                    icon="camera"
                    onPress={openProofCamera}
                  />
                  <AppButton
                    label="Hapus foto"
                    variant="ghost"
                    size="small"
                    onPress={() => setProofPhotoUri(null)}
                  />
                </View>
              </View>
            ) : (
              <AppButton
                label="Ambil Foto Bukti (Opsional)"
                variant="outline"
                size="small"
                icon="camera"
                onPress={openProofCamera}
              />
            )}
            {adminFeedback ? (
              <AppText variant="bodySmall" color="accent">
                {adminFeedback}
              </AppText>
            ) : null}
            <AppButton
              label={isOfficer ? 'Kirim Laporan ke Admin' : 'Simpan Status'}
              icon="check"
              loading={savingStatus}
              onPress={submitStatusUpdate}
            />
          </View>
        </AppCard>
      ) : null}

      <Modal visible={cameraOpen} animationType="slide" onRequestClose={() => setCameraOpen(false)}>
        <View style={styles.modalCamera}>
          <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" />
          <View style={styles.modalControls}>
            <AppButton label="Batal" variant="outline" onPress={() => setCameraOpen(false)} />
            <AppButton label="Ambil Foto" icon="camera" loading={capturing} onPress={snapProofPhoto} />
          </View>
        </View>
      </Modal>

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
  proofWrap: { gap: space.xs },
  proofPreview: { width: '100%', height: 160, borderRadius: radius.tile - 4 },
  proofActions: { flexDirection: 'row', gap: space.sm },
  modalCamera: { flex: 1, backgroundColor: '#000000', justifyContent: 'flex-end' },
  modalControls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: space.md,
    padding: space.lg,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
});
