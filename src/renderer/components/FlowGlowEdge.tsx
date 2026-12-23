import React, { useMemo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
  type ConnectionLineComponentProps,
} from '@xyflow/react';
import { routeWire, type NodeBounds } from '@shared/wire-path';
import './studio-wire.css';
type Wire = { active: boolean; quiet: boolean; slot: number; animated: boolean; boxes: NodeBounds[] };
export const FlowGlowEdge: React.FC<EdgeProps> = ({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  label,
  data,
  selected,
}) => {
  const style = data as Wire | undefined;
  const { d, labelX, labelY, detour } = useMemo(
    () => routeWire(sourceX, sourceY, targetX, targetY, style?.boxes ?? [], source, target, style?.slot),
    [sourceX, sourceY, targetX, targetY, style?.boxes, source, target, style?.slot]
  );
  const active = !!selected || !!style?.active;
  const state = selected ? 'selected' : active ? 'active' : style?.quiet ? 'dim' : 'idle';
  return (
    <>
      <g className="zw-trace" data-state={state} data-detour={detour || undefined}>
        <BaseEdge id={id} path={d} interactionWidth={16} className="zw-cable" />
        {active && (
          <g pointerEvents="none">
            {style?.animated && <path className="zw-current" d={d} fill="none" />}
            <path
              className="zw-tip"
              d={'M' + (targetX - 13) + ' ' + (targetY - 3.5) + ' l5 3.5 -5 3.5'}
              fill="none"
            />
          </g>
        )}
      </g>
      {label && (
        <EdgeLabelRenderer>
          <div className="zw-label nodrag nopan" data-lit={active} style={{ left: labelX, top: labelY }}>
            {String(label)}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};
export const FlowConnectionLine: React.FC<ConnectionLineComponentProps> = ({
  fromX,
  fromY,
  fromPosition,
  toX,
  toY,
  toPosition,
  connectionStatus,
}) => {
  const [d] = getBezierPath({
    sourceX: fromX,
    sourceY: fromY,
    targetX: toX,
    targetY: toY,
    sourcePosition: fromPosition,
    targetPosition: toPosition,
  });
  return (
    <g className="zw-pencil" data-status={connectionStatus} pointerEvents="none">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={2.3} />
      <path className="zw-current" d={d} fill="none" />
      <circle cx={toX} cy={toY} r={10} fill="currentColor" opacity=".15" />
      <circle cx={toX} cy={toY} r={4.5} strokeWidth={2} stroke="currentColor" fill="var(--zy-app)" />
    </g>
  );
};
