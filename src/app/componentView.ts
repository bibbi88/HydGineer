/**
 * How components are drawn: their ISO 1219 symbols (the default), or as cutaways - a section
 * through the real part, its piston or spool moving and its chambers shaded by the oil in them,
 * driven by the same simulation state (components/cutaway/). The viewer's own choice,
 * kept with the settings; the circuit itself doesn't change.
 */
import { getSettings, onSettingsChange, updateSettings } from './settings';
import { onRemoved } from './componentLifetime';

export type ComponentView = 'symbol' | 'cutaway';

let forced: ComponentView | null = null;

export function getComponentView(): ComponentView {
  return forced ?? getSettings().componentView;
}

/** Runs `fn` as if the view were `view` - e.g. the library's icons, always drawn as symbols. */
export function withComponentView<T>(view: ComponentView, fn: () => T): T {
  const was = forced;
  forced = view;
  try {
    return fn();
  } finally {
    forced = was;
  }
}

export function setComponentView(view: ComponentView): void {
  updateSettings({ componentView: view });
}

const watchers = new Set<{ el: Element; cb: (view: ComponentView) => void }>();
let last: ComponentView | null = null;

onSettingsChange(() => {
  const view = getComponentView();
  if (view === last) return;
  last = view;
  for (const w of [...watchers]) {
    w.cb(view);
  }
});

/** Calls `cb` with the view now and whenever it changes, until the component whose element is
 * `el` is removed. */
export function followComponentView(el: Element, cb: (view: ComponentView) => void): void {
  last ??= getComponentView();
  const w = { el, cb };
  watchers.add(w);
  onRemoved(el, () => watchers.delete(w));
  cb(getComponentView());
}
