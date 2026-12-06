// The full Google Maps planner also serves regions where Routes API has no timetable.
import { noteMapRequest } from './note-google-map.mjs';

export function transitPlannerUrl(input) {
  const { from, to, mode } = noteMapRequest({ from: input?.from, to: input?.to, mode: input?.mode ?? 'transit' });
  if (!to) throw Error('请选择路线终点。');
  const url = new URL('https://www.google.com/maps/dir/');
  url.search = new URLSearchParams({ api: '1', travelmode: mode, hl: 'zh-CN' }).toString();
  for (const [field, stop] of [['origin', from], ['destination', to]]) {
    const coordinates = stop.lat !== undefined && stop.lon !== undefined ? stop.lat + ',' + stop.lon : '';
    const query = stop.placeId ? stop.label : coordinates || [stop.label, stop.address].filter(Boolean).join(' ');
    url.searchParams.set(field, query);
    if (stop.placeId) url.searchParams.set(field + '_place_id', stop.placeId);
  }
  return url.href;
}

function isMaps(value) {
  try {
    const url = new URL(value);
    return !url.username && !url.password && (
      (url.origin === 'https://www.google.com' && /^\/maps(?:\/|$)/.test(url.pathname)) ||
      url.origin === 'https://consent.google.com'
    );
  } catch { return false; }
}

function restrictNavigation(contents) {
  contents.setWindowOpenHandler(() => ({ action:'deny' }));
  const stayInPlanner = (event, value) => {
    if (event.isMainFrame === false) return;
    if (!isMaps(event.url ?? value)) event.preventDefault();
  };
  contents.on('will-navigate', stayInPlanner);
  contents.on('will-redirect', stayInPlanner);
}

export function createTransitPlanner(BrowserWindow) {
  const planners = new WeakMap();
  return async function openPlanner(parent, input) {
    const target = transitPlannerUrl(input);
    const previous = planners.get(parent);
    if (previous && !previous.window.isDestroyed() && previous.target === target) {
      previous.window.focus();
      return previous.loaded;
    }
    if (previous && !previous.window.isDestroyed()) previous.window.close();
    const [width, height] = parent.getSize();
    const planner = new BrowserWindow({
      parent, width, height, title: 'Google 地图 · 路线与班次',
      minWidth: 600, minHeight: 480, autoHideMenuBar: true, backgroundColor: '#ffffff',
      webPreferences: { partition: 'quandeck-google-planner', sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    const contents = planner.webContents;
    contents.session.setPermissionRequestHandler((_source, _permission, reply) => reply(false));
    restrictNavigation(contents);
    contents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') { event.preventDefault(); planner.close(); }
    });
    planner.once('closed', () => {
      if (planners.get(parent)?.window === planner) planners.delete(parent);
    });
    const loaded = planner.loadURL(target).catch(() => {
      if (planner.isDestroyed()) return;
      planner.close();
      throw Error('Google 地图未能打开，请检查网络后重试。');
    });
    planners.set(parent, { window: planner, target, loaded });
    return loaded;
  };
}
