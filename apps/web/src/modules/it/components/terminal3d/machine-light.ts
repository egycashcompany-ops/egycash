import { type ItFpMachineDto } from '@ecms/contracts';
import { LAMP } from '../fp-palette';

export type MachineLight = 'live' | 'online' | 'busy' | 'off' | 'offline';

/** One word for the machine's state, which also picks its colour. */
export const machineLight = (m: ItFpMachineDto): MachineLight => {
  if (!m.serverOnline) return 'offline';
  if (!m.enabled) return 'off';
  if (m.busy > 0) return 'busy';
  if (m.live?.state === 'listening') return 'live';
  return 'online';
};

/** The state colours of the terminal's LED and sensor: the same lamps as every other object. */
export const LIGHT_COLOR: Record<MachineLight, string> = {
  live: LAMP.ok,
  online: LAMP.ok,
  busy: LAMP.warn,
  off: LAMP.idle,
  offline: LAMP.bad,
};

/**
 * «some may not be connected right now, so no data is coming from them: offline, the others
 * online». A machine is ONLINE when its branch server reports, it is turned on, and the branch
 * server reaches it (live listening, or its last sync went through). Otherwise it is offline, and
 * the reason says where to look.
 */
export type OfflineReason = 'server' | 'off' | 'unreachable';
export type MachineState = { online: true; reason: null } | { online: false; reason: OfflineReason };

const UNREACHABLE_LIVE = ['reconnecting', 'offline', 'error', 'disconnected', 'failed'];

export const machineState = (m: ItFpMachineDto): MachineState => {
  if (!m.serverOnline) return { online: false, reason: 'server' };
  if (!m.enabled) return { online: false, reason: 'off' };
  if (m.live?.state === 'listening') return { online: true, reason: null };
  if (m.live && UNREACHABLE_LIVE.includes(m.live.state)) return { online: false, reason: 'unreachable' };
  if (m.lastSync?.status === 'failed') return { online: false, reason: 'unreachable' };
  return { online: true, reason: null };
};

/** The 3D terminal's colour for that state. */
export const stateLight = (m: ItFpMachineDto): MachineLight => {
  const s = machineState(m);
  if (s.online) return m.busy > 0 ? 'busy' : 'live';
  return s.reason === 'off' ? 'off' : 'offline';
};
