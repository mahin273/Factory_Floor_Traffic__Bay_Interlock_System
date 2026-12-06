import { useEffect, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { findPhaseForDirection, formatVehicleType, getConfiguredDirections, shortDirection } from '@/lib/format';
import { detectConflictingGreens } from '@/lib/invariants';
import { getSignalVisual, SignalShape } from '@/lib/status';
import { formatRemainingSeconds } from '@/lib/time';
import { useAppStore } from '@/store/useAppStore';
import { Direction, JunctionConfig, JunctionSnapshot, SignalView, VehicleType } from '@/types/api';

const VEHICLE_PRIORITY_ORDER: VehicleType[] = [
  'EMERGENCY',
  'TRUCK',
  'FORKLIFT',
  'EMPLOYEE_VEHICLE',
];

const VEHICLE_STYLE: Record<VehicleType, { color: string; short: string }> = {
  EMERGENCY: { color: '#E05252', short: 'E' },
  TRUCK: { color: '#D6A84B', short: 'T' },
  FORKLIFT: { color: '#5799D0', short: 'F' },
  EMPLOYEE_VEHICLE: { color: '#A0A8B3', short: 'V' },
};

function expandQueuedVehicles(
  byType: Partial<Record<VehicleType, number>> | undefined,
): VehicleType[] {
  if (!byType) return [];
  const list: VehicleType[] = [];
  for (const type of VEHICLE_PRIORITY_ORDER) {
    const count = byType[type] ?? 0;
    for (let i = 0; i < count; i++) {
      list.push(type);
    }
  }
  return list;
}

function SvgSignalGlyph({
  shape,
  cx,
  cy,
  color,
  filled,
}: {
  shape: SignalShape;
  cx: number;
  cy: number;
  color: string;
  filled: boolean;
}) {
  const fill = filled ? color : 'none';
  const stroke = color;
  switch (shape) {
    case 'circle':
      return <circle cx={cx} cy={cy} r={6} fill={fill} stroke={stroke} strokeWidth={1.75} />;
    case 'triangle':
      return (
        <polygon
          points={`${cx},${cy - 6} ${cx + 6},${cy + 5} ${cx - 6},${cy + 5}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.75}
        />
      );
    case 'square':
      return (
        <rect
          x={cx - 5.5}
          y={cy - 5.5}
          width={11}
          height={11}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.75}
        />
      );
    case 'diamond':
      return (
        <polygon
          points={`${cx},${cy - 6.5} ${cx + 6.5},${cy} ${cx},${cy + 6.5} ${cx - 6.5},${cy}`}
          fill="none"
          stroke={stroke}
          strokeWidth={1.75}
        />
      );
  }
}

const APPROACH_GEOMETRY: Record<
  Direction,
  {
    road: { x: number; y: number; w: number; h: number };
    laneLine: { x1: number; y1: number; x2: number; y2: number };
    stopLine: { x1: number; y1: number; x2: number; y2: number };
    panel: { x: number; y: number; w: number; h: number };
    leader: { x1: number; y1: number; x2: number; y2: number };
    lane: {
      startX: number;
      startY: number;
      dx: number;
      dy: number;
      maxSlots: number;
      vertical: boolean;
    };
  }
> = {
  NORTH: {
    road: { x: 250, y: 20, w: 140, h: 150 },
    laneLine: { x1: 320, y1: 24, x2: 320, y2: 162 },
    stopLine: { x1: 254, y1: 168, x2: 386, y2: 168 },
    panel: { x: 414, y: 24, w: 206, h: 112 },
    leader: { x1: 390, y1: 115, x2: 414, y2: 80 },
    lane: { startX: 285, startY: 148, dx: 0, dy: -22, maxSlots: 5, vertical: true },
  },
  EAST: {
    road: { x: 390, y: 170, w: 226, h: 140 },
    laneLine: { x1: 398, y1: 240, x2: 612, y2: 240 },
    stopLine: { x1: 392, y1: 174, x2: 392, y2: 306 },
    panel: { x: 414, y: 332, w: 206, h: 112 },
    leader: { x1: 440, y1: 310, x2: 470, y2: 332 },
    lane: { startX: 414, startY: 205, dx: 24, dy: 0, maxSlots: 7, vertical: false },
  },
  SOUTH: {
    road: { x: 250, y: 310, w: 140, h: 150 },
    laneLine: { x1: 320, y1: 318, x2: 320, y2: 456 },
    stopLine: { x1: 254, y1: 312, x2: 386, y2: 312 },
    panel: { x: 20, y: 344, w: 206, h: 112 },
    leader: { x1: 250, y1: 375, x2: 226, y2: 395 },
    lane: { startX: 355, startY: 332, dx: 0, dy: 22, maxSlots: 5, vertical: true },
  },
  WEST: {
    road: { x: 24, y: 170, w: 226, h: 140 },
    laneLine: { x1: 28, y1: 240, x2: 242, y2: 240 },
    stopLine: { x1: 248, y1: 174, x2: 248, y2: 306 },
    panel: { x: 20, y: 36, w: 206, h: 112 },
    leader: { x1: 195, y1: 170, x2: 175, y2: 148 },
    lane: { startX: 226, startY: 275, dx: -24, dy: 0, maxSlots: 7, vertical: false },
  },
};

export function IntersectionView({
  config,
  snapshot,
}: {
  config: JunctionConfig;
  snapshot: JunctionSnapshot;
}) {
  const serverOffsetMs = useAppStore((s) => s.serverOffsetMs);
  const autoClearOnGreen = useAppStore((s) => s.autoClearOnGreen);
  const setAutoClearOnGreen = useAppStore((s) => s.setAutoClearOnGreen);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const prevTotalsRef = useRef<Partial<Record<Direction, number>>>({});
  const [departing, setDeparting] = useState<
    Array<{ id: string; dir: Direction; vType: VehicleType }>
  >([]);

  useEffect(() => {
    prevTotalsRef.current = {};
    setDeparting([]);
  }, [config.id]);

  useEffect(() => {
    const prev = prevTotalsRef.current;
    const spawned: Array<{ id: string; dir: Direction; vType: VehicleType }> = [];
    for (const dir of getConfiguredDirections(config)) {
      const nextTotal = snapshot.queues[dir]?.total ?? 0;
      const oldTotal = prev[dir];
      if (oldTotal !== undefined && nextTotal < oldTotal) {
        const vType = snapshot.queues[dir]?.highest_priority ?? 'TRUCK';
        spawned.push({
          id: `${dir}-${Date.now()}-${Math.random()}`,
          dir,
          vType,
        });
      }
      prev[dir] = nextTotal;
    }
    if (spawned.length > 0) {
      setDeparting((curr) => [...curr, ...spawned]);
      window.setTimeout(() => {
        const ids = new Set(spawned.map((s) => s.id));
        setDeparting((curr) => curr.filter((d) => !ids.has(d.id)));
      }, 900);
    }
  }, [config, snapshot.queues]);

  const needsCountdown =
    (snapshot.stage === 'YELLOW' || snapshot.stage === 'ALL_RED') &&
    snapshot.stage_confirmed &&
    Boolean(snapshot.stage_deadline_at);

  useEffect(() => {
    if (!needsCountdown) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [needsCountdown, snapshot.stage_deadline_at]);

  const directions = getConfiguredDirections(config);
  const desiredConflict = detectConflictingGreens(config, snapshot.desired_signals);
  const actualConflict = detectConflictingGreens(config, snapshot.actual_signals);

  const countdown =
    snapshot.stage === 'YELLOW' || snapshot.stage === 'ALL_RED'
      ? formatRemainingSeconds(snapshot.stage_deadline_at, serverOffsetMs, nowMs)
      : null;

  const centerCaption = !snapshot.stage_confirmed
    ? `${snapshot.stage} · AWAITING ACK`
    : countdown
      ? `${snapshot.stage} · ${countdown}`
      : `${snapshot.stage} · ${snapshot.active_phase}`;

  const centerColor =
    snapshot.stage === 'GREEN'
      ? '#35B879'
      : snapshot.stage === 'YELLOW'
        ? '#E5B34B'
        : '#E05252';

  return (
    <Card>
      <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
        <CardTitle>Intersection Schematic — {config.name}</CardTitle>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-num text-muted-foreground">
          <label className="flex items-center gap-1.5 cursor-pointer text-foreground">
            <Switch
              checked={autoClearOnGreen}
              onCheckedChange={setAutoClearOnGreen}
              aria-label="Auto-flow clear on GREEN"
            />
            <span>Sim Auto-Clear</span>
          </label>
          <span>Active: {snapshot.active_phase}</span>
          {snapshot.target_phase && (
            <span className="text-primary">Target: {snapshot.target_phase}</span>
          )}
          <span>v{snapshot.version}</span>
        </div>
      </CardHeader>
      <CardContent className="p-3 sm:p-4">
        <svg
          viewBox="0 0 640 480"
          className="w-full h-auto max-h-[460px] select-none rounded-sm border border-border bg-[#090B0E]"
          role="img"
          aria-label={`Signal schematic for ${config.name}`}
        >
          {/* Road arms for configured directions only */}
          {directions.map((dir) => {
            const g = APPROACH_GEOMETRY[dir];
            return (
              <g key={`road-${dir}`}>
                <rect
                  x={g.road.x}
                  y={g.road.y}
                  width={g.road.w}
                  height={g.road.h}
                  fill="#12161B"
                  stroke="#292F38"
                  strokeWidth={1}
                />
                <line
                  x1={g.laneLine.x1}
                  y1={g.laneLine.y1}
                  x2={g.laneLine.x2}
                  y2={g.laneLine.y2}
                  stroke="#292F38"
                  strokeWidth={1.5}
                  strokeDasharray="6 6"
                />
              </g>
            );
          })}

          {/* Center intersection box */}
          <rect
            x={250}
            y={170}
            width={140}
            height={140}
            fill="#151A21"
            stroke="#292F38"
            strokeWidth={1.5}
          />
          <text
            x={320}
            y={232}
            textAnchor="middle"
            fill={centerColor}
            fontSize={12}
            fontWeight={600}
            fontFamily="var(--font-mono)"
          >
            {centerCaption}
          </text>
          <text
            x={320}
            y={252}
            textAnchor="middle"
            fill="#A0A8B3"
            fontSize={11}
            fontFamily="var(--font-mono)"
          >
            MODE: {snapshot.mode}
          </text>

          {/* Stop lines + Approach signal heads + Queue panels */}
          {directions.map((dir) => {
            const g = APPROACH_GEOMETRY[dir];
            const phaseId = findPhaseForDirection(config, dir);
            const isActive = phaseId === snapshot.active_phase;

            const rawDesired: SignalView = snapshot.desired_signals[dir] ?? 'UNKNOWN';
            const rawActual: SignalView =
              snapshot.actual_signals === null
                ? 'UNKNOWN'
                : (snapshot.actual_signals[dir] ?? 'UNKNOWN');

            const desInvalid =
              desiredConflict.hasConflict &&
              desiredConflict.conflictingDirections.includes(dir);
            const actInvalid =
              actualConflict.hasConflict &&
              actualConflict.conflictingDirections.includes(dir);

            const safeDesired: SignalView = desInvalid ? 'UNKNOWN' : rawDesired;
            const safeActual: SignalView = actInvalid ? 'UNKNOWN' : rawActual;

            const desVis = getSignalVisual(safeDesired);
            const actVis = getSignalVisual(safeActual);

            const hasMismatch =
              snapshot.actual_signals !== null && rawDesired !== rawActual;
            const isInvalid = desInvalid || actInvalid;

            const queue = snapshot.queues[dir];
            const queueTotal = queue ? String(queue.total) : '—';
            const highestPriority = queue?.highest_priority
              ? formatVehicleType(queue.highest_priority)
              : '—';

            const allVehicles = expandQueuedVehicles(queue?.by_type);
            const hasOverflow = allVehicles.length > g.lane.maxSlots;
            const visibleVehicles = hasOverflow
              ? allVehicles.slice(0, g.lane.maxSlots - 1)
              : allVehicles;
            const overflowCount = allVehicles.length - visibleVehicles.length;

            const stopLineColor = desInvalid ? '#E05252' : desVis.cssVar;

            return (
              <g key={`approach-${dir}`}>
                {/* Stop line colored by desired signal */}
                <line
                  x1={g.stopLine.x1}
                  y1={g.stopLine.y1}
                  x2={g.stopLine.x2}
                  y2={g.stopLine.y2}
                  stroke={stopLineColor}
                  strokeWidth={4}
                />

                {/* Real queued vehicle markers in the inbound lane */}
                {visibleVehicles.map((vType, idx) => {
                  const style = VEHICLE_STYLE[vType];
                  const cx = g.lane.startX + g.lane.dx * idx;
                  const cy = g.lane.startY + g.lane.dy * idx;
                  const w = g.lane.vertical ? 18 : 20;
                  const h = g.lane.vertical ? 18 : 16;
                  return (
                    <g
                      key={`veh-${dir}-${idx}`}
                      style={{
                        transform: `translate(${cx}px, ${cy}px)`,
                        transition: 'transform 320ms ease-out',
                      }}
                      className="motion-reduce:transition-none"
                    >
                      <rect
                        x={-w / 2}
                        y={-h / 2}
                        width={w}
                        height={h}
                        rx={2.5}
                        fill={`${style.color}28`}
                        stroke={style.color}
                        strokeWidth={1.5}
                      />
                      <text
                        x={0}
                        y={3.5}
                        textAnchor="middle"
                        fill={style.color}
                        fontSize={9.5}
                        fontWeight={700}
                        fontFamily="var(--font-mono)"
                      >
                        {style.short}
                      </text>
                    </g>
                  );
                })}

                {hasOverflow && (
                  <text
                    x={g.lane.startX + g.lane.dx * visibleVehicles.length}
                    y={g.lane.startY + g.lane.dy * visibleVehicles.length + 3.5}
                    textAnchor="middle"
                    fill="#A0A8B3"
                    fontSize={9.5}
                    fontWeight={600}
                    fontFamily="var(--font-mono)"
                  >
                    +{overflowCount}
                  </text>
                )}

                {/* Leader line to corner panel */}
                <line
                  x1={g.leader.x1}
                  y1={g.leader.y1}
                  x2={g.leader.x2}
                  y2={g.leader.y2}
                  stroke="#292F38"
                  strokeWidth={1}
                />

                {/* Approach panel */}
                <rect
                  x={g.panel.x}
                  y={g.panel.y}
                  width={g.panel.w}
                  height={g.panel.h}
                  rx={4}
                  fill="#12161B"
                  stroke={
                    isInvalid
                      ? '#E05252'
                      : hasMismatch
                        ? '#E5B34B'
                        : '#292F38'
                  }
                  strokeWidth={isInvalid || hasMismatch ? 2 : 1}
                />

                {/* Active phase left accent bar */}
                {isActive && (
                  <rect
                    x={g.panel.x}
                    y={g.panel.y + 4}
                    width={3}
                    height={g.panel.h - 8}
                    fill="#D6A84B"
                  />
                )}

                {/* Approach title + status tags */}
                <text
                  x={g.panel.x + 12}
                  y={g.panel.y + 20}
                  fill="#E8EBEF"
                  fontSize={12}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                >
                  {shortDirection(dir)} · {dir}
                </text>

                {isActive && (
                  <g>
                    <rect
                      x={g.panel.x + g.panel.w - 58}
                      y={g.panel.y + 8}
                      width={48}
                      height={16}
                      rx={2}
                      fill="#D6A84B22"
                      stroke="#D6A84B"
                      strokeWidth={0.75}
                    />
                    <text
                      x={g.panel.x + g.panel.w - 34}
                      y={g.panel.y + 19}
                      textAnchor="middle"
                      fill="#D6A84B"
                      fontSize={9}
                      fontWeight={600}
                      fontFamily="var(--font-mono)"
                    >
                      ACTIVE
                    </text>
                  </g>
                )}

                {isInvalid && (
                  <text
                    x={g.panel.x + g.panel.w - 10}
                    y={g.panel.y + 34}
                    textAnchor="end"
                    fill="#E05252"
                    fontSize={9.5}
                    fontWeight={700}
                    fontFamily="var(--font-mono)"
                  >
                    INVALID
                  </text>
                )}

                {!isInvalid && hasMismatch && (
                  <text
                    x={g.panel.x + g.panel.w - 10}
                    y={g.panel.y + 34}
                    textAnchor="end"
                    fill="#E5B34B"
                    fontSize={9.5}
                    fontWeight={600}
                    fontFamily="var(--font-mono)"
                  >
                    MISMATCH
                  </text>
                )}

                {/* DES (outlined) and ACT (filled) side-by-side indicators */}
                <g>
                  <rect
                    x={g.panel.x + 12}
                    y={g.panel.y + 36}
                    width={86}
                    height={40}
                    rx={3}
                    fill="#181D23"
                    stroke="#292F38"
                    strokeWidth={1}
                  />
                  <text
                    x={g.panel.x + 18}
                    y={g.panel.y + 49}
                    fill="#A0A8B3"
                    fontSize={9}
                    fontFamily="var(--font-mono)"
                  >
                    DES
                  </text>
                  <SvgSignalGlyph
                    shape={desVis.shape}
                    cx={g.panel.x + 26}
                    cy={g.panel.y + 64}
                    color={desInvalid ? '#E05252' : desVis.cssVar}
                    filled={false}
                  />
                  <text
                    x={g.panel.x + 36}
                    y={g.panel.y + 68}
                    fill="#E8EBEF"
                    fontSize={9.5}
                    fontWeight={600}
                    fontFamily="var(--font-mono)"
                  >
                    {desInvalid ? 'ERR' : `${desVis.letter} ${desVis.label === 'YELLOW' ? 'YEL' : desVis.label === 'UNKNOWN' ? 'UNK' : desVis.label}`}
                  </text>
                </g>

                <g>
                  <rect
                    x={g.panel.x + 106}
                    y={g.panel.y + 36}
                    width={88}
                    height={40}
                    rx={3}
                    fill="#181D23"
                    stroke="#292F38"
                    strokeWidth={1}
                  />
                  <text
                    x={g.panel.x + 112}
                    y={g.panel.y + 49}
                    fill="#A0A8B3"
                    fontSize={9}
                    fontFamily="var(--font-mono)"
                  >
                    ACT
                  </text>
                  <SvgSignalGlyph
                    shape={actVis.shape}
                    cx={g.panel.x + 120}
                    cy={g.panel.y + 64}
                    color={actInvalid ? '#E05252' : actVis.cssVar}
                    filled={safeActual !== 'UNKNOWN'}
                  />
                  <text
                    x={g.panel.x + 130}
                    y={g.panel.y + 68}
                    fill="#E8EBEF"
                    fontSize={9.5}
                    fontWeight={600}
                    fontFamily="var(--font-mono)"
                  >
                    {actInvalid ? 'ERR' : `${actVis.letter} ${actVis.label === 'YELLOW' ? 'YEL' : actVis.label === 'UNKNOWN' ? 'UNK' : actVis.label}`}
                  </text>
                </g>

                {/* Queue summary footer */}
                <text
                  x={g.panel.x + 12}
                  y={g.panel.y + 98}
                  fill="#A0A8B3"
                  fontSize={10.5}
                  fontFamily="var(--font-mono)"
                >
                  Q:{queueTotal} · {highestPriority}
                </text>
              </g>
            );
          })}

          {/* Departing vehicles crossing the intersection on real clearance events */}
          {departing.map((d) => {
            const style = VEHICLE_STYLE[d.vType];
            const vertical = d.dir === 'NORTH' || d.dir === 'SOUTH';
            const w = vertical ? 18 : 20;
            const h = vertical ? 18 : 16;
            return (
              <g key={d.id} className={`veh-depart-${d.dir}`}>
                <rect
                  x={-w / 2}
                  y={-h / 2}
                  width={w}
                  height={h}
                  rx={2.5}
                  fill={`${style.color}40`}
                  stroke={style.color}
                  strokeWidth={1.75}
                />
                <text
                  x={0}
                  y={3.5}
                  textAnchor="middle"
                  fill={style.color}
                  fontSize={9.5}
                  fontWeight={700}
                  fontFamily="var(--font-mono)"
                >
                  {style.short}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Static accessible legend */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground font-mono-num">
          <div className="flex flex-wrap items-center gap-4">
            <span>DES = Outlined</span>
            <span>ACT = Filled</span>
            <span>
              Vehicles:{' '}
              <span className="text-[#E05252]">[E] Emg</span> ·{' '}
              <span className="text-[#D6A84B]">[T] Truck</span> ·{' '}
              <span className="text-[#5799D0]">[F] Forklift</span> ·{' '}
              <span className="text-[#A0A8B3]">[V] Emp</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[#35B879]">● G GREEN</span>
            <span className="text-[#E5B34B]">▲ Y YELLOW</span>
            <span className="text-[#E05252]">■ R RED</span>
            <span className="text-[#A0A8B3]">◇ ? UNKNOWN</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
