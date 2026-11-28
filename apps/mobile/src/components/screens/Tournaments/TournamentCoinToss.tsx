import React, { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { useReducedMotion } from '@/hooks/useReducedMotion';

// Each 6 × 6 atlas contains the 36 successive frames of the gallery's 8-bit beach scene.
const heads = require('../../../../assets/tournaments/coin-heads.png');
const tails = require('../../../../assets/tournaments/coin-tails.png');
const lastFrame = 35;

export default function TournamentCoinToss({ side, playing, idle = false, onFinish }: {
  side: 0 | 1;
  playing: boolean;
  idle?: boolean;
  onFinish: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const [width, setWidth] = useState(0);
  const [loaded, setLoaded] = useState<0 | 1 | null>(null);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!playing) return;
    if (reducedMotion) { onFinish(); return; }
    if (loaded !== side || !width) return;
    setFrame(0);
    let start: number | undefined;
    let animation: number;
    function tick(time: number) {
      start ??= time;
      const progress = Math.min(1, (time - start) / 2050);
      setFrame(Math.floor(progress * lastFrame));
      if (progress < 1) animation = requestAnimationFrame(tick);
      else onFinish();
    }
    animation = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animation);
  }, [playing, reducedMotion, side, loaded, width, onFinish]);
  const visibleFrame = idle ? 0 : playing && !reducedMotion ? frame : lastFrame;
  const height = width * 112 / 320;
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    className="overflow-hidden rounded-xl bg-surface" style={{ aspectRatio: 320 / 112 }}
    onLayout={e => setWidth(e.nativeEvent.layout.width)}>
    {width > 0 && <Image key={side} source={side === 0 ? heads : tails} resizeMethod="scale" resizeMode="stretch"
      onLoad={() => setLoaded(side)} onError={onFinish}
      style={{ position: 'absolute', width: width * 6, height: height * 6,
        top: -Math.floor(visibleFrame / 6) * height, left: -(visibleFrame % 6) * width }} />}
  </View>;
}
