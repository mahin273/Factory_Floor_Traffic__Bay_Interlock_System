import { ControllerStatus, Mode, SignalView, Stage } from '@/types/api';

export type StatusToken = 'go' | 'caution' | 'stop' | 'degraded' | 'offline' | 'info' | 'accent';
export type SignalShape = 'circle' | 'triangle' | 'square' | 'diamond';

export interface SignalVisual {
  label: string;
  token: StatusToken;
  cssVar: string;
  shape: SignalShape;
  letter: 'G' | 'Y' | 'R' | '?';
  badgeClass: string;
}

export interface StatusVisual {
  label: string;
  token: StatusToken;
  cssVar: string;
  badgeClass: string;
}

const TOKEN_CLASSES: Record<StatusToken, { cssVar: string; badgeClass: string }> = {
  go: {
    cssVar: 'var(--status-go)',
    badgeClass: 'border-[#35B879]/45 bg-[#35B879]/15 text-[#35B879]',
  },
  caution: {
    cssVar: 'var(--status-caution)',
    badgeClass: 'border-[#E5B34B]/45 bg-[#E5B34B]/15 text-[#E5B34B]',
  },
  stop: {
    cssVar: 'var(--status-stop)',
    badgeClass: 'border-[#E05252]/45 bg-[#E05252]/15 text-[#E05252]',
  },
  degraded: {
    cssVar: 'var(--status-degraded)',
    badgeClass: 'border-[#D68B42]/45 bg-[#D68B42]/15 text-[#D68B42]',
  },
  offline: {
    cssVar: 'var(--status-offline)',
    badgeClass: 'border-[#727B86]/45 bg-[#727B86]/15 text-[#A0A8B3]',
  },
  info: {
    cssVar: 'var(--status-info)',
    badgeClass: 'border-[#5799D0]/45 bg-[#5799D0]/15 text-[#5799D0]',
  },
  accent: {
    cssVar: 'var(--primary)',
    badgeClass: 'border-[#D6A84B]/45 bg-[#D6A84B]/15 text-[#D6A84B]',
  },
};

export const SIGNAL_VISUALS: Record<SignalView, SignalVisual> = {
  GREEN: {
    label: 'GREEN',
    token: 'go',
    shape: 'circle',
    letter: 'G',
    ...TOKEN_CLASSES.go,
  },
  YELLOW: {
    label: 'YELLOW',
    token: 'caution',
    shape: 'triangle',
    letter: 'Y',
    ...TOKEN_CLASSES.caution,
  },
  RED: {
    label: 'RED',
    token: 'stop',
    shape: 'square',
    letter: 'R',
    ...TOKEN_CLASSES.stop,
  },
  UNKNOWN: {
    label: 'UNKNOWN',
    token: 'offline',
    shape: 'diamond',
    letter: '?',
    ...TOKEN_CLASSES.offline,
  },
};

export const MODE_VISUALS: Record<Mode, StatusVisual> = {
  AUTOMATIC: { label: 'AUTOMATIC', token: 'info', ...TOKEN_CLASSES.info },
  MANUAL: { label: 'MANUAL', token: 'accent', ...TOKEN_CLASSES.accent },
  EMERGENCY: { label: 'EMERGENCY', token: 'stop', ...TOKEN_CLASSES.stop },
  DEGRADED: { label: 'DEGRADED', token: 'degraded', ...TOKEN_CLASSES.degraded },
};

export const CONTROLLER_VISUALS: Record<ControllerStatus, StatusVisual> = {
  ONLINE: { label: 'ONLINE', token: 'go', ...TOKEN_CLASSES.go },
  OFFLINE: { label: 'OFFLINE', token: 'offline', ...TOKEN_CLASSES.offline },
  UNKNOWN: { label: 'UNKNOWN', token: 'offline', ...TOKEN_CLASSES.offline },
};

export const STAGE_VISUALS: Record<Stage, StatusVisual> = {
  GREEN: { label: 'GREEN', token: 'go', ...TOKEN_CLASSES.go },
  YELLOW: { label: 'YELLOW', token: 'caution', ...TOKEN_CLASSES.caution },
  ALL_RED: { label: 'ALL_RED', token: 'stop', ...TOKEN_CLASSES.stop },
};

export function getSignalVisual(signal: SignalView | null | undefined): SignalVisual {
  if (!signal || !(signal in SIGNAL_VISUALS)) {
    return SIGNAL_VISUALS.UNKNOWN;
  }
  return SIGNAL_VISUALS[signal];
}

export function getModeVisual(mode: Mode): StatusVisual {
  return MODE_VISUALS[mode];
}

export function getControllerVisual(status: ControllerStatus): StatusVisual {
  return CONTROLLER_VISUALS[status];
}

export function getStageVisual(stage: Stage): StatusVisual {
  return STAGE_VISUALS[stage];
}
