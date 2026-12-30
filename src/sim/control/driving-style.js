import { setTractionMode } from './traction-mode.js';

export const DRIVING_DEFAULTS = {
  driftAssist: true, assistLevel: 'std', auto: true, abs: true, tc: true, steerAssist: true, tilt: false,
};

// driving styles: one choice instead of four aid switches ('custom' keeps the individual switches)
const STYLES = {
  grip: { abs: true, tc: true, driftAssist: false, assistLevel: 'std' },
  drift: { abs: true, tc: 'drift', driftAssist: true, assistLevel: 'std' },
  sim: { abs: true, tc: 'sport', driftAssist: false, assistLevel: 'light' },
};

export function applyDrivingStyle(settings) {
  if (!settings.style) settings.style = Object.keys(STYLES).find((k) => Object.entries(STYLES[k]).every(([a, v]) => settings[a] === v)) || (settings.driftAssist || settings.tc === 'sport' || settings.tc === 'drift' ? 'drift' : 'grip');
  if (STYLES[settings.style]) Object.assign(settings, STYLES[settings.style]);
  settings.steerAssist = settings.assistLevel !== 'off';
}

export function configureDriving(car, settings) {
  car.auto = settings.auto;
  car.abs = settings.abs;
  setTractionMode(car, settings.tc);
  car.tireStartT = car.spec?.slick ? 85 : 45;
}
