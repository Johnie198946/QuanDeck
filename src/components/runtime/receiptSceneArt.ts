import type { PhotoRouteOption } from './photoRouteFolio';
import palm from '../../assets/receipt-scenes/palm.webp';
import marina from '../../assets/receipt-scenes/marina.webp';

export function bundledReceiptScene(route: PhotoRouteOption) {
  const places = [route.title, ...route.stops].join(' ');
  if (/Dubai Marina|迪拜码头|杜拜碼頭/i.test(places) ||
      /Bluewaters|蓝水岛|藍水島/i.test(places) && /\bJBR\b|Jumeirah Beach Residence/i.test(places)) return marina;
  if (/Palm West Beach|Palm Jumeirah|朱美拉棕[榈櫚]島|朱美拉棕榈岛/i.test(places) ||
      /棕[榈櫚][岛島]/.test(places) && /The View at the Palm|Atlantis,? The Palm/i.test(places)) return palm;
}
