import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronUp, MoveRight, Plus, BoxSelect, Trash2, Sparkles, Loader2 } from 'lucide-react';

/** [top, left, bottom, right] on FLUX.3 Klein's 0–1000 grid. */
export type FluxBox = [number, number, number, number];
export type FluxRegionMode = 'edit' | 'move' | 'remove';

export interface FluxUiRegion {
  id: string;
  description: string;
  mode: FluxRegionMode;
  sourceBox: FluxBox | null;
  targetBox: FluxBox | null;
}

/** Regions Copilot proposes after Gemini detection; `nonce` makes each proposal load once. */
export interface FluxProposal {
  nonce: number;
  regions: FluxUiRegion[];
  instruction: string;
  query: string;
  latencyMs?: number;
}

/** Regions drawn on one image, kept while the Canvas is unmounted and sent along with Copilot messages. */
export interface RegionDraft {
  imageUrl: string;
  regions: FluxUiRegion[];
  instruction: string;
}

/** Which box of which region the next drag draws. */
export interface FluxDrawTarget {
  index: number;
  which: 'source' | 'target';
}

export const FLUX_MAX_REGIONS = 5;
const MIN_BOX_SIZE = 5;

const REGION_STYLES = [
  { border: 'border-violet-400', fill: 'bg-violet-500/15', chip: 'bg-violet-500', stroke: '#a78bfa' },
  { border: 'border-cyan-400', fill: 'bg-cyan-500/15', chip: 'bg-cyan-500', stroke: '#22d3ee' },
  { border: 'border-amber-400', fill: 'bg-amber-500/15', chip: 'bg-amber-500', stroke: '#fbbf24' },
  { border: 'border-emerald-400', fill: 'bg-emerald-500/15', chip: 'bg-emerald-500', stroke: '#34d399' },
  { border: 'border-pink-400', fill: 'bg-pink-500/15', chip: 'bg-pink-500', stroke: '#f472b6' }
];

const MODE_LABELS: Record<FluxRegionMode, string> = { edit: 'Sửa', move: 'Di chuyển', remove: 'Xoá' };
const MODE_SHORT: Record<FluxRegionMode, string> = { edit: 'sửa', move: 'dời', remove: 'xoá' };

export const regionStyle = (index: number) => REGION_STYLES[index % REGION_STYLES.length];

export function newFluxRegion(existing: FluxUiRegion[]): FluxUiRegion {
  const used = new Set(existing.map(region => region.id));
  let n = 1;
  while (used.has(`r${n}`)) n++;
  return { id: `r${n}`, description: '', mode: 'edit', sourceBox: null, targetBox: null };
}

const boxIsUsable = (box: FluxBox | null) => Boolean(box && box[2] - box[0] >= MIN_BOX_SIZE && box[3] - box[1] >= MIN_BOX_SIZE);

/** Returns the first problem that blocks submission, or null when the regions can be sent. */
export function fluxRegionsProblem(regions: FluxUiRegion[], instruction: string): string | null {
  if (regions.length === 0) return 'Thêm ít nhất một vùng.';
  for (const region of regions) {
    if (!boxIsUsable(region.sourceBox)) return `Kéo khung cho vùng ${region.id}.`;
    if (!region.description.trim()) return `Mô tả đối tượng trong vùng ${region.id}.`;
    if (region.mode === 'move') {
      if (!boxIsUsable(region.targetBox)) return `Kéo vị trí mới cho vùng ${region.id}.`;
      if (region.targetBox!.every((value, i) => value === region.sourceBox![i])) return `Vị trí mới của ${region.id} trùng vị trí cũ.`;
    }
  }
  if (!instruction.trim() && regions.some(region => region.mode === 'edit')) return 'Nhập yêu cầu chỉnh sửa.';
  return null;
}

/** Turn Gemini detections into regions, filling empty slots first and never exceeding the limit. */
export function mergeDetectedRegions(
  existing: FluxUiRegion[],
  detected: Array<{ label: string; box: FluxBox }>
): FluxUiRegion[] {
  // Regions without a box yet (e.g. the auto-added r1) are replaced by detections.
  let regions = existing.filter(region => region.sourceBox !== null);
  for (const item of detected) {
    if (regions.length >= FLUX_MAX_REGIONS) break;
    regions = [...regions, { ...newFluxRegion(regions), description: item.label, sourceBox: item.box }];
  }
  return regions;
}

/** Payload for the Host's fluxBoxEdit action (validated again there). */
export function fluxRegionsPayload(regions: FluxUiRegion[], instruction: string) {
  return {
    instruction: instruction.trim(),
    regions: regions.map(region => ({
      id: region.id,
      description: region.description.trim(),
      mode: region.mode,
      sourceBox: region.sourceBox,
      ...(region.mode === 'move' ? { targetBox: region.targetBox } : {})
    }))
  };
}

/**
 * Rough FLUX.3 Klein edit price on Runware, interpolated from our live benchmark on 2026-12-06
 * (1024×768 ≈ $0.0036, 2048×1536 ≈ $0.0261, one reference image, 16 steps). Requests are capped
 * at 2048 px on the longest side, mirroring fluxKleinRequestSize in the Host.
 */
export function estimateKleinCostUsd(width: number, height: number): number | null {
  if (!(width > 0) || !(height > 0)) return null;
  const scale = Math.min(1, 2048 / Math.max(width, height));
  const snap = (value: number) => Math.min(4096, Math.max(128, Math.round(value * scale / 16) * 16));
  const megapixels = snap(width) * snap(height) / 1_000_000;
  const points: Array<[number, number]> = [[0, 0.001], [0.786, 0.0036], [3.146, 0.0261], [4.194, 0.0361]];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (megapixels <= x1) return y0 + (y1 - y0) * (megapixels - x0) / (x1 - x0);
  }
  return points[points.length - 1][1];
}

interface ToolbarProps {
  regions: FluxUiRegion[];
  instruction: string;
  drawTarget: FluxDrawTarget | null;
  imageWidth: number;
  imageHeight: number;
  onChange: (regions: FluxUiRegion[]) => void;
  onInstructionChange: (value: string) => void;
  onDrawTargetChange: (target: FluxDrawTarget | null) => void;
  onSubmit: () => void;
  /** Box -> mask -> inpaint fallback (edit/remove only). */
  onSubmitInpaint: () => void;
  /** Runware refused FLUX.3 for this account. */
  externalBlocked?: boolean;
  /** Smart select: ask Gemini to find the named object. */
  onDetect?: (query: string) => void;
  detecting?: boolean;
  detectStatus?: string;
}

export const FluxRegionToolbar: React.FC<ToolbarProps> = ({
  regions, instruction, drawTarget, imageWidth, imageHeight,
  onChange, onInstructionChange, onDrawTargetChange, onSubmit, onSubmitInpaint, externalBlocked = false,
  onDetect, detecting = false, detectStatus
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState('');
  const submitDetect = () => {
    if (onDetect && query.trim() && !detecting && regions.filter(region => region.sourceBox).length < FLUX_MAX_REGIONS) onDetect(query.trim());
  };
  const problem = fluxRegionsProblem(regions, instruction);
  const inpaintProblem = problem ?? (regions.some(region => region.mode === 'move') ? 'Inpaint không di chuyển được đối tượng; đổi vùng Di chuyển sang Sửa hoặc Xoá.' : null);
  const estimate = estimateKleinCostUsd(imageWidth, imageHeight);

  const update = (index: number, patch: Partial<FluxUiRegion>) =>
    onChange(regions.map((region, i) => (i === index ? { ...region, ...patch } : region)));

  const addRegion = () => {
    if (regions.length >= FLUX_MAX_REGIONS) return;
    onChange([...regions, newFluxRegion(regions)]);
    onDrawTargetChange({ index: regions.length, which: 'source' });
  };

  const removeRegion = (index: number) => {
    onChange(regions.filter((_, i) => i !== index));
    onDrawTargetChange(regions.length > 1 ? { index: Math.max(0, index - 1), which: 'source' } : null);
  };

  const iconButton = (pressed: boolean) =>
    `p-1 rounded shrink-0 ${pressed ? 'bg-slate-600 text-white' : 'text-slate-400 hover:text-white hover:bg-slate-800'} disabled:opacity-40`;

  return (
    <div className="px-2 py-1.5 border-b border-slate-800 bg-slate-900 flex flex-col gap-1 text-xs z-10">
      <div className="flex items-center gap-1.5 min-w-0">
        <button type="button" onClick={() => setCollapsed(value => !value)} aria-expanded={!collapsed}
          title={collapsed ? 'Mở danh sách vùng' : 'Thu gọn danh sách vùng'} className={iconButton(false)}>
          {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
        <div className="flex items-center gap-1 min-w-0 overflow-hidden"
          title="Chọn một vùng rồi kéo khung quanh đối tượng trên ảnh. Chế độ Di chuyển: bấm biểu tượng mũi tên rồi kéo khung đích.">
          {regions.map((region, index) => (
            <button key={region.id} type="button" onClick={() => onDrawTargetChange({ index, which: 'source' })}
              className={`${regionStyle(index).chip} text-white font-mono rounded px-1 shrink-0 ${drawTarget?.index === index ? 'ring-2 ring-white/70' : 'opacity-80'}`}>
              {region.id}·{MODE_SHORT[region.mode]}
            </button>
          ))}
        </div>
        <button type="button" onClick={addRegion} disabled={regions.length >= FLUX_MAX_REGIONS}
          title={`Thêm vùng (${regions.length}/${FLUX_MAX_REGIONS})`} className={iconButton(false)}>
          <Plus className="w-3.5 h-3.5" /><span className="sr-only">Thêm vùng</span>
        </button>
        <span className="ml-auto shrink-0 text-slate-500 font-mono"
          title="Ước tính theo bảng giá mẫu của Runware; chi phí thật hiển thị sau khi chạy.">
          {estimate !== null ? `≈ $${estimate.toFixed(4)}` : ''}
        </span>
      </div>

      {!collapsed && onDetect && (
        <div className="flex items-center gap-1 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
          <input value={query} onChange={e => setQuery(e.target.value)} aria-label="Tìm vùng bằng Gemini"
            onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); submitDetect(); } }}
            placeholder="Tự tìm vùng: gõ tên đối tượng, vd. cái đèn"
            className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-slate-200 placeholder:text-slate-600" />
          <button type="button" onClick={submitDetect} disabled={detecting || !query.trim()}
            title="Gemini tìm đối tượng và tạo vùng; bạn kiểm tra khung trước khi chạy"
            className="shrink-0 rounded px-1.5 py-0.5 bg-sky-700 text-white hover:bg-sky-600 disabled:opacity-40 flex items-center gap-1">
            {detecting ? <Loader2 className="w-3 h-3 animate-spin" /> : null}Tìm
          </button>
        </div>
      )}
      {!collapsed && detectStatus && (
        <p role="status" className="text-[10px] text-slate-400 truncate" title={detectStatus}>{detectStatus}</p>
      )}

      {!collapsed && (
        <div className="flex flex-col gap-1 max-h-28 overflow-y-auto">
          {regions.map((region, index) => {
            const style = regionStyle(index);
            const active = drawTarget?.index === index;
            return (
              <div key={region.id}
                className={`flex items-center gap-1 rounded px-1 py-0.5 min-w-0 ${active ? 'bg-slate-800 ring-1 ring-slate-600' : ''}`}
                onClick={() => { if (!active) onDrawTargetChange({ index, which: 'source' }); }}>
                <span className={`w-1.5 self-stretch rounded-sm shrink-0 ${style.chip}`} />
                <select aria-label={`Chế độ vùng ${region.id}`} value={region.mode}
                  onChange={event => {
                    const mode = event.target.value as FluxRegionMode;
                    update(index, { mode, targetBox: mode === 'move' ? region.targetBox : null });
                    onDrawTargetChange({ index, which: mode === 'move' && region.sourceBox ? 'target' : 'source' });
                  }}
                  className="bg-slate-800 border border-slate-700 rounded px-0.5 py-0.5 w-[4.75rem] shrink-0">
                  {(Object.keys(MODE_LABELS) as FluxRegionMode[]).map(mode => <option key={mode} value={mode}>{MODE_LABELS[mode]}</option>)}
                </select>
                <input aria-label="Mô tả đối tượng" placeholder={`Đối tượng ${region.id} (vd: chiếc áo đỏ)`} value={region.description}
                  onChange={event => update(index, { description: event.target.value })}
                  className="bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 min-w-0 flex-1" />
                <button type="button" title={region.sourceBox ? 'Vẽ lại khung' : 'Kéo khung trên ảnh'}
                  onClick={event => { event.stopPropagation(); onDrawTargetChange({ index, which: 'source' }); }}
                  aria-pressed={active && drawTarget?.which === 'source'} className={iconButton(active && drawTarget?.which === 'source')}>
                  <BoxSelect className={`w-3.5 h-3.5 ${region.sourceBox ? '' : 'text-amber-300'}`} />
                </button>
                {region.mode === 'move' && (
                  <button type="button" title="Vị trí mới — kéo khung đích"
                    onClick={event => { event.stopPropagation(); onDrawTargetChange({ index, which: 'target' }); }}
                    disabled={!region.sourceBox} aria-pressed={active && drawTarget?.which === 'target'}
                    className={iconButton(active && drawTarget?.which === 'target')}>
                    <MoveRight className={`w-3.5 h-3.5 ${region.sourceBox && !region.targetBox ? 'text-amber-300' : ''}`} />
                    <span className="sr-only">Vị trí mới</span>
                  </button>
                )}
                <button type="button" title={`Bỏ vùng ${region.id}`}
                  onClick={event => { event.stopPropagation(); removeRegion(index); }}
                  className="p-1 rounded shrink-0 text-slate-500 hover:text-rose-400 hover:bg-slate-800">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-1 min-w-0">
        <input aria-label="Yêu cầu chỉnh sửa" placeholder="Muốn thay đổi thế nào? (vd: đổi áo thành xanh navy)"
          value={instruction} onChange={event => onInstructionChange(event.target.value)}
          className="bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 min-w-0 flex-1" />
        <button onClick={onSubmitInpaint} disabled={inpaintProblem !== null}
          title={inpaintProblem ?? 'Sửa vùng bằng Inpaint: Runware FLUX.1 (~$0.001) nếu có key, nếu không thì ComfyUI hoặc Sharp'}
          className={`rounded px-2 py-0.5 shrink-0 whitespace-nowrap disabled:opacity-40 ${externalBlocked ? 'bg-violet-600 hover:bg-violet-500 text-white' : 'border border-slate-600 text-slate-200 hover:bg-slate-800'}`}>
          Inpaint
        </button>
        <button onClick={onSubmit} disabled={problem !== null}
          title={problem ?? (externalBlocked ? 'Runware đã từ chối FLUX.3 vì tài khoản chưa nạp tiền; bấm để thử lại' : 'Gửi ảnh và các vùng lên Runware (FLUX.3 Klein)')}
          className={`rounded px-2 py-0.5 shrink-0 whitespace-nowrap disabled:opacity-40 ${externalBlocked ? 'border border-slate-600 text-slate-400 hover:bg-slate-800' : 'bg-violet-600 hover:bg-violet-500 text-white'}`}>
          Chỉnh bằng Runware
        </button>
      </div>
      {externalBlocked && (
        <div className="text-[10px] text-amber-300/90 truncate" title="Runware chỉ chạy FLUX.3 (BFL) khi tài khoản đã nạp tiền. Inpaint dùng FLUX.1 và chạy được với credit hiện có.">
          FLUX.3 cần tài khoản Runware đã nạp tiền — dùng Inpaint (không hỗ trợ Di chuyển).
        </div>
      )}
      {problem && <div className="text-[10px] text-slate-500 truncate" title={problem}>{problem}</div>}
    </div>
  );
};

interface OverlayProps {
  regions: FluxUiRegion[];
  drawTarget: FluxDrawTarget | null;
  onDraw: (target: FluxDrawTarget, box: FluxBox) => void;
}

const boxStyle = (box: FluxBox): React.CSSProperties => ({
  top: `${box[0] / 10}%`, left: `${box[1] / 10}%`,
  height: `${(box[2] - box[0]) / 10}%`, width: `${(box[3] - box[1]) / 10}%`
});

/** Put the label inside the box when the box touches the top edge, where it would be clipped. */
const labelPos = (box: FluxBox) => (box[0] < 60 ? 'top-0' : '-top-5');

const center = (box: FluxBox) => ({ y: (box[0] + box[2]) / 2, x: (box[1] + box[3]) / 2 });

/** Drag surface over the image; positions are percentages, so boxes stay aligned at every zoom level. */
export const FluxRegionOverlay: React.FC<OverlayProps> = ({ regions, drawTarget, onDraw }) => {
  const start = useRef<[number, number] | null>(null);
  const pointerId = useRef<number | null>(null);

  const point = (event: React.PointerEvent<HTMLDivElement>): [number, number] => {
    const rect = event.currentTarget.getBoundingClientRect();
    return [Math.max(0, Math.min(1000, Math.round((event.clientY - rect.top) / rect.height * 1000))),
      Math.max(0, Math.min(1000, Math.round((event.clientX - rect.left) / rect.width * 1000)))];
  };

  const emit = (end: [number, number]) => {
    if (!start.current || !drawTarget) return;
    const [top, left] = start.current;
    onDraw(drawTarget, [Math.min(top, end[0]), Math.min(left, end[1]), Math.max(top, end[0]), Math.max(left, end[1])]);
  };

  return (
    <div className={`absolute inset-0 ${drawTarget ? 'cursor-crosshair' : 'cursor-default'} touch-none`}
      onPointerDown={event => {
        if (event.button !== 0 || !drawTarget) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        pointerId.current = event.pointerId;
        start.current = point(event);
        emit(point(event));
      }}
      onPointerMove={event => { if (pointerId.current === event.pointerId && start.current) emit(point(event)); }}
      onPointerUp={event => {
        if (pointerId.current !== event.pointerId) return;
        emit(point(event));
        pointerId.current = null;
        start.current = null;
      }}
      onPointerCancel={() => { pointerId.current = null; start.current = null; }}
    >
      <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 1000 1000" preserveAspectRatio="none">
        {regions.map((region, index) => {
          if (region.mode !== 'move' || !region.sourceBox || !region.targetBox) return null;
          const from = center(region.sourceBox);
          const to = center(region.targetBox);
          return <line key={region.id} x1={from.x} y1={from.y} x2={to.x} y2={to.y}
            stroke={regionStyle(index).stroke} strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />;
        })}
      </svg>
      {regions.map((region, index) => {
        const style = regionStyle(index);
        return (
          <React.Fragment key={region.id}>
            {region.sourceBox && (
              <div className={`absolute border-2 ${style.border} ${region.mode === 'remove' ? 'bg-rose-500/25' : style.fill} pointer-events-none`}
                style={boxStyle(region.sourceBox)}>
                <span className={`absolute ${labelPos(region.sourceBox)} left-0 ${style.chip} text-white text-[10px] font-mono rounded px-1 whitespace-nowrap`}>
                  {region.id}{region.mode === 'remove' ? ' · xoá' : region.mode === 'move' ? ' · gốc' : ''}
                </span>
              </div>
            )}
            {region.mode === 'move' && region.targetBox && (
              <div className={`absolute border-2 border-dashed ${style.border} pointer-events-none`} style={boxStyle(region.targetBox)}>
                <span className={`absolute ${labelPos(region.targetBox)} left-0 ${style.chip} text-white text-[10px] font-mono rounded px-1 whitespace-nowrap`}>{region.id} · đích</span>
              </div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};
