export interface DeliveryIssue {
  level: 'error' | 'warning' | 'info';
  code: string;
  title: string;
  message: string;
}

export interface DeliveryClipCheck {
  /** Zero-based position on the timeline, including repeated sources. */
  index: number;
  id: string;
  sourceNodeId: string;
  title: string;
  kind: 'still' | 'video' | 'unknown';
  /** Output time, not the in-point of the source media. */
  startSec: number;
  durationSec: number;
  sourceDurationSec?: number;
  width?: number;
  height?: number;
  issues: DeliveryIssue[];
}

export interface DeliveryCheck {
  width: number;
  height: number;
  aspectRatio: string;
  fps: 25;
  /** Export duration after rounding the cumulative cuts to whole frames. */
  duration: number;
  stillCount: number;
  videoCount: number;
  /** Counts include the global and per-clip issues. */
  errorCount: number;
  warningCount: number;
  infoCount: number;
  /** Project, tool and music issues only. */
  issues: DeliveryIssue[];
  clips: DeliveryClipCheck[];
}
