import { type ComponentType, type Ref, useEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { AppText } from '@/components/common/AppText';
import { Icon } from '@/components/common/Icon';
import {
  HAZARD_SHAPE,
  MapPin,
  RadiusRing,
  UserDot,
  gridLines,
  projectPoint,
  radiusBand,
  roadPath,
} from '@/components/map/mapGeometry';
import { border, radius } from '@/constants/design';
import { useTheme } from '@/hooks/use-theme';
import { type GeoPoint, type HazardZone, type Report } from '@/types/report';
import { formatDistance } from '@/utils/geo';

const NativeWebView = WebView as unknown as ComponentType<
  WebViewProps & { ref?: Ref<WebView> }
>;

type Props = {
  width: number;
  height: number;
  center: GeoPoint | null;
  radiusKm: number;
  user: GeoPoint | null;
  reports: Report[];
  zones?: HazardZone[];
  selectedId?: string | null;
  onSelectReport?: (report: Report) => void;
};

type MapStatePayload = {
  center: GeoPoint;
  radiusKm: number;
  user: GeoPoint | null;
  selectedId: string | null;
  accentColor: string;
  inkColor: string;
  reports: { id: string; title: string; latitude: number; longitude: number }[];
  zones: { id: string; name: string; radiusM: number; latitude: number; longitude: number }[];
};

const LEAFLET_HTML = `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #ece8df; }
    .leaflet-control-attribution { font-size: 9px !important; opacity: 0.75; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const map = L.map('map', { zoomControl: true, attributionControl: true }).setView([-7.7956, 110.3695], 14);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    let lastCenterKey = '';

    function zoomForRadius(km) {
      if (km <= 0.6) return 16;
      if (km <= 1.2) return 15;
      if (km <= 2.5) return 14;
      if (km <= 6) return 13;
      return 12;
    }

    window.__renderLaporaMap = function(state) {
      if (!state || !state.center) return;
      layerGroup.clearLayers();

      const centerKey = state.center.latitude.toFixed(4) + ',' + state.center.longitude.toFixed(4) + ':' + state.radiusKm;
      if (centerKey !== lastCenterKey) {
        map.setView([state.center.latitude, state.center.longitude], zoomForRadius(state.radiusKm));
        lastCenterKey = centerKey;
      }

      L.circle([state.center.latitude, state.center.longitude], {
        radius: state.radiusKm * 1000,
        color: state.inkColor,
        weight: 1.5,
        dashArray: '6 6',
        fillOpacity: 0.03,
      }).addTo(layerGroup);

      (state.zones || []).forEach(function(z) {
        L.circle([z.latitude, z.longitude], {
          radius: z.radiusM,
          color: state.accentColor,
          weight: 2,
          dashArray: '6 4',
          fillColor: state.accentColor,
          fillOpacity: 0.14,
        }).bindTooltip(z.name).addTo(layerGroup);
      });

      if (state.user) {
        L.circleMarker([state.user.latitude, state.user.longitude], {
          radius: 7,
          color: '#ffffff',
          weight: 2.5,
          fillColor: '#1d4ed8',
          fillOpacity: 1,
        }).bindTooltip('Posisi kamu').addTo(layerGroup);
      }

      (state.reports || []).forEach(function(r) {
        const isSelected = r.id === state.selectedId;
        const marker = L.circleMarker([r.latitude, r.longitude], {
          radius: isSelected ? 10 : 8,
          color: '#ffffff',
          weight: 2,
          fillColor: isSelected ? state.inkColor : state.accentColor,
          fillOpacity: 0.95,
        });
        marker.on('click', function() {
          if (window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'select', id: r.id }));
          }
        });
        marker.addTo(layerGroup);
      });
    };
  </script>
</body>
</html>`;

/**
 * Interactive OpenStreetMap (Leaflet) view on native devices (zero API key / free),
 * with deterministic SVG canvas fallback on web.
 */
export function MapCanvas({
  width,
  height,
  center,
  radiusKm,
  user,
  reports,
  zones = [],
  selectedId,
  onSelectReport,
}: Props) {
  const { colors } = useTheme();
  const webViewRef = useRef<WebView>(null);
  const anchor = center ?? user;
  const userPoint = anchor && user ? projectPoint(user, anchor, radiusKm, width, height) : null;

  const mapState = useMemo<MapStatePayload | null>(() => {
    if (!anchor) return null;
    return {
      center: anchor,
      radiusKm,
      user,
      selectedId: selectedId ?? null,
      accentColor: colors.accent,
      inkColor: colors.ink,
      reports: reports.map((r) => ({
        id: r.id,
        title: r.title,
        latitude: r.point.latitude,
        longitude: r.point.longitude,
      })),
      zones: zones.map((z) => ({
        id: z.id,
        name: z.name,
        radiusM: z.radiusM,
        latitude: z.center.latitude,
        longitude: z.center.longitude,
      })),
    };
  }, [anchor, radiusKm, user, selectedId, colors.accent, colors.ink, reports, zones]);

  const syncScript = useMemo(() => {
    if (!mapState) return 'true;';
    return `window.__renderLaporaMap && window.__renderLaporaMap(${JSON.stringify(mapState)}); true;`;
  }, [mapState]);

  useEffect(() => {
    if (Platform.OS !== 'web' && mapState) {
      webViewRef.current?.injectJavaScript(syncScript);
    }
  }, [mapState, syncScript]);

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as { type?: string; id?: string };
      if (msg.type === 'select' && msg.id) {
        const found = reports.find((r) => r.id === msg.id);
        if (found) onSelectReport?.(found);
      }
    } catch {
      // Ignore malformed WebView messages
    }
  };

  const roads = roadPath([
    {
      width: 7,
      points: [
        { x: -10, y: height * 0.28 },
        { x: width * 0.42, y: height * 0.44 },
        { x: width * 0.72, y: height * 0.62 },
        { x: width + 10, y: height * 0.7 },
      ],
    },
    {
      width: 5,
      points: [
        { x: width * 0.18, y: -10 },
        { x: width * 0.32, y: height * 0.36 },
        { x: width * 0.28, y: height * 0.66 },
        { x: width * 0.4, y: height + 10 },
      ],
    },
  ]);

  const useLeafletNative = Platform.OS !== 'web' && Boolean(anchor);

  return (
    <View style={[styles.wrap, { width, height, backgroundColor: colors.paper2, borderColor: colors.ink }]}>
      {useLeafletNative ? (
        <NativeWebView
          ref={webViewRef}
          source={{ html: LEAFLET_HTML, baseUrl: 'https://lapora.local/' }}
          style={{ width, height, backgroundColor: colors.paper2, opacity: 0.99 }}
          originWhitelist={['*']}
          javaScriptEnabled
          domStorageEnabled
          mixedContentMode="compatibility"
          setSupportMultipleWindows={false}
          nestedScrollEnabled
          onLoadEnd={() => webViewRef.current?.injectJavaScript(syncScript)}
          onMessage={handleMessage}
        />
      ) : (
        <Svg width={width} height={height}>
          <Path d={gridLines(width, height, 44)} stroke={colors.grid} strokeWidth={1} />
          {roads.map((d, index) => (
            <Path
              key={index}
              d={d}
              stroke={colors.road}
              strokeWidth={index === 0 ? 7 : 5}
              strokeLinecap="round"
              fill="none"
            />
          ))}

          {anchor
            ? zones.map((zone) => {
                const zoneCenter = projectPoint(zone.center, anchor, radiusKm, width, height);
                const r = (zone.radiusM / (radiusKm * 1000)) * (width / 2);
                return (
                  <G key={zone.id}>
                    <RadiusRing
                      cx={zoneCenter.x}
                      cy={zoneCenter.y}
                      r={Math.max(18, r)}
                      color={colors.accent}
                      dashed
                      fillOpacity={0.05}
                    />
                    <Path
                      d={HAZARD_SHAPE}
                      transform={`translate(${zoneCenter.x - 74} ${zoneCenter.y - 74}) scale(${Math.max(0.45, r / 150)})`}
                      fill={colors.accent}
                      fillOpacity={0.08}
                      stroke={colors.accent}
                      strokeWidth={1.4}
                    />
                  </G>
                );
              })
            : null}

          {anchor ? <RadiusRing cx={width / 2} cy={height / 2} r={(width / 2) * 0.31} color={colors.ink3} dashed /> : null}

          {anchor
            ? reports.map((report) => {
                const p = projectPoint(report.point, anchor, radiusKm, width, height);
                if (p.x < -20 || p.x > width + 20 || p.y < -20 || p.y > height + 20) return null;
                return (
                  <MapPin
                    key={report.id}
                    x={p.x}
                    y={p.y}
                    color={selectedId === report.id ? colors.ink : colors.accent}
                    selected={selectedId === report.id}
                    stroke={colors.paper}
                    onPress={() => onSelectReport?.(report)}
                  />
                );
              })
            : null}

          {userPoint ? (
            <UserDot x={userPoint.x} y={userPoint.y} color={colors.ink} background={colors.paper} />
          ) : null}
        </Svg>
      )}

      {userPoint ? (
        <View pointerEvents="none" style={[styles.youLabel, { backgroundColor: colors.paper, borderColor: colors.ink }]}>
          <Icon name="target" size={11} color={colors.ink} />
          <AppText variant="meta" color="ink" style={styles.youText}>
            kamu di sini
          </AppText>
        </View>
      ) : null}

      {anchor ? (
        <View pointerEvents="none" style={styles.scale}>
          <View style={[styles.scaleBar, { backgroundColor: colors.ink }]} />
          <AppText variant="meta" color="ink3">
            {formatDistance(radiusKm * 1000)}
          </AppText>
        </View>
      ) : null}

      {user && anchor && radiusBand(user, anchor) > radiusKm * 1000 ? (
        <View pointerEvents="none" style={[styles.offRange, { backgroundColor: colors.paper, borderColor: colors.accent }]}>
          <Icon name="info" size={12} color={colors.accent} />
          <AppText variant="meta" color="accent" style={styles.offRangeText}>
            Posisimu di luar radius
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderWidth: border.heavy, borderRadius: radius.tile, overflow: 'hidden', position: 'relative' },
  youLabel: {
    position: 'absolute',
    left: 10,
    top: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.2,
  },
  youText: { fontSize: 9.5, letterSpacing: 0.3 },
  scale: { position: 'absolute', right: 10, bottom: 10, alignItems: 'flex-end', gap: 3 },
  scaleBar: { width: 34, height: 2 },
  offRange: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.2,
  },
  offRangeText: { fontSize: 9.5 },
});
