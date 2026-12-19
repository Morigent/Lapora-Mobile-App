import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { getSessionToken } from '@/features/auth/services/authService';

const RECONNECT_DELAY_MS = 3_000;

/**
 * Subscribes to NestJS SSE (`GET /api/reports/stream`) using XHR streaming so it
 * works across Android, iOS, and Web without extra dependencies.
 * Automatically aborts on unmount or when app goes to background (zero leaks).
 */
export function useReportRealtime(enabled: boolean, onEvent: () => void): void {
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    const apiUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
    if (!enabled || !apiUrl) return;

    let disposed = false;
    let activeXhr: XMLHttpRequest | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanupConnection = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (activeXhr) {
        activeXhr.onprogress = null;
        activeXhr.onerror = null;
        activeXhr.onload = null;
        activeXhr.abort();
        activeXhr = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || AppState.currentState !== 'active') return;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        void connect();
      }, RECONNECT_DELAY_MS);
    };

    const connect = async () => {
      cleanupConnection();
      if (disposed || AppState.currentState !== 'active') return;

      const token = await getSessionToken();
      if (disposed) return;

      const xhr = new XMLHttpRequest();
      activeXhr = xhr;
      let cursor = 0;

      xhr.open('GET', `${apiUrl}/api/reports/stream`, true);
      xhr.setRequestHeader('Accept', 'text/event-stream');
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

      xhr.onprogress = () => {
        const text = xhr.responseText ?? '';
        if (text.length <= cursor) return;
        const chunk = text.slice(cursor);
        cursor = text.length;
        if (chunk.includes('report.created') || chunk.includes('report.status_updated')) {
          onEventRef.current();
        }
      };

      xhr.onerror = scheduleReconnect;
      xhr.onload = scheduleReconnect;
      xhr.send();
    };

    void connect();

    const appSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void connect();
      else cleanupConnection();
    });

    return () => {
      disposed = true;
      appSub.remove();
      cleanupConnection();
    };
  }, [enabled]);
}
