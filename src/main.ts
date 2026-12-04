import './ui/styles/app.css';
import { initViewport } from './ui/viewport';
import { renderComponentLibrary } from './ui/sidebar';
import { placeableComponentsByCategory, type ComponentFactoryContext } from './components/registry';
import { initLinking } from './interaction/linking';
import { initMarquee } from './interaction/marquee';
import { initKeyboard } from './interaction/keyboard';
import { initPlcMonitor } from './ui/plcMonitor';
import { initWireSplitting } from './interaction/wireSplitting';
import { initLibraryDrag } from './interaction/libraryDrag';
import { placeComponent } from './interaction/spawn';
import { initValveActuatorSwap } from './interaction/valveActuatorSwap';
import { initClipboard } from './interaction/clipboard';
import { initWires } from './wires/connection';
import { initWireHandles } from './wires/handles';
import { startSimLoop } from './sim/loop';
import { appState } from './app/AppState';
import { renderTopbar } from './ui/topbar';
import { showRestoreBanner } from './ui/restoreBanner';
import { openTermsDialog, termsNeedAgreement } from './ui/termsDialog';
import { readAutosave, clearAutosave } from './persistence/autosave';
import { loadProject, serializeProject } from './persistence/project';
import { initHistory, pushHistory, resetHistory } from './history/historyStore';
import { renderInspector } from './ui/inspector';
import { initPageFrame } from './ui/pageFrame';
import { snap } from './core/grid';
import { canEdit } from './app/modes';
import { initConfirmBeforeUnload } from './app/confirmClose';
import { desktopBridge } from './app/desktopBridge';
import { initUpdates } from './app/updates';
import { showUpdateReady } from './ui/updateBanner';
import {
  initDocuments,
  onDocumentsChange,
  readStoredDocuments,
  storeDocumentsNow,
  storeDocumentsSoon,
} from './app/documents';
import { onSettingsChange, overrideSettings } from './app/settings';
import { getComponentView } from './app/componentView';
import { renderDocumentTabs } from './ui/documentTabs';
import { initPanelResize } from './ui/panelResize';
import { initPictures } from './interaction/pictures';
import { Modes } from './app/modes';
import { zoomToFit } from './interaction/zoomToFit';
import { circuitLink, fetchStartCircuit, parseStartLink, type StartLink } from './app/startLink';
import {
  activeDocumentId,
  isDocumentEmpty,
  newDocument,
  stopKeepingDocuments,
} from './app/documents';

const workspaceQuery = document.querySelector<HTMLElement>('.workspace');
const viewportQuery = document.getElementById('viewport');
const gridLayerQuery = document.getElementById('gridLayer');
const frameLayerQuery = document.getElementById('frameLayer') as SVGSVGElement | null;
const compLayerQuery = document.getElementById('compLayer');
const connLayerQuery = document.getElementById('connLayer') as SVGSVGElement | null;
const handleLayerQuery = document.getElementById('handleLayer') as SVGSVGElement | null;
const sidebarButtonsQuery = document.getElementById('sidebarButtons');
const topbarQuery = document.getElementById('topbar');
const inspectorQuery = document.getElementById('inspector');
const tabbarQuery = document.getElementById('tabbar');

if (
  !workspaceQuery ||
  !viewportQuery ||
  !gridLayerQuery ||
  !frameLayerQuery ||
  !compLayerQuery ||
  !connLayerQuery ||
  !handleLayerQuery ||
  !sidebarButtonsQuery ||
  !topbarQuery ||
  !inspectorQuery ||
  !tabbarQuery
) {
  throw new Error('Missing required DOM scaffold elements');
}

const workspaceEl: HTMLElement = workspaceQuery;
const gridLayerEl: HTMLElement = gridLayerQuery;
const frameLayer: SVGSVGElement = frameLayerQuery;
const compLayer: HTMLElement = compLayerQuery;
const connLayer: SVGSVGElement = connLayerQuery;
const handleLayer: SVGSVGElement = handleLayerQuery;
const sidebarButtons: HTMLElement = sidebarButtonsQuery;
const topbarEl: HTMLElement = topbarQuery;
const inspectorEl: HTMLElement = inspectorQuery;
const tabbarEl: HTMLElement = tabbarQuery;

const viewport = initViewport(viewportQuery, workspaceEl, gridLayerEl);
// The library and inspector widths, dragged at their inner edges.
const appEl = document.querySelector<HTMLElement>('.app');
if (appEl) initPanelResize(appEl);
initWires(connLayer, viewport, workspaceEl);
initWireHandles(handleLayer, viewport, workspaceEl);
initLinking(connLayer, viewport, workspaceEl);
initMarquee(workspaceEl, connLayer);
initKeyboard();
initPlcMonitor();
initWireSplitting(compLayer, viewport, workspaceEl);
// The browser's own "leave this page?" warning. Not in the desktop app, which asks about unsaved
// circuits itself when its window is closed (and where this would silently block closing).
// The desktop app asks Save / Don't save itself on closing (desktop/main.cjs).
// A link can open the app with a circuit on the canvas, and in a presentation view for slides
// (app/startLink.ts). The presentation view keeps nothing in the browser and asks nothing on
// leaving: it's shown, not worked in.
const startLink: StartLink = parseStartLink(location.search, location.hash);
if (startLink.present) {
  document.body.classList.add('present');
  stopKeepingDocuments();
}
// A link can ask for the cutaway view: for this visit, the viewer's own setting untouched.
if (startLink.cutaway) overrideSettings({ componentView: 'cutaway' });
if (!desktopBridge() && !startLink.present) initConfirmBeforeUnload();

const factoryCtx: ComponentFactoryContext = { compLayer };
initHistory(factoryCtx, viewport);
initValveActuatorSwap(factoryCtx, viewport);
initClipboard(factoryCtx, viewport, workspaceEl);
initPictures(factoryCtx, viewport, workspaceEl);

function addComponentAtViewCenter(type: string): void {
  const rect = workspaceEl.getBoundingClientRect();
  const world = viewport.clientToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
  placeComponent(type, factoryCtx, viewport, snap(world.x), snap(world.y));
}

renderComponentLibrary(
  sidebarButtons,
  placeableComponentsByCategory().map((group) => ({
    category: group.category,
    items: group.items.map(({ type, label }) => ({
      type,
      label,
      onClick: () => addComponentAtViewCenter(type),
    })),
  })),
  initLibraryDrag(factoryCtx, viewport, workspaceEl),
);

const projectBar = renderTopbar(topbarEl, factoryCtx, viewport, connLayer, frameLayer, workspaceEl);
// The library is an editing tool, so it greys out and stops responding while the simulation
// runs - matching the toolbar's own disabled buttons, rather than looking usable but silently
// refusing every click.
function refreshLibraryEnabled(): void {
  sidebarButtons.classList.toggle('libraryDisabled', !canEdit(appState.mode));
}
appState.onModeChange(refreshLibraryEnabled);
refreshLibraryEnabled();

// Port dots are a wiring aid; while the simulation runs (or is paused) nothing can be wired,
// so they're hidden to let the circuit read like a clean drawing.
function refreshSimulatingClass(): void {
  workspaceEl.classList.toggle('simulating', !canEdit(appState.mode));
}
appState.onModeChange(refreshSimulatingClass);
refreshSimulatingClass();

renderInspector(inspectorEl, projectBar);
initPageFrame(frameLayer, projectBar, viewport, workspaceEl);
startSimLoop();

appState.onChange(() => {
  pushHistory(projectBar.getName());
  storeDocumentsSoon();
});

// The open documents, as tabs above the canvas (or listed in the inspector - a setting).
const refreshTabs = (): void => renderDocumentTabs(tabbarEl);
onDocumentsChange(refreshTabs);
onSettingsChange(refreshTabs);

// Documents kept in the browser come back as they were. Before there were documents, only the
// one circuit was kept (autosave) - offered back once, into the first document. Kept documents
// are read back from IndexedDB, which takes a moment: everything else is set up first, then they
// come back (persistence/docStore.ts). The desktop app starts with one empty circuit and its
// start screen, as desktop programs do - its circuits are files.
const isDesktop = desktopBridge() !== null;
async function restoreDocuments(): Promise<void> {
  const fresh = isDesktop || startLink.present;
  const stored = fresh ? null : await readStoredDocuments().catch(() => null);
  const restored = initDocuments(
    {
      ctx: factoryCtx,
      viewport,
      getName: () => projectBar.getName(),
      setName: (name) => projectBar.setName(name),
    },
    { fresh, stored },
  );
  const autosaved = fresh ? null : readAutosave();
  if (restored) {
    clearAutosave();
  } else if (autosaved) {
    showRestoreBanner(
      () => {
        resetHistory();
        loadProject(autosaved.file, factoryCtx, viewport);
        projectBar.setName(autosaved.file.name);
        clearAutosave();
      },
      () => clearAutosave(),
    );
  }
  refreshTabs();

  // The desktop app greets with its start screen: new, open, recent files, examples. A project
  // file the app was started with closes it again as it opens (see ui/fileActions.ts).
  if (startLink.circuit) await openLinkedCircuit(startLink);
  else if (isDesktop) projectBar.showStartScreen?.();

  // Last, so the terms sit on top of everything else that opens with the app.
  if (termsNeedAgreement()) openTermsDialog({ requireAgreement: true });
}
void restoreDocuments();

/** World px kept free right of the drawing for the readouts shown while simulating. */
const READOUT_ROOM = 60;

/** Puts the circuit a link asks for on the canvas: in its own tab beside whatever was open, or -
 * in the presentation view - as the only circuit. */
async function openLinkedCircuit(link: StartLink): Promise<void> {
  if (!link.circuit) return;
  let file;
  try {
    file = await fetchStartCircuit(link.circuit);
  } catch (err) {
    window.alert(
      `Couldn't open the circuit in the link (${err instanceof Error ? err.message : String(err)}).`,
    );
    return;
  }
  if (!link.present && !isDocumentEmpty(activeDocumentId())) {
    newDocument(file.name, file);
  } else {
    resetHistory();
    loadProject(file, factoryCtx, viewport);
    projectBar.setName(file.name);
  }
  // In a normal tab the link has done its job: a reload shouldn't open the circuit once more.
  if (!link.present) history.replaceState(null, '', location.pathname);
  requestAnimationFrame(() => zoomToFit(viewport, workspaceEl, READOUT_ROOM));
  if (link.run) appState.setMode(Modes.PLAY);
}

if (startLink.present) {
  // A slide is shown at many sizes (editing, slide show, another screen): the circuit always fits.
  let refit: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('resize', () => {
    clearTimeout(refit);
    refit = setTimeout(() => zoomToFit(viewport, workspaceEl, READOUT_ROOM), 150);
  });
  // From the slide into the full app, with the circuit as it is now (edits included).
  const openFull = document.createElement('a');
  openFull.className = 'presentOpenFull';
  openFull.textContent = 'Open ↗';
  openFull.title = 'Open this circuit in HydGineer, in a new tab';
  openFull.target = '_blank';
  openFull.rel = 'noopener';
  openFull.href = location.pathname;
  openFull.addEventListener('click', (e) => {
    e.preventDefault();
    void circuitLink(serializeProject(projectBar.getName()), {
      cutaway: getComponentView() === 'cutaway',
    }).then((url) => window.open(url, '_blank', 'noopener'));
  });
  topbarEl.appendChild(openFull);
}

// The desktop app (Windows, Linux AppImage) updates itself - only while "Check for updates" is on.
if (isDesktop) void initUpdates(showUpdateReady);

// Hidden or closed: whatever changed in the last moment is kept now, not lost with the page.
window.addEventListener('pagehide', storeDocumentsNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') storeDocumentsNow();
});
