import { proxyAsePad } from '../../_asepad.js';

export const config = { runtime: 'edge' };

export default function handler(request) {
  return proxyAsePad(request, 'candles');
}
