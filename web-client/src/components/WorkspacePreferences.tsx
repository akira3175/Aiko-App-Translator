import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type UIEvent } from "react";
import type { WorkspaceView } from "../types";
import { ArrowDown, ArrowUp, PushPin } from "@phosphor-icons/react";

const fonts = {
  "Segoe UI": '"Segoe UI Variable Text","Segoe UI",Arial,sans-serif',
  Georgia: 'Georgia,"Times New Roman",serif',
  Arial: "Arial,sans-serif",
  Consolas: 'Consolas,"Courier New",monospace',
};
const order: WorkspaceView[] = ["translate","characters","context","pronouns","settings"];
const defaults = {
  font: "Segoe UI" as keyof typeof fonts, size: 17, spacing: 1.75,
  numbers: true, wrap: true, sync: false, split: 50, reviewWidth: 320, review: false,
  order, hidden: [] as WorkspaceView[],
};
const storageKey = "aiko-web-workspace-v1";
type Preferences = typeof defaults;
type Update = (change: Partial<Preferences>) => void;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export function readPreferences(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
    const valid = { ...defaults };
    for (const key of ["wrap","numbers","sync","review"] as const) {
      if (typeof saved[key] === "boolean") valid[key] = saved[key];
    }
    for (const [key, min, max] of [["size",13,26],["spacing",1.3,2.2],["split",30,70],["reviewWidth",260,520]] as const) {
      if (Number.isFinite(saved[key])) valid[key] = clamp(saved[key],min,max);
    }
    if (Object.hasOwn(fonts,saved.font)) valid.font = saved.font;
    if (Array.isArray(saved.order) && saved.order.length === order.length && order.every(id => saved.order.includes(id))) valid.order = saved.order;
    if (Array.isArray(saved.hidden)) valid.hidden = order.filter(id => id !== "settings" && id !== "translate" && saved.hidden.includes(id));
    return valid;
  } catch { return defaults; }
}

export const WorkspaceContext = createContext<{ prefs: Preferences; update: Update }>({ prefs: defaults, update: () => {} });
export function useWorkspacePreferences() {
  const [prefs, setPrefs] = useState(readPreferences);
  const update: Update = change => setPrefs(prev => ({ ...prev, ...change }));
  useEffect(() => {
    const timer = setTimeout(save, 160);
    function save() {
      try { localStorage.setItem(storageKey, JSON.stringify(prefs)); } catch { /* Session only. */ }
    }
    window.addEventListener("pagehide",save);
    return () => { clearTimeout(timer); window.removeEventListener("pagehide",save); };
  }, [prefs]);
  return { prefs, update };
}
export function workspaceStyle(prefs: Preferences) {
  return {
    "--editor-font": fonts[prefs.font], "--editor-size": prefs.size+"px", "--editor-spacing": prefs.spacing,
    "--source-share": prefs.split+"fr", "--target-share": (100-prefs.split)+"fr",
    "--review-width": prefs.reviewWidth+"px",
  } as CSSProperties;
}

export function WorkspaceSettings({ items }: { items: {id: WorkspaceView; label: string}[] }) {
  const { prefs, update } = useContext(WorkspaceContext);
  function move(index: number, to: number) {
    const next = [...prefs.order];
    [next[index],next[to]] = [next[to],next[index]];
    update({ order: next });
  }
  return <section className="workspace-preferences">
    <div className="pref-heading"><h3>Không gian làm việc</h3>
      <button className="button outline" onClick={() => update(defaults)}>Đặt lại tùy chỉnh</button>
    </div>
    <div className="pref-columns">
      <div>
        <label>Phông chữ<select value={prefs.font} onChange={e => update({font:e.target.value as Preferences["font"]})}>
          {Object.keys(fonts).map(font => <option key={font}>{font}</option>)}
        </select></label>
        <label>Cỡ chữ <input type="range" min="13" max="26" value={prefs.size} onChange={e => update({size:+e.target.value})}/><output>{prefs.size}px</output></label>
        <label>Giãn dòng <input type="range" min="1.3" max="2.2" step="0.05" value={prefs.spacing} onChange={e => update({spacing:+e.target.value})}/><output>{prefs.spacing}</output></label>
        <p className="pref-sample">Đêm đã khuya. Ngoài cửa sổ, mưa vẫn rơi đều trên những mái nhà.</p>
        {([["numbers","Hiện số dòng"],["wrap","Tự xuống dòng khi soạn thảo"],["sync","Cuộn đồng bộ bản gốc và bản dịch"]] as const).map(([key,label]) =>
          <label key={key}><input type="checkbox" checked={prefs[key]} onChange={e => update({[key]:e.target.checked})}/>{label}</label>)}
      </div>
      <div>
        <h4>Thanh điều hướng</h4>
        {prefs.order.map((id,index) => {
          const label = items.find(item => item.id === id)!.label;
          const hidden = prefs.hidden.includes(id);
          return <div className="nav-pref" key={id}>
            <button aria-label={"Ghim "+label} aria-pressed={!hidden} disabled={id==="translate"||id==="settings"}
              title={id==="translate"||id==="settings"?"Luôn hiển thị":hidden?"Ghim lên thanh điều hướng":"Ẩn khỏi thanh điều hướng"}
              onClick={() => update({hidden: hidden ? prefs.hidden.filter(x=>x!==id) : [...prefs.hidden,id]})}>
              <PushPin weight={hidden?"regular":"fill"}/>
            </button>
            <span>{label}</span>
            <button aria-label={"Đưa "+label+" lên"} disabled={!index} onClick={() => move(index,index-1)}><ArrowUp/></button>
            <button aria-label={"Đưa "+label+" xuống"} disabled={index===order.length-1} onClick={() => move(index,index+1)}><ArrowDown/></button>
          </div>;
        })}
        <small>Biên dịch và Thiết lập luôn hiển thị. Các tùy chỉnh được lưu riêng trên trình duyệt này.</small>
      </div>
    </div>
  </section>;
}

export function PaneGrip({ kind }: { kind: "split" | "reviewWidth" }) {
  const { prefs, update } = useContext(WorkspaceContext);
  const split = kind === "split";
  const [min,max,step] = split ? [30,70,2] : [260,520,10];
  const set = (value:number) => update({[kind]:clamp(Math.round(value),min,max)});
  const label = split ? "Tỷ lệ bản gốc" : "Chiều rộng Review";
  return <div className={"pane-grip "+kind} role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={prefs[kind]}
    title={label+" · Kéo để đổi, nhấp đúp để đặt lại"}
    onPointerDown={e => { if(e.button===0) { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); } }}
    onPointerMove={e => {
      if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
      const grid=e.currentTarget.closest(".editor-grid")!;
      const bounds=grid.getBoundingClientRect();
      const right=grid.children[1].getBoundingClientRect().right;
      set(split ? 100*(e.clientX-bounds.left)/(right-bounds.left) : bounds.right-e.clientX);
    }}
    onDoubleClick={() => set(defaults[kind])}
    onKeyDown={e => {
      if(e.key!=="ArrowLeft" && e.key!=="ArrowRight")return;
      e.preventDefault();
      set(prefs[kind]+((e.key==="ArrowRight")===split?step:-step));
    }}/>;
}

const scrollArea = ".native-editor-body > textarea, .cm-scroller, .markdown-preview";
export function usePairedScroll(enabled: boolean, chapterId: string, sourcePreview: boolean, targetPreview: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const expected = useRef(new WeakMap<Element, number>());
  const position = useRef({ chapterId, ratio: 0 });
  function align(area: HTMLElement) {
    area.scrollTop = position.current.ratio * (area.scrollHeight - area.clientHeight);
    expected.current.set(area, area.scrollTop);
  }
  useLayoutEffect(() => {
    const grid = ref.current;
    if (position.current.chapterId !== chapterId) {
      position.current = { chapterId, ratio: 0 };
      return;
    }
    if (!enabled || !grid) return;
    for (const pane of [...grid.children].slice(0, 2)) {
      const area = pane.querySelector<HTMLElement>(scrollArea);
      if (area?.clientHeight) align(area);
    }
  }, [enabled, chapterId, sourcePreview, targetPreview]);

  function onScrollCapture(event: UIEvent<HTMLDivElement>) {
    const from = event.target as HTMLElement;
    if (!from.matches(scrollArea) || !from.clientHeight) return;
    const [source, target] = event.currentTarget.children;
    const other = source.contains(from) ? target : target.contains(from) ? source : null;
    if (!other) return;
    // Ignore the scroll event caused by aligning the opposite pane.
    const previous = expected.current.get(from);
    expected.current.delete(from);
    if (previous !== undefined && Math.abs(previous - from.scrollTop) < 1) return;
    const range = from.scrollHeight - from.clientHeight;
    if (range <= 0) return;
    position.current = { chapterId, ratio: from.scrollTop / range };
    const to = other.querySelector<HTMLElement>(scrollArea);
    if (enabled && to?.clientHeight) align(to);
  }
  return { ref, onScrollCapture };
}
