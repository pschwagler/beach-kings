import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, PixelRatio, Platform, Pressable, View } from 'react-native';
import { setImageAsync } from 'expo-clipboard';
import type Svg from 'react-native-svg';
import AppText from '@/components/ui/AppText';
import { usePaletteColors } from '@/theme/usePaletteColors';
import StandingsImageCanvas from './StandingsImageCanvas';
import { layoutStandingsImage, StandingsImageTooLarge, type StandingsImageInput, type StandingsImageLayout } from './standingsImageLayout';

const COPY_FAILED = 'Could not copy standings. Try again.';
const COPY_TIMEOUT_MS = 10000;

function captureSize(image: StandingsImageLayout) {
  // SVG's iOS renderer takes points and multiplies by the screen scale.
  // Android takes pixels directly. Round down so the pixel budget still holds.
  const density = Platform.OS === 'ios' ? PixelRatio.get() : 1;
  return {
    width: Math.floor(image.width * image.scale / density),
    height: Math.floor(image.height * image.scale / density),
  };
}

function renderPng(svg: Svg, size: ReturnType<typeof captureSize>, onResult: (png: string | null) => void) {
  let finished = false;
  const finish = (png: string | null) => {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);
    onResult(png);
  };
  const timeout = setTimeout(() => finish(null), COPY_TIMEOUT_MS);
  try {
    svg.toDataURL((png) => finish(png?.startsWith('iVBORw0KGgo') ? png : null), size);
  } catch {
    finish(null);
  }
  return () => {
    finished = true;
    clearTimeout(timeout);
  };
}

interface Status {
  readonly message: string;
  readonly error?: boolean;
}

function announceStatus(status: Status) {
  if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(status.message);
}

export default function CopyStandingsImage(input: StandingsImageInput): React.ReactNode {
  const palette = usePaletteColors();
  const [image, setImage] = useState<StandingsImageLayout | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const canvasRef = useRef<Svg>(null);
  const [canvasReady, setCanvasReady] = useState(false);
  const busy = image != null;

  useEffect(() => {
    if (!image) return;
    let active = true;
    const complete = (result: Status) => {
      if (!active) return;
      setStatus(result);
      announceStatus(result);
      setImage(null);
      setCanvasReady(false);
    };
    if (!canvasReady) {
      const timeout = setTimeout(() => complete({ message: COPY_FAILED, error: true }), COPY_TIMEOUT_MS);
      return () => clearTimeout(timeout);
    }
    if (!canvasRef.current) {
      complete({ message: COPY_FAILED, error: true });
      return;
    }
    const cancel = renderPng(canvasRef.current, captureSize(image), (png) => {
      if (!active) return;
      if (!png) {
        complete({ message: COPY_FAILED, error: true });
        return;
      }
      void setImageAsync(png).then(
        () => complete({ message: 'Standings image copied.' }),
        () => complete({ message: COPY_FAILED, error: true }),
      );
    });
    return () => {
      active = false;
      cancel();
    };
  }, [image, canvasReady]);

  const handleCopy = () => {
    if (busy) return;
    setStatus(null);
    try {
      setImage(layoutStandingsImage(input));
    } catch (error) {
      const result = {
        message: error instanceof StandingsImageTooLarge
          ? 'These standings are too large to copy as one image.'
          : COPY_FAILED,
        error: true,
      };
      setStatus(result);
      announceStatus(result);
    }
  };

  return (
    <View className="px-4 mt-1 mb-1 items-end">
      <Pressable
        testID="standings-copy-image"
        accessibilityRole="button"
        accessibilityLabel="Copy standings PNG"
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={handleCopy}
        className="min-h-12 rounded-lg px-3 py-2 justify-center bg-surface border border-divider active:opacity-70 disabled:opacity-60"
      >
        <AppText className="flex-shrink text-sm font-semibold text-default">
          {busy ? 'Preparing image…' : 'Copy standings PNG'}
        </AppText>
      </Pressable>
      {status && (
        <AppText accessibilityLiveRegion="polite"
          className={`text-sm mt-1 ${status.error ? 'text-danger' : 'text-muted'}`}>
          {status.message}
        </AppText>
      )}
      {image && (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', right: 0, bottom: 0, width: 1, height: 1,
            overflow: 'hidden', opacity: Platform.OS === 'ios' ? 0 : 0.001 }}>
          <StandingsImageCanvas canvasRef={canvasRef} image={image} palette={palette}
            size={captureSize(image)} onLayout={() => setCanvasReady(true)} />
        </View>
      )}
    </View>
  );
}
