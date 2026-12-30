import { localValues } from '../integration/protectedStorage';
import { useEffect, useState } from 'react';
import { desktopHost } from '../integration/desktop';
import { commitPreference } from '../integration/preferenceStorage';
const key = 'quandeck.preferences.v1';
export type LogDensity = 'brief'|'standard'|'detailed';
export interface Preferences { agentWelcomeDismissed?: boolean; pinnedOutcomes?:string[]; name: string; compact: boolean; reduceMotion: boolean; logDensity: LogDensity; notifications: boolean; avatar?: string; alertImportant?: boolean; alertExceptions?: boolean; alertStalled?: boolean }
const defaults: Preferences = { name: '我的工作台', compact: false, reduceMotion: false, logDensity:'brief', notifications:true };
export function readPreferences(): Preferences {
  try { const value={ ...defaults, ...JSON.parse(localValues.getItem(key) || '{}') };if (typeof value.name !== 'string' || !value.name.trim()) value.name = defaults.name;
    for (const k of ['compact','reduceMotion','notifications','alertImportant','alertExceptions','alertStalled','agentWelcomeDismissed'] as const) {
      if (typeof value[k] !== 'boolean') value[k] = defaults[k];
    }
    if(!Array.isArray(value.pinnedOutcomes))delete value.pinnedOutcomes; if(!['brief','standard','detailed'].includes(value.logDensity))value.logDensity='brief'; if(typeof value.avatar !== 'string' || !/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(value.avatar) || value.avatar.length > 150_000) delete value.avatar; return value; } catch { return defaults; }
}
/** Confirm a reviewed change against the latest settings, including across desktop windows. */
export async function saveReviewedPreferences(patch:Partial<Preferences>, expected:Partial<Preferences>){
  const apply=async()=>{
    const raw=localValues.getItem(key)??'{}', current=readPreferences();
    const conflict=()=>Error('设置已在别处更新，请重新核对。');
    for(const k of Object.keys(expected) as (keyof Preferences)[]){
      if(JSON.stringify(current[k])!==JSON.stringify(expected[k]))throw conflict();
    }
    const value=JSON.stringify({...current,...patch});
    await commitPreference(key, raw, value, '{}');
    window.dispatchEvent(new Event('quandeck:preferences'));
  };
  if(globalThis.navigator?.locks)return navigator.locks.request(key,apply);
  return apply();
}
export function usePreferences() {
  const [preferences, setPreferences] = useState(readPreferences);
  useEffect(() => {
    const update = () => setPreferences(readPreferences());
    window.addEventListener('quandeck:preferences', update);
    window.addEventListener('storage', update);
    return () => {window.removeEventListener('quandeck:preferences', update);window.removeEventListener('storage',update);};
  }, []);
  useEffect(() => {
    document.documentElement.dataset.density = preferences.compact ? 'compact' : 'comfortable';
    document.documentElement.dataset.motion = preferences.reduceMotion ? 'reduced' : 'system';
  }, [preferences]);
  function update(patch: Partial<Preferences>) {
    const next = { ...readPreferences(), ...patch };
    localValues.setItem(key, JSON.stringify(next));
    void desktopHost()?.savePreference(key, JSON.stringify(next)).catch(error => window.dispatchEvent(new CustomEvent('quandeck:storage-error', { detail: error instanceof Error ? error.message : '设置未保存到本地文件' })));
    setPreferences(next);
    window.dispatchEvent(new Event('quandeck:preferences'));
  }
  return { preferences, update };
}
