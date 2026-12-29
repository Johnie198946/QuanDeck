import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const bundleId = 'app.quandeck.desktop';

// Local replacements must keep satisfying the requirement recorded in existing Keychain ACLs.
export function installedRequirement(output) {
  const requirement = /^designated => (.+)$/m.exec(output)?.[1];
  return requirement && !/^cdhash\s/.test(requirement) ? requirement : undefined;
}

export function signingIdentity({explicit, ci, identities, installedAuthority, priorRequirement}) {
  if (explicit) return explicit;
  if (ci) return '-';
  const candidates = [...identities.matchAll(/^\s*\d+\)\s+([A-Fa-f0-9]{40})\s+"((?:Apple Development|Developer ID Application): [^"]+)"\s*$/gm)];
  const same = candidates.filter(row => row[2] === installedAuthority);
  if (same.length === 1) return same[0][1];
  if (candidates.length === 1) return candidates[0][1];
  if (candidates.length || priorRequirement) {
    throw Error('请用 QUANDECK_MAC_SIGNING_IDENTITY 指定有权更新本机 QuanDeck 的代码签名身份。');
  }
  return '-';
}

export function signMacBundle(app, {env = process.env, installed = '/Applications/QuanDeck.app'} = {}) {
  // SHA-1 identifiers returned by security select the certificate; no private key leaves Keychain.
  const ci = Boolean(env.CI?.trim() && env.CI !== 'false');
  const explicit = env.QUANDECK_MAC_SIGNING_IDENTITY?.trim();
  let priorRequirement, installedAuthority;
  if (!ci && existsSync(installed)) {
    const {stdout,stderr,status} = spawnSync('/usr/bin/codesign',
      ['--display','--verbose=4','--requirements','-',installed],{encoding:'utf8'});
    if (status === 0 && stderr.includes('Identifier='+bundleId+'\n')) {
      priorRequirement = installedRequirement(stdout);
      installedAuthority = /^Authority=(.+)$/m.exec(stderr)?.[1];
    }
  }
  const identities = !ci && !explicit
    ? execFileSync('/usr/bin/security',['find-identity','-v','-p','codesigning'],{encoding:'utf8'}) : '';
  const identity = signingIdentity({explicit,ci,identities,installedAuthority,priorRequirement});
  if (identity === '-' && priorRequirement) throw Error('已安装的 QuanDeck 使用持久签名，请使用相同的代码签名身份。');
  const sign = (target,deep=false) => execFileSync('/usr/bin/codesign',
    ['--force',...(deep?['--deep']:[]),'--sign',identity,target],{stdio:'inherit'});
  const addon = path.join(app,'Contents/Resources/QuanDeckMapKey.node');
  sign(addon);
  sign(path.join(app,'Contents/MacOS/QuanDeckSelectionToolbar'));
  sign(path.join(app,'Contents/MacOS/QuanDeckRouteMap'));
  sign(app,true);
  execFileSync('/usr/bin/codesign',['--verify','--strict',addon],{stdio:'inherit'});
  execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',app],{stdio:'inherit'});
  if (priorRequirement) {
    execFileSync('/usr/bin/codesign',['--verify','--test-requirement','='+priorRequirement,app],{stdio:'inherit'});
  }
  console.log(identity==='-' ? 'macOS application verified (ad hoc).' : 'macOS application verified (persistent signing identity).');
}
