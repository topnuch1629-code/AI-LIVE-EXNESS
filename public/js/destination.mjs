// A member journey can select a local panel, never a return URL or an account action.
export const destination = value => ['ea', 'vps', 'trial'].includes(value) ? value : ''
