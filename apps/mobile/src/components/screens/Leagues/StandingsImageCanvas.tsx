import React from 'react';
import { Platform } from 'react-native';
import Svg, { G, Rect, Text } from 'react-native-svg';
import type { PaletteColors } from '@/theme/usePaletteColors';
import { standingsImageStyle, type StandingsImageLayout } from './standingsImageLayout';

const { TEXT_SIZE, TITLE_SIZE, ROW_LINE_HEIGHT, PADDING } = standingsImageStyle;

interface Props {
  readonly canvasRef: React.RefObject<Svg | null>;
  readonly image: StandingsImageLayout;
  readonly palette: PaletteColors;
  readonly size: { readonly width: number; readonly height: number };
  readonly onLayout: () => void;
}

export default function StandingsImageCanvas({ canvasRef, image, palette, size, onLayout }: Props): React.ReactNode {
  const { width, height, headerTop, headerHeight, title, context, headers, cells, rows } = image;
  const contextTop = PADDING + title.length * 30;
  // iOS draws using the native view bounds even with explicit capture options.
  // Android renders into the requested bitmap and only needs a mounted preview.
  const viewSize = Platform.OS === 'ios' ? size : { width: 1, height: 1 };
  return (
    <Svg ref={canvasRef} onLayout={onLayout} width={viewSize.width} height={viewSize.height}
      viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      <Rect width={width} height={height} fill={palette.bgSurface} />
      {title.map((line, index) => {
        const y = PADDING + TITLE_SIZE + index * 30;
        return (
          <Text key={y} x={PADDING} y={y} fill={palette.textDefault} fontSize={TITLE_SIZE} fontWeight="bold">
            {line}
          </Text>
        );
      })}
      {context.map((line, index) => {
        const y = contextTop + TEXT_SIZE + index * ROW_LINE_HEIGHT;
        return (
          <Text key={y} x={PADDING} y={y} fill={palette.textMuted} fontSize={TEXT_SIZE}>
            {line}
          </Text>
        );
      })}
      <Rect x={PADDING} y={headerTop} width={width - 2 * PADDING} height={headerHeight} fill={palette.bgElevated} />
      {headers.map((label, index) => (
        <Text key={label} x={cells[index]} y={headerTop + 22} textAnchor="middle"
          fill={palette.textDefault} fontSize={TEXT_SIZE} fontWeight="bold">
          {label}
        </Text>
      ))}
      {rows.map((row, index) => {
        const baseline = row.y + row.height / 2 + TEXT_SIZE / 3;
        return (
          <G key={row.id}>
            {index % 2 !== 0 && (
              <Rect x={PADDING} y={row.y} width={width - 2 * PADDING}
                height={row.height} fill={palette.bgPage} />
            )}
            {row.name.map((line, lineIndex) => {
              const y = baseline + (lineIndex - (row.name.length - 1) / 2) * ROW_LINE_HEIGHT;
              return (
                <Text key={y} x={cells[1]} y={y} textAnchor="middle"
                  fill={palette.textDefault} fontSize={TEXT_SIZE} fontWeight="bold">
                  {line}
                </Text>
              );
            })}
            {row.metrics.map((value, metricIndex) => (
              <Text key={headers[metricIndex === 0 ? 0 : metricIndex + 1]}
                x={cells[metricIndex === 0 ? 0 : metricIndex + 1]} y={baseline}
                textAnchor="middle" fill={palette.textDefault} fontSize={TEXT_SIZE}>
                {value}
              </Text>
            ))}
          </G>
        );
      })}
    </Svg>
  );
}
